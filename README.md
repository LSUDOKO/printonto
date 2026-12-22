# PrintOnto

Put something you already own on the bed of a Snapmaker U1. The nozzle touches it to find exactly where it lies, then prints a four-colour design lined up with it.

![A tile lying crooked on the bed with a four-colour rosette printed in its middle](docs/images/printed.webp)

*Simulation. This is the website's own preview.*

> **Not printed on a real U1 yet.** I do not own one. Every file runs through Snapmaker's own U1 firmware with a virtual object on the bed, and that is where all numbers here come from. If you have a U1, the [test plan](docs/TESTERS.md) starts with checks that cannot damage anything.

## The problem

A slicer assumes the bed is empty. A tile, a coaster or a control panel lies wherever your hand put it, a few millimetres off and a little turned. Print on it anyway and the design misses.

| Without finding the object | With PrintOnto |
| --- | --- |
| ![The rosette is off centre and turned against the tile](docs/images/blind.webp) | ![The rosette is centred on the tile](docs/images/printed.webp) |

## How it works

1. **Describe the object.** Rectangle or circle, its size, its height and any holes.
2. **Run the touch file.** The nozzle touches the top and the sides. It never pushes filament.
3. **Paste the printer's console text.** PrintOnto works out the position, the angle and the shape of the top.
4. **Run the print file.** It is made for that exact spot. It first touches the top and all four sides again, and stops if the object has moved.

If the object moved by 0.3 mm or more in between, the print file finds out before any plastic is used.

![The tile was moved. The red outline shows where the printer expects it, and the job has stopped](docs/images/stopped.webp)

Nothing is installed on the printer. The whole app runs in your browser and sends nothing anywhere.

![Diagram: two opposite touches move outwards by the same amount, so the middle stays put](docs/images/opposite-sides.svg)

One touch cannot say where an edge is, because nobody knows the exact width of the nozzle or the exact size of the object. Two touches on opposite sides can, because both errors cancel in the middle. [How it works](docs/HOW-IT-WORKS.md) has the maths and the limits.

## What the simulation shows

| | |
| --- | --- |
| Jobs through Snapmaker's firmware, 21 of them with one layer | 24 of 24 finished, no crashes |
| Worst place error of any printed move | 0.081 mm |
| Average error of the same prints without touching first | 2.3 mm |
| A 98 mm tile moved by 0.3 to 20 mm, or turned by 0.5° to 45°, before printing | the firmware stopped before any plastic, all 20 times |
| Deliberately broken files | all 58 caught by the safety check |

These numbers rest on [assumptions](docs/CLAIMS.md#what-the-simulation-assumes), above all that a touch repeats within 0.01 mm. If a real U1 is three times worse, the app refuses about four in ten placements instead of printing them wrong. [Every result](docs/EVAL.md) includes the point where it stops working. [Every number and its source](docs/CLAIMS.md).

## Try it

You need Node 22.12 or newer.

```sh
git clone https://github.com/LSUDOKO/printonto && cd printonto
npm install
npm run dev
```

Drag the tile, press **Find it**, then **Print on it**. To use your own U1, choose **My U1** in step 3 and follow the [guide](docs/GUIDE.md).

The same thing from the command line:

```sh
npm run cli -- find job.json
npm run cli -- console http://your-printer --out console.txt    # only reads, through Moonraker
npm run cli -- print job.json console.txt
```

## Check it yourself

```sh
npm test                    # solver, files, 58 broken files, command line
npm run build && npm run test:site   # the website in a real browser (needs Chrome)
npm run firmware:build      # Snapmaker's firmware in Docker, once, 1.1 GB
npm run evidence            # makes every number in docs/EVAL.md again, a few minutes
```

## What is new and what is not

Touching a bed, bending G-code to a measured height and finding a part's corner with a probe are all old ideas. [Prior art](docs/HOW-IT-WORKS.md#prior-art) lists the work this builds on. I found no tool that does these together on the U1:

- finds position **and** angle of a loose object with the printer's own nozzle, with no extra hardware and no change to the firmware
- prints four colours registered to that object, including around holes it already has
- lets the print file itself refuse to start when the object has moved
- tests the files in the printer's real firmware against an object that can be hit, pushed and missed

## Use the parts

The code in [`src/core`](src/core) has no user interface in it and works in Node and in the browser. [`firmware-check`](firmware-check) runs any U1 G-code through Snapmaker's firmware and reports moves, touches and crashes. Both are useful without the rest.

Licence: [GPL-3.0](LICENSE), like Klipper and Snapmaker's firmware.
