# Architecture

TypeScript, Vite and three.js. It runs in a browser; the Electron shell comes with the first
Windows package. Tests: vitest.

| Folder | Job |
|---|---|
| `src/shared` | Contracts between modules (`types.ts`) and the deterministic maths (`dmath.ts`) |
| `src/track` | A circuit from a list of corners (`grey.ts`, `build.ts`), and the racing line (`line.ts`) |
| `src/sim` | The car (`car.ts`), laps and world (`index.ts`), its numbers (`params.ts`), a scripted driver (`driver.ts`), pretend slow hands (`hands.ts`), road test (`measure.ts`) |
| `src/input` | Keyboard, mouse, controller, steering wheel to `InputCmd`; rumble |
| `src/render` | World, car, cameras, tyre marks, smoke, picture tiers |
| `src/audio` | Engine, tyres, wind and kerbs, made in code |
| `src/ui` | HUD, menu, tuning panel |
| `src/main.ts` | Wiring and the frame loop only |
| `electron` | The desktop application and its updater: `docs/DESKTOP.md` |

## A frame
1. `input.poll()` turns the device in use into one `InputCmd`.
2. The sim takes as many 1/240 s ticks as the time since the last frame holds.
3. The picture is drawn between the last two ticks, so it is smooth at 60, 144 or 180 Hz.
4. Sound, HUD and rumble read the same `CarState`.

## The car
A rigid body on four sprung wheels. Each tick: gears, steering, wheel heights from the track,
loads (springs, roll bars, dampers), slip, what the pedals ask, wheel speeds, tyre forces, air, motion.
- **Combined slip:** slip along and across are each divided by their peak and joined to one number.
  1 is the best the tyre gives; above it the tyre slides.
- **Wheel speeds are solved, not stepped.** The tyre force is made linear in wheel speed for one tick,
  so a wheel never overshoots, at any grip or speed.
- **Assists live in the sim** and their bits travel with the input, so a replay or a host sees them.
- **Steering help changes the meaning of `steer`:** a share of the front tyres' grip instead of an
  angle. Half stick is then half the grip at 80 and at 300 km/h, and the wheels turn into a slide.
- **One deliberate kindness:** a spinning or locked tyre keeps more hold across than a real one.
  Without it a power slide could not be caught with 0.2 s reactions.

## Ready for later, not built
`types.ts` has places for 20 cars, weather, wear, damage, slipstream (`airDown`, `airDrag`), energy,
compounds, snapshots, replays and ghosts. A replay is the config plus the inputs. A host sends
snapshots and a client restores them (`Sim.snapshot`, `Sim.restore`).

## Picture tiers
`render/tiers.ts`. Light is its own picture for Intel UHD laptops: 720 lines, no shadow map, no
reflections, no blur, one simple light model. The resolution falls by itself when the display's pace is missed.

## Tools
| Command | What it does |
|---|---|
| `npm run play` | Production build on http://127.0.0.1:5210 |
| `npm run figures` | Road test: sprint, stop, corner |
| `npm run bench` | Cost of a tick for 1 and 20 cars |
| `node dev/screen.mjs <folder> <tier>` | Pictures and frame times of the built game |
| `node dev/hands.mjs` | Laps through real key events and a pretend controller |
| `node dev/sound.mjs <file.wav>` | Part of a lap as sound |
| `node dev/map.ts <file.svg>` | Plan of the circuit |
