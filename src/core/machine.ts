/** Every fixed number about the printer, with where it comes from. Nothing else in the code repeats these. */
export const U1 = {
  /** Reach of the axes in mm. Snapmaker/u1-klipper lava/printer.cfg [stepper_x], [stepper_y], [stepper_z]. */
  axis: { x: [0, 271], y: [0, 335], z: [-6, 275] },
  /** Area of the plate the firmware itself levels. lava/printer.cfg [bed_mesh] mesh_min and mesh_max. */
  plate: { min: 3, max: 267 },
  /** Heads drive along this line to reach their docks. lava/printer.cfg [extruder] y_idle_position. */
  dockY: 250,
  /** Height of the head body above the nozzle tip. Snapmaker Orca, "Snapmaker U1 (0.4 nozzle)", nozzle_height. */
  bodyHeight: 2.5,
  /** Nothing taller may stand this close to a low nozzle. Same profile, extruder_clearance_radius. */
  bodyRadius: 72.5,
  /** Hottest nozzle setting. lava/printer.cfg [extruder] max_temp. */
  maxNozzle: 300,
  /** Coldest nozzle that may push filament. lava/printer.cfg [extruder] min_extrude_temp. */
  minExtrude: 170,
  /** The firmware's own setting for sideways touches. lava/xyz_offset_calibration.cfg, SAMPLE_TRIG_FREQ. */
  triggerFrequency: 450,
  /** The firmware's own speed for sideways touches in mm/s. Same line, PROBE_SPEED. */
  touchSpeed: 2,
  /** The firmware counts a touch as this far below the surface. lava/printer.cfg [inductance_coil extruder] z_offset. */
  touchPress: 0.05,
  /** Retraction in mm. Same Orca profile, retraction_length. */
  retract: 1.5,
  filamentDiameter: 1.75,
} as const;

/** Numbers we chose. The reason is next to each one. They are assumptions until a real U1 confirms them. */
export const CHOICE = {
  /** A side touch happens this far below the local top. More than a small edge rounding, less than bodyHeight. */
  sideDepth: 1,
  /** The object may differ this much from the height you typed. */
  heightTolerance: 1.5,
  /** Travel height above the middle of the top. */
  travelClearance: 3,
  /** Extra room when the bed is first lowered and when the top is touched for the first time. */
  firstClearance: 10,
  /** Before printing, each side is touched again. An edge this much further away than before stops the print. */
  gate: 0.2,
  /**
   * Before a side is approached, the top is touched this far inside the opposite edge. If the object slid towards the
   * nozzle by more than this and a nozzle radius, that spot is bare and the job stops while the nozzle is still above it.
   */
  guardInset: 2.5,
  /** Those touches may go only this much lower than last time, so an object with a wedge under one edge is caught too. Half a layer. */
  guardGate: 0.1,
  /** The side approach starts this far out. Must stay larger than guardInset plus gate and a worn nozzle. */
  gateStart: 6,
  /** The object may differ this much from the width or diameter you typed. */
  sizeTolerance: 1,
  /** Largest radius of nozzle that can meet an edge at sideDepth. Used only to leave room. */
  nozzleRoom: 2,
  /** Slope of the nozzle's cone, half angle in degrees. Used to correct for tilted tops. Being 10 degrees off leaves a third of a small error. */
  coneDeg: 35,
  /** Touches further apart than this from the solved outline mean the numbers cannot be trusted. */
  maxFitError: 0.12,
  /** Some side touches are repeated. A larger change means the object slid. Three times the firmware's own tolerance. */
  maxShift: 0.06,
  /** Touches further than this from the fitted top mean the surface is not smooth enough. */
  maxTopError: 0.08,
  /**
   * Largest height difference over the whole top. While a side is touched the head body is bodyHeight - sideDepth
   * = 1.5 mm above the edge, so this leaves 0.5 mm over the highest point.
   */
  maxRelief: 1,
  /** Steepest slope in degrees. The flat of a 0.4 nozzle is about 1 mm wide, so 5 degrees digs in 0.04 mm. */
  maxSlope: 5,
  /** Shortest object. A missed touch must end above the plate. */
  minHeight: 3,
  /** Tallest object. Leaves room to lift over it, and nothing here needs more. */
  maxHeight: 60,
} as const;
