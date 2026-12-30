# Box Box: rules for agents

A free open-wheel racing game with a parody grid, for Windows and macOS. Read
`docs/PLAN.md` for what it becomes and `docs/ARCHITECTURE.md` before you write code.

## Hard rules
- **No real names.** No real team, driver, sponsor, circuit logo, livery, face or voice.
  One driver is called Sheru and wears a lion helmet: only that nickname, never a real name
  of anybody's friend, in code, docs, commits or history.
- **Assets are CC0 or CC Attribution**, or made here. Each one is listed in `THIRD-PARTY.md`
  with source, author and licence before it is committed. A download link is not a licence.
- **`src/sim`, `src/track` and `src/shared` are deterministic:** no `Math.random`, `Date`, DOM,
  timers, `Math.sin` and friends, `Math.pow` or `**`. Use `src/shared/dmath.ts`. `tests/determinism.test.ts`
  holds one hash that must come out the same on every machine.
  Exceptions: `sim/hands.ts` and `sim/measure.ts`, which only tests and tools use for driving.
- **Each input device has its own numbers** (`input/mapping.ts`). Never change one to help another.
- No em dashes (U+2014) and no emoji anywhere. UI copy is short and plain.
- No work or employer data. Commit only as the repo's configured identity. Never use
  `--no-verify`. Merge, never rebase.

## This machine
8 GB of RAM and other work running. At most two test workers, no watch mode, one browser at a
time and closed afterwards. Heavy runs belong on GitHub Actions. Its runners have no graphics
card, so measure frame rate on a real machine.

## Gate before you report
`npm run typecheck && npm test && npx vite build`, then for anything that a player sees or feels:
`node dev/screen.mjs` (pictures and frame times) and `node dev/hands.mjs` (laps through real key
events and a pretend controller). Look at the pictures. Say what you did not check.
Whether it is fun is for a person to say, never for an agent.
