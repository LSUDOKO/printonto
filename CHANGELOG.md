# Changelog

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Versions stay below 1.0 until PrintOnto has printed on a real U1.

## [Unreleased]

- The app is online at https://printonto.pages.dev.
- It opens with the portrait.
- A 75 second film: https://youtu.be/otPO79sLnGY.

## [0.2.0] - 2026-12-24

Still tested in simulation only. **Not printed on a real U1 yet.**

### Added

- Two pictures to print: a portrait after Vermeer and a wave after Hokusai, both in the public domain, on tiles of 110 × 140 mm and 140 × 100 mm.
- `scripts/art.ts` runs both through Snapmaker's firmware with all three layers. Result in `docs/evidence/art.json`.
- The 3D view shows the rails that carry the head, the filament going in, and reflections on computers with a graphics card.
- A new demo film with close-ups and a spoken explanation.

### Changed

- `scripts/film.ts` records the film shot by shot, with a moving camera.

## [0.1.0] - 2026-12-24

First public release. Tested in simulation only. **Not printed on a real U1 yet.**

### Added

- Finds the position, angle and top surface of a loose object from nozzle touches, with no extra hardware and no change to the firmware.
- Makes the spot file, the touch file and the four-colour print file for the Snapmaker U1.
- The print file touches the object again before printing and stops if it was moved.
- A safety check that reads every line of a file before it can be downloaded.
- Website with a virtual U1, 3D preview and live measurements. It runs in the browser and sends nothing anywhere.
- Command line with the same functions, including reading the console through Moonraker.
- Test bench that runs the files in Snapmaker's own U1 firmware against a virtual object that can be hit, moved and missed.
- Test plan for U1 owners, starting with checks that cannot damage anything.

[0.2.0]: https://github.com/LSUDOKO/printonto/releases/tag/v0.2.0
[0.1.0]: https://github.com/LSUDOKO/printonto/releases/tag/v0.1.0
