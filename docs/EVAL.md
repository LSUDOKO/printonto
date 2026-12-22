# Test results

This page is written by `npm run evidence` from the files in [evidence](evidence). Do not edit it by hand.

**All of this is simulation. Nothing here was printed on a real U1.** The firmware is Snapmaker's own. The object, the nozzle that touches it and the errors of both are ours. [TESTERS.md](TESTERS.md) lists what only a real printer can answer.

## Whole jobs through Snapmaker's firmware

24 jobs. Each one runs the touch file in the firmware, solves the position from the console text the firmware wrote, makes the print file and runs that in the firmware too. Position, angle, size, height, tilt, dome, nozzle shape and head offsets are drawn at random, and the solver never sees them.

- Finished: 24 of 24. Crashes of nozzle or head body: 0.
- Worst place error of any of the 183,930 printed moves: 0.081 mm.
- Worst height error: 0.054 mm.
- Least room under the head body: 0.456 mm.
- The same prints without touching first would have been off by 2.3 mm on average.

3 of the jobs print 3 layers, the normal number. The others print one layer to save time. Position is set by the first layer.

| Job | Layers | Put down off by | Mean error (mm) | Worst error (mm) | Worst height error (mm) | Mean error without touching (mm) |
| --- | --- | --- | --- | --- | --- | --- |
| tile-100 | 3 | 1.68 mm, 0.19° | 0.026 | 0.03 | 0.02 | 1.68 |
| coaster-101 | 3 | 2.62 mm, 0.24° | 0.059 | 0.06 | 0.019 | 2.62 |
| faceplate-102 | 3 | 2.21 mm, 1.54° | 0.01 | 0.011 | 0.003 | 2.25 |
| tile-103 | 1 | 2.92 mm, -2.2° | 0.04 | 0.043 | 0.026 | 3.01 |
| coaster-104 | 1 | 2.94 mm, 1.39° | 0.056 | 0.056 | 0.037 | 2.94 |
| faceplate-105 | 1 | 1.67 mm, 2.65° | 0.01 | 0.011 | 0.029 | 2 |
| tile-106 | 1 | 2.43 mm, -2.29° | 0.051 | 0.053 | 0.007 | 2.56 |
| coaster-107 | 1 | 1.79 mm, 1.18° | 0.027 | 0.028 | 0.051 | 1.79 |
| faceplate-108 | 1 | 1.81 mm, 1.48° | 0.047 | 0.048 | 0.013 | 1.95 |
| tile-109 | 1 | 2.71 mm, 0.63° | 0.021 | 0.023 | 0.006 | 2.72 |
| coaster-110 | 1 | 2.63 mm, 1.96° | 0.028 | 0.028 | 0.031 | 2.63 |
| faceplate-111 | 1 | 2.69 mm, -2.4° | 0.019 | 0.024 | 0.015 | 2.97 |
| tile-112 | 1 | 2.45 mm, 0.31° | 0.046 | 0.052 | 0.023 | 2.45 |
| coaster-113 | 1 | 2.53 mm, -0.18° | 0.08 | 0.081 | 0.014 | 2.53 |
| faceplate-114 | 1 | 2.12 mm, 1.7° | 0.006 | 0.009 | 0.012 | 2.28 |
| tile-115 | 1 | 2.96 mm, 2.56° | 0.006 | 0.013 | 0.016 | 3.09 |
| coaster-116 | 1 | 2.81 mm, -1° | 0.03 | 0.03 | 0.054 | 2.81 |
| faceplate-117 | 1 | 2.54 mm, 2.48° | 0.028 | 0.031 | 0.014 | 2.58 |
| tile-118 | 1 | 1.76 mm, -3° | 0.05 | 0.061 | 0.016 | 2.09 |
| coaster-119 | 1 | 2.57 mm, -1.17° | 0.032 | 0.032 | 0.024 | 2.57 |
| faceplate-120 | 1 | 0.31 mm, -0.27° | 0.013 | 0.014 | 0.007 | 0.34 |
| tile-121 | 1 | 2.94 mm, 1.68° | 0.035 | 0.04 | 0.041 | 3 |
| coaster-122 | 1 | 1.93 mm, 1.54° | 0.039 | 0.039 | 0.022 | 1.93 |
| faceplate-123 | 1 | 1.27 mm, -0.03° | 0.038 | 0.04 | 0.017 | 1.27 |

A round object has no angle, so its design is compared after turning it to match.

## When something goes wrong

