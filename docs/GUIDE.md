# Guide for a real U1

**No one has done this on a real U1 yet.** Do the [test plan](TESTERS.md) first. Stay next to the printer with a hand near the power switch until you trust it.

## What you can print on

| | Allowed |
| --- | --- |
| Shape | Rectangle with straight or rounded corners, or circle |
| Height | 3 to 60 mm |
| Top | Smooth. At most 1 mm between its highest and lowest point, at most 5° steep |
| Sides | Straight down for at least the top 2 mm. A small rounded edge is fine |
| Holes | Any round holes. A circle may only have a hole in its middle, because its angle cannot be found |
| Material | Wood, tile, stone and metal are touched at 130 °C. Switch that off for plastic, which is touched at 50 °C |

Do not use anything that melts, burns, breaks when pressed or gives off fumes when warm. The app refuses objects that leave no room to touch the bare plate at least 72.5 mm away from them.

## Before you start

1. Open the U1's web page. On the touchscreen turn on **Settings, Maintenance, Advanced Mode** and restart. Then open `http://` and the printer's address in a browser on the same network. This is Fluidd. The path comes from [two](https://github.com/paxx12/SnapmakerU1-Extended-Firmware/blob/develop/docs/firmware_config.md) [guides](https://github.com/ubaccu/u1-filament-automation/blob/main/docs/PRINTER_SETUP.md) by U1 owners and I could not check it myself.
1. Load your filaments. Head 1 also does all the touching.
2. Run the U1's own head calibration if you changed a nozzle. The heads can only line up with each other as well as that calibration.
3. Clean the nozzle of head 1. A blob of plastic on it moves every touch.
4. Measure the object with a ruler or a caliper. Within 1 mm is enough. Clean its top with alcohol.

## Steps

1. Open the app, describe the object and pick a design. In step 3 choose **My U1**.
2. **Spot file.** Take everything off the bed and run it. The nozzle homes hot, cools to 45 °C, and only then stops 1 mm above the plate at four points for ten seconds each. Mark the points with tape while it stands still. Keep your hands away while it moves.
3. Fix the object between the marks with thin double-sided tape. Push it by hand. It must not move.
4. **Touch file.** Run it. It takes a few minutes and pushes no filament.
5. Open the printer's console in Fluidd. Select everything and copy it. Paste it into the app and press **Read the console text**.
6. Check the numbers. "Off the mark by" should match what you see on the bed.
7. **Print file.** Download it and run it without touching the object. If you did pick it up, go back to step 4. It feels the top and all four sides again first.

Do not start either file from a slicer, and do not edit them.

## If the printer stops

After a missed touch the U1 runs its own cancel routine. By its [source](https://github.com/Snapmaker/u1-klipper/blob/ec74215dee20/lava/fluidd.cfg) it lowers the bed first, moves nothing sideways before that, and switches the heaters off. If you stop it in another way, lower the bed before you move the head by hand or from the screen. The nozzle may be beside the object and below its top.

## Messages

| Message | What to do |
| --- | --- |
| `!! No trigger on probe after full movement` while printing | The object moved, or it is missing. Fix it down better and run the touch file again. |
| `!! No trigger on probe after full movement` while touching | The object is missing, far from the marks, or its top is not flat enough. |
| `!! Probe samples exceed samples_tolerance` | The object gives way when touched, or the nozzle is dirty. |
| The object slid while it was touched | Use more tape. |
| One touch is off the outline you described | Wrong shape or size, or dirt on an edge. |
| The object is turned further than you said | Straighten it between the marks. |
| This console text belongs to another object or placement | You changed a setting after making the touch file. Open the saved job or run the new touch file. |

## Sticking

Whether PLA holds on your object is not something a simulation can say. Common advice is to roughen the top, clean it with alcohol, or use a thin coat of glue stick or primer. Print one small design first.
