# A virtual object on the U1 bed, for Klipper's batch mode.
#
# Snapmaker's firmware decides every move. This module answers one question the firmware asks real hardware:
# "has the nozzle touched something yet?" It also watches every move for a nozzle or head body crash.
#
# Copyright (C) 2026 PrintOnto contributors. GNU GPLv3, like the firmware it plugs into.
import json, logging, math, os, random

NO_TRIGGER = "No trigger on probe after full movement"
STEP = 0.02         # mm between contact tests along a touch
GRAZE = 0.02        # mm of overlap that still counts as resting on a surface, not a crash
DOCK_Y = 250.0      # the firmware's own y_idle_position. Heads are behind the plate past this line


class Thing:
    """The object: an extruded rectangle or circle with a gently shaped top and optional holes."""

    def __init__(self, truth):
        self.__dict__.update(truth["object"])
        self.x, self.y = truth["pose"]["x"], truth["pose"]["y"]
        self.set_angle(math.radians(truth["pose"]["deg"]))
        self.dome, self.tilt_x, self.tilt_y = (truth.get("top", {}).get(k, 0.) for k in ("dome", "tiltX", "tiltY"))

    def set_angle(self, a):
        self.a, self.c, self.s = a, math.cos(a), math.sin(a)

    def local(self, x, y):
        dx, dy = x - self.x, y - self.y
        return dx * self.c + dy * self.s, -dx * self.s + dy * self.c

    def edge(self, x, y):
        """Signed distance to the outline. Negative inside."""
        u, v = self.local(x, y)
        if self.shape == "circle":
            return math.hypot(u, v) - self.diameter / 2.
        r = self.corner
        qx, qy = abs(u) - self.width / 2. + r, abs(v) - self.depth / 2. + r
        return math.hypot(max(qx, 0.), max(qy, 0.)) + min(max(qx, qy), 0.) - r

    def in_hole(self, x, y, margin=0.):
        u, v = self.local(x, y)
        return any(math.hypot(u - h["x"], v - h["y"]) < h["r"] - margin for h in self.holes)

    def top(self, x, y):
        u, v = self.local(x, y)
        reach = max(getattr(self, "width", 0), getattr(self, "depth", 0), getattr(self, "diameter", 0)) / 2.
        return (self.height + self.tilt_x * u / reach + self.tilt_y * v / reach
                - self.dome * (u * u + v * v) / (reach * reach))


