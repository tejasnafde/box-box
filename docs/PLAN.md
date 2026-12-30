# Box Box (working title): the plan

An open-wheel racing game with photoreal cars and a parody grid. Free, not for money.
Two goals, in this order: a friend who said "impossible" sits down and goes quiet, and then he keeps playing.
Status: stage 1 built, waiting for the owner to drive it. Written 30 December 2026.

## The first five minutes
1. The game opens on the Budhu International Circuit, floodlit, just after rain. Slow broadcast shots of the cars, our own title music.
2. The grid graphic lists twenty parody drivers. One of them is Sheru, with a lion helmet.
3. Five lights, twenty cars, spray everywhere, and the engineer in his ear.
4. He can drive it straight away with assists on, and spins it when he turns them off.
5. After the flag: a TV-style replay of his best overtake.

## What is in the finished game
- **Cars:** ten teams, two cars each. One shared chassis with different noses, wings, sidepods and liveries per team.
  Cockpit view with a working wheel display, halo, mirrors. Dirt, water, tyre wear and broken wings show on the car.
- **Circuits, none a copy of a real one:**
  1. Budhu International Circuit: a parody of the Indian Grand Prix track near Delhi (2011 to 2013), at night under
     floodlights, with rain and winter haze. A fan should know it in one lap: the climb to the tight turn 3, the very long
     back straight, the long banked right-hander. Our own drawing, not a survey copy, and no real logos. Jokes a fan will
     get: the stray dog on track, dust off the racing line, a race stopped by a tax dispute. The showpiece, finished first.
  2. A fast forest circuit with big elevation changes and weather that differs from one end to the other.
  3. A dry desert circuit at sunset with long straights, for slipstream fights.
- **Driving:** tyre grip with temperature and wear, load transfer, downforce, dirty air, slipstream, kerbs, brake
  lock-ups, energy boost, three dry tyres plus intermediate and wet, a track that gets wet and dries on a line.
- **Racing:** qualifying, 3 lap to 25 lap races, pit stops, safety car, penalties, damage, flags.
- **Bots:** they defend, attack, make mistakes and differ in style. Five levels, no rubber-banding by default.
- **Multiplayer:** lobby by code, peer to peer, bots fill the empty seats, carries on if the host leaves.
- **Radio and commentary:** a deadpan race engineer and two commentators, reacting to what really happens.
  Synthetic voices of our own, never an imitation of a real person's voice.
- **TV layer:** timing tower, sector times, replays, photo mode, podium.
- **Modes:** quick race, a ten-race season, time trial with ghosts to send to a friend.
- **Input:** keyboard and mouse first, since that is what most friends will use: keys with smoothed steering, and mouse
  steering as a choice. Controller with rumble and steering wheel get full support too (force feedback only if it proves possible).

## Decisions
| Question | Choice | Why |
|---|---|---|
| Engine | TypeScript and three.js in Electron, as in Voidstrike | Its netcode, input, shell, updater, signing and performance tools exist and work. Agents can test it without a person. Unreal would look better, but needs a bigger machine than any we have to build on |
| Photoreal look | Light baked ahead of time per circuit, real reflections on wet road, measured materials | Costs little per frame, so it runs on a laptop GPU |
| First circuit | Night and rain | Reflections and spray give the most realism for the frame time |
| Physics | Own car model, fixed 240 Hz steps, same result on every machine | Needed for multiplayer, ghosts and replays |
| Cars | Voltara #61 from Sketchfab (CC Attribution) as the starting point, if its origin checks out | Otherwise we model our own in Blender with scripts |
| Names | Parody teams, drivers and sponsors; own logos and liveries | No real logos, team designs, voices or faces |
| Repo | Public, everything free (owner, 30 December 2026) | GitHub builds are free for public repos |
| Release | Free on GitHub and itch.io first, GOG later if they accept it | itch.io is open to anyone; GOG picks its games. Say on the page that AI agents built it |
| Assets | CC0 or CC Attribution, each with source, author and licence in `THIRD-PARTY.md` and in the game's credits | Both allow a public, free game. No non-commercial, no-derivatives or "royalty free" marketplace files |

