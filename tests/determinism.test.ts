import { expect, test } from 'vitest';
import { atan2, cos, exp, sin } from '../src/shared/dmath.ts';
import { neutralCmd, type InputCmd, type Sim } from '../src/shared/types.ts';
import { createSim } from '../src/sim/index.ts';

const make = (): Sim => createSim({ trackId: 'grey', seed: 7, cars: [0, 1, 2].map((id) => ({ id, name: '', team: '', number: id + 1, control: 'bot' as const })) });
/** Inputs that depend on the tick alone. */
const at = (i: number, car: number): InputCmd => ({ ...neutralCmd(), steer: (((i >> 6) * (7 + car)) % 21) / 10 - 1, throttle: (i >> 5) % 4 ? 1 : 0.2, brake: (i >> 7) % 5 === 4 ? 0.8 : 0, buttons: (i >> 8) % 3 === 1 ? 1 : 0, assists: (i >> 9) % 32 });
const run = (sim: Sim, from: number, to: number): string => {
  for (let i = from; i < to; i++) sim.step([at(i, 0), at(i, 1), at(i, 2)]);
  return sim.hash();
};

test('same inputs, same result, on every machine', () => {
  const hash = run(make(), 0, 7200);
  expect(run(make(), 0, 7200)).toBe(hash);
  // Recorded on an Apple M1. GitHub checks it on Linux and Windows, Intel and ARM.
  // It changes when the driving model changes: then record the new one.
  expect(hash).toBe('c2b05816');
});

test('a restored snapshot carries on exactly', () => {
  const a = make();
  run(a, 0, 2000);
  const snap = a.snapshot();
  const hash = run(a, 2000, 4000);
  const b = make();
  b.restore(snap);
  expect(run(b, 2000, 4000)).toBe(hash);
});

test('our sin, cos, atan2 and exp are right', () => {
  for (let i = -400; i <= 400; i++) {
    const x = i * 0.137;
    expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-14);
    expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-14);
    expect(Math.abs(atan2(x, 3.3 - x) - Math.atan2(x, 3.3 - x))).toBeLessThan(1e-14);
    expect(Math.abs(exp(x / 5) / Math.exp(x / 5) - 1)).toBeLessThan(1e-13);
  }
});
