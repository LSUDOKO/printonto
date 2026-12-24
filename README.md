<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/logo-dark.svg">
    <img src="docs/brand/logo-light.svg" alt="PrintOnto" width="440">
  </picture>
</p>

<p align="center"><b>Print on things you already own.</b><br>
The Snapmaker U1 touches an object to find exactly where it lies, then prints four colours lined up with it.</p>

<p align="center"><a href="https://printonto.pages.dev"><b>Try it in your browser: printonto.pages.dev</b></a> &nbsp;|&nbsp; <a href="https://youtu.be/otPO79sLnGY"><b>Watch the film (75 seconds)</b></a></p>

<p align="center">
  <a href="https://github.com/LSUDOKO/printonto/actions/workflows/check.yml"><img alt="Tests" src="https://github.com/LSUDOKO/printonto/actions/workflows/check.yml/badge.svg?branch=main"></a>
  <a href="https://github.com/LSUDOKO/printonto/releases/latest"><img alt="Release" src="https://img.shields.io/github/v/release/LSUDOKO/printonto?style=flat-square&color=ff5a3c"></a>
  <a href="https://github.com/LSUDOKO/printonto/pkgs/container/printonto"><img alt="Container on ghcr.io" src="https://img.shields.io/badge/ghcr.io-printonto-5b8cff?style=flat-square&logo=docker&logoColor=white"></a>
  <a href="LICENSE"><img alt="Licence GPL-3.0" src="https://img.shields.io/badge/licence-GPL--3.0-35c48b?style=flat-square"></a>
  <img alt="Status: simulation only" src="https://img.shields.io/badge/status-simulation%20only-ffc23d?style=flat-square">
</p>

<img src="docs/images/portrait.gif" alt="A white tile lies crooked on the virtual bed. The nozzle touches its top and sides, then prints a four-colour portrait lined up with the tile. The camera moves in until the single printed lines can be seen" width="100%">

> [!IMPORTANT]
> **Simulation. Not printed on a real U1 yet.** I do not own one. Every file runs through Snapmaker's own U1 firmware with a virtual object on the bed, and all numbers here come from there. If you have a U1, the [test plan](docs/TESTERS.md) starts with checks that cannot damage anything.

<a href="https://youtu.be/otPO79sLnGY"><img src="docs/images/film.webp" alt="Watch the film on YouTube, 75 seconds: a print head draws a four-colour portrait on a tile, in simulation" width="100%"></a>

## The problem

A slicer assumes the bed is empty. A tile, a coaster or a control panel lies wherever your hand put it, a few millimetres off and a little turned. Print on it anyway and the picture misses.

<table>
<tr>
<td width="50%"><img src="docs/images/blind.webp" alt="The portrait is off centre, turned against the tile and hangs over its edge"><br><b>Without finding the object.</b> The portrait lands where the tile should have been.</td>
<td width="50%"><img src="docs/images/printed.webp" alt="The portrait sits straight on the tile"><br><b>With PrintOnto.</b> The portrait lands on the tile, turned the same way.</td>
</tr>
</table>

<img src="docs/images/portrait-close.webp" alt="Close-up of the simulated portrait. Every printed line of the face can be seen" width="100%">

Every line in these pictures is a move from the real print file, drawn where the simulated nozzle would lay it. The portrait takes four heads, about 10 g of filament and about 79 minutes. It ran through Snapmaker's firmware with all three layers: no crash, worst place error [0.039 mm](docs/evidence/art.json).

## How it works

1. **Describe the object.** Rectangle or circle, its size, its height and any holes.
2. **Run the touch file.** The nozzle touches the top and the sides. It never pushes filament.
3. **Paste the printer's console text.** PrintOnto works out the position, the angle and the shape of the top.
4. **Run the print file.** It is made for that exact spot. It first touches the top and all four sides again, and stops if the object has moved.

Nothing is installed on the printer. The whole app runs in your browser and sends nothing anywhere.

<img src="docs/images/opposite-sides.svg" alt="Diagram: two opposite touches move outwards by the same amount, so the middle stays put" width="100%">

One touch cannot say where an edge is, because nobody knows the exact width of the nozzle or the exact size of the object. Two touches on opposite sides can, because both errors cancel in the middle. [How it works](docs/HOW-IT-WORKS.md) has the maths and the limits.

### It stops when something moved

<img src="docs/images/stopped.gif" alt="The tile is pushed aside after it was found. The print file touches the place where the tile should be, meets nothing, and stops" width="100%">

If the object moved by 0.3 mm or more after it was found, the print file finds out before any plastic is used.