## Performance budget
A race with 20 cars in rain. The physics runs at 240 Hz and the picture is interpolated, so it is smooth at any rate.

| Machine | Target | Picture |
|---|---|---|
| GTX 1650 Ti, 1080p monitor at up to 180 Hz | 144 fps or more on the balanced tier at 1080p, 60 or more on the best tier | Full look |
| M1 Air | 60 fps at its own screen on the high tier, 120 or more on the balanced tier for a fast monitor | Full look, fewer mirrors and reflections |
| Old Windows laptop, i5-1035G1 with Intel UHD graphics, 8 GB | 60 fps at 720p, never under 45 | Own tier: baked light, simple wet road, light cars, short spray |

- The old laptop's tier is designed from the first week, not cut down at the end. Its graphics are many times weaker than
  the GTX, so it will not look the same.
- Resolution moves by itself to hold the frame rate. The game picks a tier on first start.
- Under 20 s from start to grid (40 s on the old laptop), no frame over 50 ms in a race, download under 500 MB.
- All are targets. None has been measured yet.

## Stages. Each one ends with the owner driving
| Stage | Ends with | Gate |
|---|---|---|
| 1. Feel | One car on a plain test track, live tuning sliders | The owner enjoys ten laps on a grey track |
| 2. Look | One finished corner of Budhu in rain, one finished car, at full frame rate | A screenshot that passes for a real photo at a glance |
| 3. Race | The whole Budhu circuit, 20 cars, bots, start lights, timing tower, engine sound | A close five-lap race |
| 4. Show | Radio, commentary, replays, pit stops, tyres, damage, changing weather | The first five minutes above, start to end |
| 5. Friends | Multiplayer, contact between cars over the internet, ghosts | The owner and one friend finish a race from two homes |
| 6. Full | Two more circuits, season, photo mode, signed installers | The friend plays it |

Stages 1 and 2 run side by side, since they share nothing. If stage 1 is not fun, nothing after it starts.

## Who builds
- One lead chat owns the shared types, merges and the frame loop. Up to three job chats beside it when the Mac has room (8 GB).
- Jobs: driving model; render and materials; circuits; bots and race rules; sound, radio and commentary; interface and TV; network.
- GitHub does the heavy work: tests, packaging, thousands of bot laps, Blender model builds and light baking. Its free
  runners have no graphics card, so frame rate and final looks are checked on real machines, one at a time. Nothing on
  dock without asking.
- Automatic checks: bots drive thousands of laps without a screen to catch bad physics, stuck cars and unfair pace.
  Screenshots and frame times are compared at every merge.
- An outside reviewer on a different model plays the doubting friend at every gate and lists what looks fake.

## Risks
1. **Handling.** Numbers can be right and still feel dead. Only the owner's hands can judge, so it goes first.
2. **Contact over the internet.** Wheel to wheel with delay is hard. Fallback: soft contact between players.
3. **Trackside realism.** Crowds and buildings give a game away faster than cars. Night, rain and distance hide it.
4. **Parody of real people.** The release is public, so names must be clearly jokes, with no real faces, voices, logos or
   team liveries, and a line saying the game is unofficial. The owner checks the final list before the first public build.
5. **Private names.** Only the nickname Sheru is public. No real name of any friend goes in the repo.

## Settled with the owner, 30 December 2026
- One driver on the grid is **Sheru**, with a lion helmet. Only the nickname is ever used; no real name in the repo.
- The engineer's running joke: somebody said this game was impossible.
- The owner tunes the feel with a controller on his Windows PC. The first show is likely on a Mac with keyboard and mouse.
  Both get their own tuned defaults in stage 1. Steering wheels are fully supported too.
