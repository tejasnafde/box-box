// CPU cost of one 240 Hz tick. node dev/bench.ts
import { createSim, drive } from '../src/sim/index.ts';
import { neutralCmd } from '../src/shared/types.ts';
import { racingLine } from '../src/track/index.ts';

for (const count of [1, 20]) {
  const sim = createSim({ trackId: 'grey', seed: 1, startAt: 200, cars: Array.from({ length: count }, (_, id) => ({ id, name: '', team: '', number: id + 1, control: 'bot' as const })) });
  const line = racingLine(sim.track, sim.params(0), 0.88);
  const cmds = sim.cars.map(neutralCmd);
  const think = (): void => sim.cars.forEach((c, i) => drive(c, line, sim.track, sim.params(i), cmds[i]));
  for (let i = 0; i < 4800; i++) { think(); sim.step(cmds); }
  const runs: number[] = [];
  for (let r = 0; r < 40; r++) {
    let total = 0;
    for (let i = 0; i < 240; i++) {
      think();
      const t = performance.now();
      sim.step(cmds);
      total += performance.now() - t;
    }
    runs.push(total / 240);
  }
  sim.drainEvents();
  runs.sort((a, b) => a - b);
  const us = runs[20] * 1000;
  console.log(`${count} car${count > 1 ? 's' : ''}: ${us.toFixed(1)} us a tick (best ${(runs[0] * 1000).toFixed(1)}, worst ${(runs[39] * 1000).toFixed(1)}), ${((us * 240) / 10000).toFixed(2)}% of one core, hash ${sim.hash()}`);
}
