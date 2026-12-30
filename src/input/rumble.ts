// What the hands should feel, from the state of the car. Pure.
import { SURFACE, type CarState } from '../shared/types.ts';
import { clamp } from './mapping.ts';

export interface Rumble {
  weak: number; // the light, buzzing motor, 0..1
  strong: number; // the heavy one
  left: number; // the motors in the triggers, where the pad has them
  right: number;
}

export function rumbleFor(c: CarState, out: Rumble): Rumble {
  const speed = Math.hypot(c.vel[0], c.vel[2]);
  const moving = clamp(speed / 12, 0, 1);
  let kerb = 0, rough = 0;
  for (const w of c.wheels) {
    if (w.load <= 0) continue;
    if (w.surface === SURFACE.kerb) kerb += 0.45;
    else if (w.surface !== SURFACE.tarmac) rough += 0.25;
  }
  // A locked wheel: braking slip far past its peak.
  const lock = clamp((-Math.min(c.wheels[0].slipRatio, c.wheels[1].slipRatio) - 0.13) * 3, 0, 1) * moving;
  const spin = clamp((Math.max(c.wheels[2].slipRatio, c.wheels[3].slipRatio) - 0.13) * 2.5, 0, 1);
  // Starts just before the limit, so the hands know first. Light tyres slide without telling much, so each axle counts by its load.
  const past = (a: number, b: number): number => {
    const A = c.wheels[a], B = c.wheels[b];
    return clamp(((A.slide * A.load + B.slide * B.load) / (A.load + B.load + 1) - 0.95) * 1.1, 0, 1) * moving;
  };
  const front = past(0, 1), rear = past(2, 3);
  out.weak = clamp(kerb * moving + lock * 0.7 + front * 0.9 + spin * 0.4, 0, 1);
  out.strong = clamp(kerb * 0.7 * moving + rough * moving + rear * 0.9 + lock * 0.35, 0, 1);
  out.left = clamp(lock + kerb * 0.2 * moving, 0, 1) * (c.brake > 0.05 ? 1 : 0);
  out.right = spin;
  return out;
}
