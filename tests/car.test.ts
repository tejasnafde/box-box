import { expect, test } from 'vitest';
import { ASSISTS_ALL, neutralCmd, type CarParams, type InputCmd } from '../src/shared/types.ts';
import { createSim, drive, PARAM_SPECS } from '../src/sim/index.ts';
import { hands } from '../src/sim/hands.ts';
import { flatSim, measure } from '../src/sim/measure.ts';
import { getTrack, racingLine } from '../src/track/index.ts';

const track = getTrack('grey');
const solo = (params: Partial<CarParams> = {}) => createSim({ trackId: 'grey', seed: 1, cars: [{ id: 0, name: 'Test', team: '', number: 1, control: 'bot', params }] });

test('road test figures match a modern open-wheel car', () => {
  const m = measure();
  // Sources for each range: docs/FIGURES.md.
  const near = (key: string, low: number, high: number) => {
    expect(m[key], key).toBeGreaterThan(low);
    expect(m[key], key).toBeLessThan(high);
  };
  near('to100', 2.0, 2.8);
  near('to200', 3.9, 5.5);
  near('to300', 8.0, 10.6);
  near('top', 325, 365);
  near('stop100', 15, 21);
  near('stop200', 50, 66);
  near('stop320to84', 75, 140);
  near('brakePeakG', 5, 7);
  near('corner80', 1.7, 2.6);
  near('corner250', 4, 6);
});

test('the driver laps the circuit cleanly, lap after lap', () => {
  const sim = solo();
  const line = racingLine(track, sim.params(0), 0.9);
  const cmd = neutralCmd();
  const laps: number[] = [];
  for (let i = 0; i < 240 * 330 && laps.length < 4; i++) {
    drive(sim.cars[0], line, track, sim.params(0), cmd);
    sim.step([cmd]);
    for (const e of sim.drainEvents()) {
      expect(['wall', 'reset'], `at ${sim.cars[0].s.toFixed(0)} m`).not.toContain(e.type);
      if (e.type === 'lap') {
        expect(e.valid).toBe(true);
        laps.push(e.time);
      }
    }
  }
  expect(laps).toHaveLength(4);
  expect(laps[3]).toBeGreaterThan(55);
  expect(laps[3]).toBeLessThan(75);
  expect(Math.abs(laps[3] - laps[2])).toBeLessThan(0.1);
});

test('it also gets round with every assist off', () => {
  const sim = solo();
  const line = racingLine(track, sim.params(0), 0.75);
  const cmd = neutralCmd();
  let laps = 0;
  for (let i = 0; i < 240 * 100 && !laps; i++) {
    drive(sim.cars[0], line, track, sim.params(0), cmd, 16); // automatic gears only
    sim.step([cmd]);
    for (const e of sim.drainEvents()) {
      expect(['wall', 'reset']).not.toContain(e.type);
      if (e.type === 'lap' && e.valid) laps++;
    }
  }
  expect(laps).toBe(1);
});

test.each(['pad', 'keys'] as const)('slow human hands on the %s get round without touching a wall', (kind) => {
  const sim = solo();
  const line = racingLine(track, sim.params(0), 0.75);
  const person = hands(kind);
  let laps = 0;
  for (let i = 0; i < 240 * 180 && laps < 2; i++) {
    sim.step([person(sim.cars[0], line, track, sim.params(0), ASSISTS_ALL)]);
    for (const e of sim.drainEvents()) {
      expect(['wall', 'reset'], `at ${sim.cars[0].s.toFixed(0)} m`).not.toContain(e.type);
      if (e.type === 'lap') laps++;
    }
  }
  expect(laps).toBe(2);
});

/** Small repeatable random numbers for the tests. */
function dice(seed: number): () => number {
  let s = seed;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

test('wild inputs never break the car', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const r = dice(seed);
    // Odd seeds also have every slider at a random place.
    const params: Partial<CarParams> = {};
    if (seed % 2) for (const [key, , , min, max] of PARAM_SPECS) params[key] = min + r() * (max - min);
    const sim = solo(params);
    const cmd: InputCmd = neutralCmd();
    for (let i = 0; i < 240 * 60; i++) {
      if (i % 40 === 0) Object.assign(cmd, { steer: r() * 2 - 1, throttle: r() > 0.3 ? 1 : 0, brake: r() > 0.8 ? 1 : 0, buttons: Math.floor(r() * 8), assists: Math.floor(r() * 32) });
      sim.step([cmd]);
      const c = sim.cars[0];
      const speed = Math.hypot(...c.vel);
      if (!(speed < 140) || !(Math.abs(c.d) < 25) || !(Math.abs(c.pos[1]) < 40)) throw new Error(`seed ${seed} tick ${i}: speed ${speed}, d ${c.d}, height ${c.pos[1]}`);
    }
    sim.drainEvents();
  }
});

test('a parked car stays parked, and wheels lock without ABS but not with it', () => {
  const sim = solo();
  for (let i = 0; i < 480; i++) sim.step([{ ...neutralCmd(), brake: 0.2 }]);
  const from = [...sim.cars[0].pos];
  for (let i = 0; i < 1200; i++) sim.step([{ ...neutralCmd(), brake: 0.2 }]);
  expect(Math.hypot(sim.cars[0].pos[0] - from[0], sim.cars[0].pos[2] - from[2])).toBeLessThan(0.25);

  const slip = (assists: number): number => {
    const s = flatSim();
    s.place(0, 0, 40);
    let worst = 0;
    for (let i = 0; i < 160; i++) {
      s.step([{ ...neutralCmd(), brake: 1, assists }]);
      worst = Math.min(worst, s.cars[0].wheels[0].slipRatio);
    }
    return worst;
  };
  expect(slip(ASSISTS_ALL)).toBeGreaterThan(-0.2);
  expect(slip(16)).toBeLessThan(-0.9);
});
