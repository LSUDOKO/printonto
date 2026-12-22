# Firmware check

Runs G-code through Snapmaker's own U1 firmware (Klipper's batch mode, commit `ec74215dee20`) with a virtual object on the bed.

```sh
npm run firmware:build
docker run --rm -i --network none printonto-firmware - < jobs.json
```

`jobs.json` is a list of `{ "name", "gcode", "truth" }`. `scripts/firmware.ts` shows how to fill `truth`. You get one line of JSON per job with the console text, every move, every touch, every crash and the reason if it stopped.

| Real | Replaced |
| --- | --- |
| Limits, macros, `PROBE`, height homing, head changes, look-ahead, tool offsets | The answer of the nozzle sensor, which comes from the virtual object |
| Printer settings in `lava/*.cfg` | X and Y homing, which feels for the end of the axes with the motors |
| | Heaters reach their temperature at once. Camera, network, tag reader and motion sensors are switched off |

The virtual object reports a crash when the nozzle or the head body enters it anywhere except in a touch.
