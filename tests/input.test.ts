import { expect, test } from 'vitest';
import { cleanFeel, FEEL, stepKeys, stick, trigger, usefulLock } from '../src/input/mapping.ts';
import { choosePad, readPad, type PadLike } from '../src/input/pads.ts';
import { rumbleFor } from '../src/input/rumble.ts';
import { neutralCmd } from '../src/shared/types.ts';
import { flatSim } from '../src/sim/measure.ts';
import { parsePreset } from '../src/settings.ts';
import { DEFAULTS } from '../src/sim/params.ts';

test('a held key reaches full lock in its time, and a tap is small', () => {
  const run = (seconds: number, speed: number): number => {
    let s = 0;
    for (let t = 0; t < seconds; t += 1 / 180) s = stepKeys(s, 1, 1 / 180, speed, FEEL.keys);
    return s;
  };
  expect(run(0.06, 60)).toBeLessThan(0.16);
  expect(run(0.7, 60)).toBe(1);
  expect(run(0.25, 80)).toBeLessThan(run(0.25, 10));
  // Same at any frame rate.
  let slow = 0;
  for (let i = 0; i < 12; i++) slow = stepKeys(slow, 1, 1 / 60, 60, FEEL.keys);
  expect(Math.abs(slow - run(0.2, 60))).toBeLessThan(0.05);
});

test('the opposite key first lets go, then steers', () => {
  let s = 1;
  for (let i = 0; i < 60; i++) s = stepKeys(s, -1, 1 / 180, 40, FEEL.keys);
  expect(s).toBeLessThan(0);
});

test('stick: dead in the middle, fine near it, full at the end', () => {
  const { inner, outer, centre } = FEEL.pad;
  expect(stick(0.07, inner, outer, centre)).toBe(0);
  expect(stick(NaN, inner, outer, centre)).toBe(0);
  expect(stick(-0.5, inner, outer, centre)).toBeGreaterThan(-0.4);
  expect(stick(0.96, inner, outer, centre)).toBe(1);
  expect(trigger(0.02, 0.04, 0.3)).toBe(0);
  expect(trigger(1, 0.04, 0.3)).toBe(1);
});

test('without help, full stick means less lock at speed and more on the side that catches a slide', () => {
  const m = { speed: 80, drift: 0, lockDeg: 25 };
  expect(usefulLock(m, 1, 1)).toBeLessThan(0.5);
  expect(usefulLock({ ...m, speed: 8 }, 1, 1)).toBe(1);
  const slide = { ...m, drift: 0.3 };
  expect(usefulLock(slide, 1, 1)).toBeGreaterThan(usefulLock(slide, 1, -1));
});

test('a standard controller is read, and wins over an unknown device', () => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
  buttons[7] = { pressed: true, value: 0.6 };
  const pad: PadLike = { id: 'Xbox 360 Controller (XInput STANDARD GAMEPAD)', index: 1, connected: true, mapping: 'standard', axes: [0.5, 0, 0, 0], buttons };
  const s = readPad(pad);
  expect(s.lx).toBe(0.5);
  expect(s.rt).toBe(0.6); // a trigger is not a switch
  buttons[7] = { pressed: true, value: 0 };
  expect(readPad(pad).rt).toBe(1); // unless the pad gives no value
  expect(choosePad(null, [{ index: 0, active: true, standard: false }, { index: 1, active: false, standard: true }])).toBe(1);
});

test('rumble: still when all is well, on for a locked wheel', () => {
  const out = { weak: 0, strong: 0, left: 0, right: 0 };
  const sim = flatSim();
  sim.place(0, 0, 60);
  for (let i = 0; i < 60; i++) sim.step([{ ...neutralCmd(), throttle: 0.3 }]);
  expect(rumbleFor(sim.cars[0], out)).toEqual({ weak: 0, strong: 0, left: 0, right: 0 });
  for (let i = 0; i < 60; i++) sim.step([{ ...neutralCmd(), brake: 1, assists: 16 }]);
  expect(rumbleFor(sim.cars[0], out).left).toBeGreaterThan(0.5);
});

test('presets: bad ones are refused, wild numbers are held in range, both sets of controls travel', () => {
  expect(() => parsePreset('hello')).toThrow();
  expect(() => parsePreset('{"app":"other"}')).toThrow();
  const feel = cleanFeel({ pad: { inner: 0.2 }, keys: { turn: 0.5 } });
  const p = parsePreset(JSON.stringify({ app: 'box-box', v: 1, name: 'Mine', car: { power: 9e9, gripFront: 'x', evil: 1 }, feel, view: { fov: 70 } }));
  expect(p.car).toEqual({ power: 1200 });
  expect(p.feel.pad.inner).toBe(0.2);
  expect(p.feel.keys.turn).toBe(0.5);
  expect(p.view.fov).toBe(70);
  expect(DEFAULTS.power).toBeLessThanOrEqual(1200);
});
