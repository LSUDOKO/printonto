# Every number and its source

Kinds of source: **firmware** is a file in [Snapmaker/u1-klipper](https://github.com/Snapmaker/u1-klipper) at commit `ec74215dee20`. **Orca** is the "Snapmaker U1 (0.4 nozzle)" profile in Snapmaker Orca. **Simulated** was measured by `npm run evidence`. **Assumed** was chosen by us and needs a real U1 to confirm it.

## The printer

| Number | Value | Source |
| --- | --- | --- |
| Travel of the axes | X 0 to 271, Y 0 to 335, Z −6 to 275 mm | firmware, `lava/printer.cfg`, `[stepper_x]`, `[stepper_y]`, `[stepper_z]` |
| Area the firmware levels | 3 to 267 mm | firmware, `lava/printer.cfg`, `[bed_mesh]` |
| Line the heads drive along to their docks | Y 250 mm | firmware, `lava/printer.cfg`, `y_idle_position` |
| Fastest bed movement | 30 mm/s | firmware, `lava/printer.cfg`, `max_z_velocity` |
| Coldest and hottest nozzle | 170 and 300 °C | firmware, `lava/printer.cfg`, `min_extrude_temp`, `max_temp` |
| Height the firmware gives a touch | −0.05 mm | firmware, `lava/printer.cfg`, `z_offset` |
| Side touch speed, sensitivity, tolerance | 2 mm/s, 450, 0.02 mm | firmware, `lava/xyz_offset_calibration.cfg`, `PROBE_XYZ_OFFSET_CALIBRATE` |
| Head body above the nozzle tip | 2.5 mm | Orca, `nozzle_height` |
| Room needed around a low nozzle | 72.5 mm | Orca, `extruder_clearance_radius` |

## What we chose

All of these are **assumed**. The reasons are next to the values in [`src/core/machine.ts`](../src/core/machine.ts).

| Number | Value |
| --- | --- |
| Depth of a side touch below the top | 1 mm |
| Extra travel in the check before printing | 0.2 mm |
| How much lower a touch of the top may go in that check | 0.1 mm |
| How far inside an edge that check touches the top, and how far out it goes down | 2.5 mm, 6 mm |
| Error allowed in the typed height, and in the typed size | 1.5 mm, 1 mm |
| Largest height difference over the top, steepest slope | 1 mm, 5° |
| Slide that is refused | more than 0.06 mm |
| Touch that does not fit the outline | more than 0.12 mm |
| Half angle of the nozzle's cone | 35° |
| Touch temperature | 130 °C, the firmware's own homing temperature. 50 °C for plastic |

## What the simulation assumes

The results are only as good as these. The ranges were drawn at random for every job.

| Assumed | Value |
| --- | --- |
| Spread of one side touch, of one top touch (one sigma) | 0.01 mm, 0.005 mm |
| Spread of X and Y zero between the two files (one sigma) | 0.02 mm |
| How far the nozzle presses in before the sensor answers | 0.02 to 0.08 mm |
| Radius of the nozzle tip, half angle of its cone | 0.4 to 0.7 mm, 25° to 45° |
| Error in the typed size and height | up to 0.5 mm |
| Dome and tilt of the top | up to 0.4 mm, up to 0.2 mm each way |
| Heads against each other | exactly where calibration says |

The first line matters most. With three times that spread, 0.03 mm, the app refuses about four in ten placements. See [EVAL.md](EVAL.md#where-it-stops-working).

## What we claim

| Claim | Kind | Where |
| --- | --- | --- |
| 24 of 24 jobs finished without a crash, worst place error 0.081 mm | simulated, Snapmaker's firmware | [firmware-jobs.json](evidence/firmware-jobs.json) |
| The portrait and the wave, three layers each, finished without a crash, worst place errors 0.039 and 0.017 mm | simulated, Snapmaker's firmware, not part of the 24 | [art.json](evidence/art.json), made by [art.ts](../scripts/art.ts) |
| 2.3 mm average error without touching | simulated, objects put down within 3 mm and 3° | [firmware-jobs.json](evidence/firmware-jobs.json) |
| The 98 mm tile, moved 0.3 to 20 mm or turned 0.5° to 45°, stops the print before any plastic and without a crash | simulated, Snapmaker's firmware, 20 cases | [mishaps.json](evidence/mishaps.json) |
| A tile lifted evenly by 0.5 or 5 mm is still printed at the right height | simulated, Snapmaker's firmware | [mishaps.json](evidence/mishaps.json) |
| After a stop, the U1's own cancel routine goes straight up | simulated, Snapmaker's macro | [stops.json](evidence/stops.json) |
| Worst error over 9,000 placements 0.054 mm | simulated, without the firmware | [accuracy.json](evidence/accuracy.json) |
| 58 broken files are all caught | test | [files.test.ts](../test/files.test.ts) |
| The website contacts no other server | test | [site-check.ts](../scripts/site-check.ts) |
| It works on a real U1 | **not tested** | [TESTERS.md](TESTERS.md) |