## What the simulation shows

| Test | Result |
| --- | --- |
| Jobs through Snapmaker's firmware, 21 of them with one layer | 24 of 24 finished, no crashes |
| Worst place error of any printed move | 0.081 mm |
| Average error of the same prints without touching first | 2.3 mm |
| A 98 mm tile moved by 0.3 to 20 mm, or turned by 0.5° to 45°, before printing | the firmware stopped before any plastic, all 20 times |
| Deliberately broken files | all 58 caught by the safety check |

These numbers rest on [assumptions](docs/CLAIMS.md#what-the-simulation-assumes), above all that a touch repeats within 0.01 mm. If a real U1 is three times worse, the app refuses about four in ten placements instead of printing them wrong. [Every result](docs/EVAL.md) includes the point where it stops working. [Every number and its source](docs/CLAIMS.md).

## Try it

Open **[printonto.pages.dev](https://printonto.pages.dev)**. Nothing to install, and your files stay in your browser.

Or run your own copy with Docker:

```sh
docker run --rm -p 8080:8080 ghcr.io/lsudoko/printonto
```

Then open http://localhost:8080. Or from the source, with Node 22.12 or newer:

```sh
git clone https://github.com/LSUDOKO/printonto && cd printonto
npm install
npm run dev
```

Drag the tile, press **Find it**, then **Print on it**. To use your own U1, choose **My U1** and follow the [guide](docs/GUIDE.md).

<table>
<tr>
<td width="50%"><img src="docs/images/wave.webp" alt="The Great Wave in four colours on a wide white tile"><br><b>A picture on a wide tile.</b> The bare tile is the fifth colour.</td>
<td width="50%"><img src="docs/images/panel.webp" alt="Dials printed around the three holes of a control panel"><br><b>Around holes that are already there.</b> Dials on a control panel, lined up with its three holes.</td>
</tr>
</table>

Portrait after Johannes Vermeer, wave after Katsushika Hokusai, both in the public domain ([sources](public/art/README.md)). Your own picture works too: choose **Picture** in step 2.

<table>
<tr>
<td width="68%"><img src="docs/images/app.webp" alt="The app with the portrait on a tile, the settings and the result of the safety check"><br><b>The app.</b> Describe the object, find it, print on it.</td>
<td width="32%"><img src="docs/images/phone.webp" alt="The app on a phone"><br><b>On a phone.</b> The same app next to the printer.</td>
</tr>
</table>

### From the command line

```sh
npm run cli -- find job.json
npm run cli -- console http://your-printer --out console.txt    # only reads, through Moonraker
npm run cli -- print job.json console.txt
```

## Check it yourself

```sh
npm test                             # solver, files, 58 broken files, command line
npm run build && npm run test:site   # the website in a real browser (needs Chrome)
npm run firmware:build               # Snapmaker's firmware in Docker, once, 1.1 GB
npm run evidence                     # makes every number in docs/EVAL.md again, a few minutes
```

## What is new and what is not

Touching a bed, bending G-code to a measured height and finding a part's corner with a probe are all old ideas. [Prior art](docs/HOW-IT-WORKS.md#prior-art) lists the work this builds on. I found no tool that does these together on the U1:

- finds position **and** angle of a loose object with the printer's own nozzle, with no extra hardware and no change to the firmware
- prints four colours registered to that object, including around holes it already has
- lets the print file itself refuse to start when the object has moved
- tests the files in the printer's real firmware against an object that can be hit, pushed and missed

## What is in the repository

| Folder | What is in it |
| --- | --- |
| [`src/core`](src/core) | Solver, file makers and safety check. No user interface, runs in Node and in the browser |
| [`src/site`](src/site) | The website and its 3D view |
| [`firmware-check`](firmware-check) | Runs any U1 G-code through Snapmaker's firmware and reports moves, touches and crashes |
| [`docs`](docs) | [Guide](docs/GUIDE.md), [how it works](docs/HOW-IT-WORKS.md), [results](docs/EVAL.md), [sources](docs/CLAIMS.md), [test plan](docs/TESTERS.md) |

`src/core` and `firmware-check` are useful without the rest.

## Help

Do you own a U1? One evening with the [test plan](docs/TESTERS.md) would answer questions no simulation can. [Contributing](CONTRIBUTING.md) explains the rest, and the [changelog](CHANGELOG.md) lists what changed.

Licence: [GPL-3.0](LICENSE), like Klipper and Snapmaker's firmware. PrintOnto is an independent project and is not made by Snapmaker.
