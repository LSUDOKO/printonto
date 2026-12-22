# How it works

## 1. Both files share one zero

The U1 finds X and Y by feeling for the ends of its axes, and Z by touching the plate. Both files do this in the same way, with the same head and at the same bare spot of the plate, so a position measured by the first file is valid in the second.

The bed is lowered before any sideways move, because an object is standing on it.

## 2. Touching

The U1 can feel contact with its nozzle in every direction. It uses this to line up its four heads. PrintOnto uses the same `PROBE` command with the same speed and sensitivity, on your object.

- **Top.** Up to 25 points on a grid, plus one next to every side touch.
- **Sides.** Two touches on each side of a rectangle, eight around a circle, each 1 mm below a spot on the top that was measured a moment earlier. A wrong typed height cannot make a side touch deeper.
- **Repeats.** Some touches are done twice. If the answer changes by more than 0.06 mm, the object slid and the result is refused.

After the first touch of the top, all heights are counted from that touch. Every touch has a travel limit, so a miss ends in the air.

## 3. Solving

Unknown: position `x`, `y`, angle `θ`, and one distance per direction, `a` for left and right and `b` for front and back. That distance holds everything that pushes opposite contacts apart by the same amount: nozzle radius, how far the sensor presses in, and half the error in the typed size.

For a side with outward direction `u(θ)`, half-width `w` and measured contact `p`:

```
(p − c) · u(θ) = w + a        c = (x, y)
```

Eight equations and five unknowns, solved by least squares (Gauss–Newton). `a` has the same sign on both sides, so it cancels in `c`. Two touches on the same side give the angle. A circle has no angle and needs only `x`, `y` and `a`.

When the top is tilted, the nozzle's cone meets one edge a little higher than the other. The solver corrects for that with an assumed cone of 35°. [EVAL.md](EVAL.md) draws the real cone at random between 25° and 45°.

The heights are fitted with a quadratic surface. Points further than 0.08 mm from it mean the top is not smooth, and the app refuses.

## 4. Printing

The design is cut to the object, with a bare margin around the outline and the holes. Each colour goes to one head. Every move is split into pieces of at most 2 mm that follow the measured top, and the stored bed mesh is switched off so heights are not corrected twice.

## 5. The check before printing

The print file first touches all four sides again. Each touch may travel only 0.2 mm further than where that side was. If the object moved away from any touch, that touch finds nothing, the firmware reports an error and the job stops. A shift in any direction moves at least one side away. Small turns are the weak spot. 0.2° still passed in the test and 0.5° did not.

## 6. The safety check

`src/core/check.ts` reads the finished file line by line, as text. It shares the printer's limits and the measured surface with the code that wrote the file, and nothing else. Commands that are not on its list are refused. It follows each move in 0.5 mm steps and looks at what is under the nozzle and under the head body. If anything is wrong, the app does not offer the file. The tests feed it 44 files that were broken on purpose, and it finds every one.

## Limits

- Rectangles and circles only.
- It places a flat design of 1 to 5 layers. It does not print tall shapes on objects.
- All heads are used as the firmware's own calibration left them. An error there shows up between colours.
- The virtual object is a model. It has noise, a wrong size, a tilted and domed top, a worn nozzle and it can slide. It does not have dirt, soft edges, or a sensor that behaves differently on wood.

## Prior art

| Work | What it does | What is different here |
| --- | --- | --- |
| [Klipper bed mesh](https://www.klipper3d.org/Bed_Mesh.html) | Measures the bed and bends moves to it | Knows nothing about an object's position or angle |
| [ZLeveler](https://github.com/emard/zleveler), [CodeBedLeveler](https://github.com/gean634n/CodeBedLeveler) | Put a measured height map into finished G-code | Height only |
| [Conformal printing onto uneven surfaces](https://www.nature.com/articles/s41598-023-48547-x), Scientific Reports, 2023 | Prints on uneven objects | Not made for the U1, its four heads or its nozzle sensor |
| [Impasto](https://fabscene.com/new/make/impasto-non-planar-multicolor-surface-decoration-bambu-studio/) | Paints up to four colours over curved prints that the same job made | The position is already known, because the printer just made the object |
| Work offsets on CNC mills | Find a part's corner or middle with a probe | The idea behind the opposite touches. Used here with a hot nozzle, plus angle and surface |