class VirtualU1:
    def __init__(self, config):
        self.printer = config.get_printer()
        with open(os.environ["VIRTUAL_U1"]) as f:
            self.truth = json.load(f)
        t = self.truth
        self.thing = Thing(t)
        n = t["nozzle"]
        self.tip_r, self.cone = n["tipRadius"], math.tan(math.radians(n["coneDeg"]))
        self.body_height, self.body_radius = n["bodyHeight"], n["bodyRadius"]
        self.random = random.Random(t["seed"])
        self.contact = (0., 0., 1e9)           # where the last touch ended, slightly pressed in
        self.noise = t["noise"]
        self.press = t["press"]                # the sensor answers after the tip has pressed in this far
        self.push = t.get("pushPerTouch", 0.)
        self.shift = [0., 0., t["startZ"]]     # physical position = commanded position + shift
        self.homed_xy = self.probing = self.stopped = False
        self.console, self.moves, self.touches, self.crashes = [], [], [], []
        self.lowest_gap = 1e9
        self.printer.register_event_handler("klippy:connect", self.connect)
        self.gcode = self.printer.lookup_object("gcode")
        self.gcode.register_command("HOMING_PRECISE_COREXY_ADVANCED", self.cmd_xy_homed)
        self.gcode.register_command("VIRTUAL_REPORT", self.cmd_report)
        self.mark = None                       # index of the first move after VIRTUAL_MARK
        self.gcode.register_command("VIRTUAL_MARK", self.cmd_mark)
        self.gcode.register_command("TIMELAPSE_STOP", lambda gcmd: None)   # part of the camera, called by CANCEL_PRINT
        self.gcode.register_output_handler(self.said)

    def said(self, msg):
        if self.stopped:
            return
        self.console.append(msg)
        if msg.startswith("!!"):
            # A real print stops at the line that failed. Batch mode still runs the lines it has already read, so the
            # record ends here.
            self.write_report()
            self.stopped = True

    def connect(self):
        self.toolhead = th = self.printer.lookup_object("toolhead")
        homing = self.printer.lookup_object("homing")
        homing.probing_coil_move = self.touch
        for name in ("extruder", "extruder1", "extruder2", "extruder3"):
            coil = self.printer.lookup_object("inductance_coil " + name, None)
            if coil is not None:
                coil.sensor.check_coil_freq = lambda: (True, 1400000)
        # The firmware heats two nozzles at a time and holds the third until one is hot. Nothing gets hot here.
        self.printer.lookup_object("heaters").max_heating_extruders = 4
        real_move, real_set = th.move, th.set_position

        def set_position(newpos, homing_axes=()):
            before = list(th.commanded_pos)
            real_set(newpos, homing_axes)
            if 2 in homing_axes:   # the firmware renamed the height. The bed did not move
                self.shift[2] += before[2] - newpos[2]

        def move(newpos, speed, line=None):
            start = list(th.commanded_pos)
            real_move(newpos, speed) if line is None else real_move(newpos, speed, line)
            self.watch(start, list(th.commanded_pos), speed)
        th.set_position, th.move = set_position, move
        gcode_move = self.printer.lookup_object("gcode_move")
        if gcode_move.move_transform is None:      # it kept a direct reference to the unwrapped move
            gcode_move.move_with_transform = move

    # --- geometry -------------------------------------------------------------------------------------------------
    def rest_height(self, x, y):
        """Nozzle tip height at which a nozzle over (x, y) touches the object or the plate."""
        best, d = 0., self.thing.edge(x, y)
        if d <= self.tip_r and not self.thing.in_hole(x, y, self.tip_r):
            best = self.thing.top(x, y)
        elif d > 0:
            best = max(best, self.thing.top(x, y) - (d - self.tip_r) / self.cone)
        return best

    def physical(self, p):
        """Where the tip of the head in use really is. Each head hangs a little differently, by its own offset."""
        head = getattr(self.toolhead.get_extruder(), "gcode_offset", None) or (0., 0., 0.)
        return [p[k] + self.shift[k] - head[k] for k in range(3)]

    def watch(self, start, end, speed):
        tool = self.toolhead.get_extruder().get_name()
        a, b = self.physical(start), self.physical(end)
        if self.homed_xy:
            self.moves.append([round(v, 5) for v in (*b, end[3] - start[3], speed)] + [tool])
        if not self.homed_xy:
            return
        length = math.dist(a, b)
        for i in range(int(length / 0.5) + 2):
            f = min(1., i * 0.5 / length) if length else 1.
            x, y, z = (a[k] + (b[k] - a[k]) * f for k in range(3))
            if y > DOCK_Y:
                continue
            gap = z - self.rest_height(x, y)
            if not self.probing and gap < -GRAZE and math.dist((x, y, z), self.contact) > 3 * (self.press + GRAZE):
                return self.crash("nozzle", x, y, z, gap)
            # The head body starts bodyHeight above the tip. Its footprint is a circle of bodyRadius.
            if self.thing.edge(x, y) < self.body_radius:
                room = z + self.body_height - self.peak()
                self.lowest_gap = min(self.lowest_gap, room)
                if room < 0:
                    return self.crash("head body", x, y, z, room)

    def peak(self):
        t = self.thing
        return t.height + abs(t.tilt_x) + abs(t.tilt_y)

    def crash(self, what, x, y, z, gap):
        self.crashes.append(dict(what=what, x=round(x, 3), y=round(y, 3), z=round(z, 3), overlap=round(-gap, 3)))

    # --- the sensor answer ----------------------------------------------------------------------------------------
    def touch(self, mcu_probe, pos, speed):
        start = self.toolhead.get_position()
        a, b = self.physical(start), self.physical(pos)
        length = math.dist(a, b)
        hit = None
        for i in range(int(length / STEP) + 1):
            f = min(1., i * STEP / length)
            x, y, z = (a[k] + (b[k] - a[k]) * f for k in range(3))
            if z <= self.rest_height(x, y) + 1e-9:
                hit = f
                break
        self.probing = True
        try:
            if hit is None:
                self.toolhead.manual_move(pos[:3], speed)
                self.toolhead.wait_moves()
                raise self.printer.command_error(NO_TRIGGER)
            if hit == 0. and length:
                raise self.printer.command_error("Probe triggered prior to movement")
            sideways = abs(b[2] - a[2]) < 1e-6
            error = self.random.gauss(0., self.noise["side" if sideways else "top"]) / length
            f = hit - STEP / length / 2. + self.press / length + error
            stop = [start[k] + (pos[k] - start[k]) * f for k in range(3)]
            self.toolhead.manual_move(stop, speed)
            self.toolhead.wait_moves()
        finally:
            self.probing = False
        self.contact = x, y, z = self.physical(stop)
        self.touches.append([round(v, 4) for v in self.physical(stop)] + ["side" if sideways else "top"])
        if sideways and self.push:          # an object that is not held down slides along with the push
            self.thing.x += self.push * (b[0] - a[0]) / length
            self.thing.y += self.push * (b[1] - a[1]) / length
        return stop + [start[3]]

    # --- commands -------------------------------------------------------------------------------------------------
    def cmd_xy_homed(self, gcmd):
        """Stands in for stall sensing, the one part of XY homing that needs motors. Each homing lands a little off, by noise.home."""
        self.toolhead.set_position([0., 0.] + list(self.toolhead.get_position()[2:]), homing_axes=(0, 1))
        if not self.homed_xy:      # a real printer applies the first head's offset three seconds after it starts
            self.printer.lookup_object("extruder_list")[0].active_gcode_offset()
        self.shift[0], self.shift[1] = (self.random.gauss(0., self.noise["home"]) for _ in range(2))
        self.homed_xy = True

    def cmd_mark(self, gcmd):
        self.mark = len(self.moves)

    def cmd_report(self, gcmd):
        self.toolhead.wait_moves()
        self.write_report()

    def write_report(self):
        if self.stopped:
            return
        with open(os.environ["VIRTUAL_U1_REPORT"], "w") as f:
            json.dump(dict(console="\n".join(self.console), moves=self.moves, touches=self.touches, crashes=self.crashes, mark=self.mark,
                           leastHeadRoom=round(self.lowest_gap, 3) if self.lowest_gap < 1e9 else None,
                           pose=dict(x=self.thing.x, y=self.thing.y, deg=math.degrees(self.thing.a))), f)


def load_config(config):
    return VirtualU1(config)