| The object was | File | What happened | Plastic on the object | Worst place and height error (mm) | Crashes |
| --- | --- | --- | --- | --- | --- |
| left alone | print | finished | yes | 0.022, 0.017 | 0 |
| moved 0.05 mm to the right | print | finished | yes | 0.067, 0.017 | 0 |
| moved 0.1 mm to the right | print | finished | yes | 0.116, 0.017 | 0 |
| moved 0.2 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 0.3 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 0.5 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 1 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 3 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 0.3 mm to the left | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 0.3 mm to the back | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 1 mm to the left | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 1 mm to the back | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned 0.2 degrees | print | finished | yes | 0.159, 0.017 | 0 |
| turned 0.5 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned 1 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned 3 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned -0.5 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned -1 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 5 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 8 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 20 mm to the right | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| moved 8 mm to the front | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned 10 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned -10 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned 45 degrees | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| turned 90 degrees | print | finished | yes | 61.916, 0.142 | 0 |
| lifted 0.5 mm by something under it | print | finished | yes | 0.022, 0.017 | 0 |
| lifted 5 mm by something under it | print | finished | yes | 0.022, 0.017 | 0 |
| lifted 0.1 mm at one edge by a wedge | print | finished | yes | 0.022, 0.045 | 0 |
| lifted 0.3 mm at one edge by a wedge | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| lifted 0.5 mm at one edge by a wedge | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| swapped for one 1 mm lower | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| taken off the bed before the print | print | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| never put on the bed | touch | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| placed 30 mm from the mark | touch | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| 6 mm taller than typed | touch | refused by the app: height | no |  | 0 |
| 3 mm lower than typed | touch | refused by the app: height | no |  | 0 |
| domed by 3 mm | touch | stopped by the firmware: No trigger on probe after full movement | no |  | 0 |
| sliding 0.05 mm at every touch | touch | stopped by the firmware: Probe samples exceed samples_tolerance | no |  | 0 |
| bed left high, nozzle 1 mm above it | touch | accepted | no |  | 0 |

The object here is the 98 mm tile. The check before printing allows each touched side to be 0.2 mm further away, so on a smaller object a larger angle can pass. The edge still ends up less than about 0.35 mm from its place. A square tile turned by exactly 90° looks the same to every touch, so that is not caught.

## What the printer does after a stop

A missed touch makes the U1 run its own `CANCEL_PRINT`. These runs start it with the nozzle beside the object and below its top, the worst place to be.

| Where it stopped | Runs | Macro finished | Went straight up first | Crashes |
| --- | --- | --- | --- | --- |
| tile, touch file, beside the object | 11 | 11 | 11 | 0 |
| tile, print file, beside the object | 4 | 4 | 4 | 0 |
| tile, print file, after a miss | 4 | 4 | 4 | 0 |
| coaster, touch file, beside the object | 11 | 11 | 11 | 0 |
| coaster, print file, beside the object | 4 | 4 | 4 | 0 |
| coaster, print file, after a miss | 4 | 4 | 4 | 0 |
| faceplate, touch file, beside the object | 11 | 11 | 11 | 0 |
| faceplate, print file, beside the object | 4 | 4 | 4 | 0 |
| faceplate, print file, after a miss | 4 | 4 | 4 | 0 |

## The file that shows the spot

| Object | Finished | Crashes | Plastic pushed out over the plate |
| --- | --- | --- | --- |
| tile | yes | 0 | no |
| coaster | yes | 0 | no |
| faceplate | yes | 0 | no |

## Accuracy over many placements

No firmware here, only the solver and the virtual object, because this needs thousands of tries. The error is measured at the point of the object furthest from its middle.

| Object | Placements | Mean (mm) | 95% are below (mm) | Worst (mm) | Mean without touching (mm) |
| --- | --- | --- | --- | --- | --- |
| tile | 3000 | 0.015 | 0.028 | 0.054 | 3.78 |
| coaster | 3000 | 0.008 | 0.016 | 0.035 | 2 |
| faceplate | 3000 | 0.015 | 0.027 | 0.051 | 3.8 |

### Where it stops working

These start from the usual errors and make one of them larger. "Accepted" means the app found the object and was willing to print on that top. The other placements were refused.

| Side touch noise (mm) | Accepted | Mean (mm) | Worst (mm) |
| --- | --- | --- | --- |
| 0.005 | 394 of 400 | 0.01 | 0.035 |
| 0.01 | 394 of 400 | 0.016 | 0.045 |
| 0.02 | 340 of 400 | 0.028 | 0.067 |
| 0.03 | 238 of 400 | 0.041 | 0.102 |
| 0.05 | 79 of 400 | 0.066 | 0.172 |
| 0.1 | 1 of 400 | 0.143 | 0.143 |

| Object slides per side touch (mm) | Accepted | Mean (mm) | Worst (mm) |
| --- | --- | --- | --- |
| 0 | 394 of 400 | 0.016 | 0.045 |
| 0.005 | 394 of 400 | 0.022 | 0.055 |
| 0.01 | 390 of 400 | 0.035 | 0.069 |
| 0.02 | 338 of 400 | 0.066 | 0.1 |
| 0.03 | 102 of 400 | 0.097 | 0.133 |
| 0.05 | 0 of 400 | none | none |

| Tilt of the top (mm) | Accepted | Mean (mm) | Worst (mm) |
| --- | --- | --- | --- |
| 0 | 400 of 400 | 0.014 | 0.043 |
| 0.2 | 400 of 400 | 0.016 | 0.038 |
| 0.4 | 400 of 400 | 0.02 | 0.05 |
| 0.6 | 0 of 400 | none | none |
| 0.8 | 0 of 400 | none | none |
