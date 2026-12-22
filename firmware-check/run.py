#!/usr/bin/env python3
"""Runs PrintOnto files through Snapmaker's U1 firmware with a virtual object on the bed.

usage: run.py jobs.json   (or - for standard input)

jobs.json is a list of {"name", "gcode", "truth"}. One JSON result per line goes to standard output:
what the firmware wrote to its console, every move, every touch, every crash, and whether the file finished.
"""
import json, os, re, shutil, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor

FIRMWARE = "/firmware"
HEADS = ("e0", "e1", "e2", "e3")

# These sections talk to a camera, a network, a tag reader or a motion sensor. homing_precise_corexy feels for the end of
# the X and Y axes with the motors, so virtual_u1 answers that one command. Everything else is Snapmaker's, untouched:
# limits, macros, touches, height homing, head changes, look-ahead and tool offsets.
NEEDS_HARDWARE = ("mqtt", "timelapse", "fm175xx_reader", "filament_detect", "resonance_tester", "homing_precise_corexy",
                  "phase_stepping", "lis2dw", "sc7a20", "sensor_accelerometer_identify", "park_detector",
                  "gcode_macro SHAPER_CALIBRATE")


def write_config(folder, truth):
    for name in os.listdir(f"{FIRMWARE}/lava"):
        if not name.endswith(".cfg"):
            continue
        keep, out = True, []
        for line in open(f"{FIRMWARE}/lava/{name}", encoding="utf-8"):
            if line.startswith("["):
                keep = not line[1:].startswith(NEEDS_HARDWARE)
            if keep and not line.startswith("park_detector:"):
                out.append(line)
        open(f"{folder}/{name}", "w", encoding="utf-8").writelines(out)
    with open(f"{folder}/printer.cfg", "a", encoding="utf-8") as f:
        f.write("\n" + open("/check/overrides.cfg", encoding="utf-8").read())
        for i, p in enumerate(truth["heads"]):      # where calibration found each head, as the firmware stores it
            f.write(f"\n[extruder{i or ''}]\nbase_position:\n  {p[0]}, {p[1]}, {p[2]}\n")


def run(job):
    folder = tempfile.mkdtemp(prefix="u1-")
    try:
        write_config(folder, job["truth"])
        json.dump(job["truth"], open(f"{folder}/truth.json", "w"))
        open(f"{folder}/in.gcode", "w").write(job["gcode"].rstrip() + "\nVIRTUAL_REPORT\n")
        cmd = ["python3", f"{FIRMWARE}/klippy/klippy.py", f"{folder}/printer.cfg", "-i", f"{folder}/in.gcode",
               "-o", "/dev/null", "-l", f"{folder}/log", "-d", "/boards/at32f403a.dict"]
        for h in HEADS:
            cmd += ["-d", f"{h}=/boards/at32f415.dict"]
        env = dict(os.environ, VIRTUAL_U1=f"{folder}/truth.json", VIRTUAL_U1_REPORT=f"{folder}/report.json", HOME=folder)
        try:
            code = subprocess.run(cmd, cwd=folder, env=env, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=300).returncode
        except subprocess.TimeoutExpired:
            code = "timed out"
        out = dict(name=job["name"], finished=code == 0)
        if os.path.exists(f"{folder}/report.json"):
            out.update(json.load(open(f"{folder}/report.json")))
        errors = [l for l in out.get("console", "").splitlines() if l.startswith("!!")]
        out["finished"] = code == 0 and not errors
        if "Internal error" in (errors or [""])[0]:
            log = open(f"{folder}/log", errors="replace").read()
            errors[0] += log[log.find("Traceback"):][:2000]
        out["error"] = errors[0] if errors else "" if code == 0 else open(f"{folder}/log", errors="replace").read()[-3000:]
        return out
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def main():
    source = sys.stdin if sys.argv[1] == "-" else open(sys.argv[1])
    jobs = json.load(source)
    with ThreadPoolExecutor(int(os.environ.get("WORKERS", "3"))) as pool:
        for result in pool.map(run, jobs):
            print(json.dumps(result), flush=True)


if __name__ == "__main__":
    main()
