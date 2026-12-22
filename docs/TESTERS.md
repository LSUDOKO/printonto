# Test plan for a real U1

Nobody has run PrintOnto on a real U1. If you have one, these steps answer the open questions in order of risk. Stop at the first step that fails and [send a report](https://github.com/LSUDOKO/printonto/issues/new?template=u1-test.yml). A failure is as useful as a success.

Keep a hand near the power switch. You run this at your own risk.

| Step | Do this | It answers | Pass |
| --- | --- | --- | --- |
| 0 | Printer off. Measure how far the lowest part around the nozzle is above its tip. | Is there room beside an object? The app assumes 2.5 mm, from a slicer profile | 2.5 mm or more. If it is less, stop here and tell us |
| 1 | Empty bed. Run the **spot file** for the Tile example. | Are homing, limits and clearances right? | The nozzle stops about 1 mm above the plate at four corners of a 98 mm square |
| 2 | Run the **touch file** with nothing on the bed. | Does a missed touch stop safely? | `No trigger on probe after full movement`, and the nozzle never reaches the plate at that spot |
| 3 | Print a 98 × 98 × 8 mm block in PETG or ABS on this U1, with 3 mm corners. Leave it stuck to the plate. Switch off "Can take a 130 °C nozzle". Run the touch file. | Does the sensor feel plastic, and is the result right? | The app accepts the text. The slicer knows where the block is, so compare the two positions |
| 4 | Run the touch file of step 3 five times. | How well does the U1 repeat its X and Y zero? | Positions within 0.05 mm of each other |
| 5 | Take the block off, tape it down slightly crooked and run the touch file. | Does tape hold against side touches? | The app does not say that the object slid |
| 6 | Make the print file with 1 layer. Before you run it, move the block by about 1 mm. | Does the check before printing work, and what does the printer do after it stops? | It stops before any plastic, and the bed goes down before the head moves sideways |
| 7 | Tape it down again, run the touch file, then a 1-layer print. | Does the design land where it should? | Measure the margin on all four sides. Opposite margins differ by less than 0.4 mm |
| 8 | Repeat 5 and 7 with a ceramic tile, then with wood. | Does the sensor feel them, and does PLA stick? | As above |

## What to send

- the console text of every run, from start to end
- the job file ("Save this job")
- photos of the result from straight above, with a ruler in the picture
- your firmware version and whether anything on the printer is changed

## What each answer changes

| If | Then |
| --- | --- |
| Side touches need more or less force | `SAMPLE_TRIG_FREQ` becomes a setting per material |
| X and Y zero repeat worse than 0.05 mm | Both steps move into one session without homing in between |
| Tape does not hold | Fewer and slower side touches, or a printed frame around the object |
| The head body comes too close | `sideDepth` and `maxRelief` in `machine.ts` get smaller |
