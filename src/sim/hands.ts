// Pretend people: the driver's wishes put through a real device, with slow reactions. They answer
// "can a person with a keyboard get round?" before a person has to. Test code, not for races.
import { ASSIST, neutralCmd, type CarParams, type CarState, type InputCmd, type RacingLine, type Track } from '../shared/types.ts';
import { FEEL, stepKeys, stepPedal, stepStick, stick, usefulLock, type Motion } from '../input/mapping.ts';
import { frontHeading } from './car.ts';
import { drive } from './driver.ts';
import { WHEELBASE } from './params.ts';

export function motionOf(c: CarState, p: Readonly<CarParams>, out: Motion): Motion {
  const [x, y, z, w] = c.rot;
  const along = c.vel[0] * (1 - 2 * (y * y + z * z)) + c.vel[1] * 2 * (x * y + z * w) + c.vel[2] * 2 * (x * z - y * w);
  const side = c.vel[0] * 2 * (x * z + y * w) + c.vel[1] * 2 * (y * z - x * w) + c.vel[2] * (1 - 2 * (x * x + y * y));
  out.speed = Math.hypot(c.vel[0], c.vel[2]);
  out.drift = out.speed > 4 && along > 0 ? frontHeading(along, side, -c.spin[1], WHEELBASE * (1 - p.weightFront)) : 0;
  out.lockDeg = p.steerLock;
  return out;
}

/** delay: ticks between seeing and doing. Fingers change their mind every `beat` ticks. */
export function hands(kind: 'keys' | 'pad', delay = 36, beat = 16): (c: CarState, line: RacingLine, track: Track, p: Readonly<CarParams>, assists: number) => InputCmd {
  const cmd = neutralCmd();
  const seen: InputCmd[] = [];
  const guess: Partial<CarState> = {};
  const m: Motion = { speed: 0, drift: 0, lockDeg: 1 };
  let at = 0, steer = 0, gas = 0, brake = 0, dir = 0, go = false, stop = false, noise = 0;
  return (c, line, track, p, assists) => {
    const wish = neutralCmd();
    // People aim for where the car will be by the time their hands move, not for where it is.
    const h = (delay / 240) * 0.9;
    const half = (c.spin[1] * h) / 2;
    const q = c.rot;
    guess.pos = [c.pos[0] + c.vel[0] * h, c.pos[1], c.pos[2] + c.vel[2] * h];
    guess.rot = [q[0] + half * q[2], q[1] + half * q[3], q[2] - half * q[0], q[3] - half * q[1]];
    guess.vel = c.vel;
    guess.wheels = c.wheels;
    guess.s = (c.s + Math.hypot(c.vel[0], c.vel[2]) * h) % track.length;
    drive(guess as CarState, line, track, p, wish, assists);
    seen.push(wish);
    const old = seen.length > delay ? seen.shift()! : seen[0];
    motionOf(c, p, m);
    const dt = 1 / 240;
    const lock = assists & ASSIST.steering ? 1 : usefulLock(m, 1, Math.sign(old.steer));
    const want = clampOne(old.steer / lock);
    if (kind === 'keys') {
      if (at++ % beat === 0) {
        const off = want - steer;
        dir = Math.abs(want) < 0.08 && Math.abs(steer) < 0.15 ? 0 : off > 0.12 ? 1 : off < -0.12 ? -1 : want * steer > 0 && Math.abs(want) > 0.55 ? Math.sign(want) : 0;
        // Nobody presses the other key to let go of this one unless it is urgent.
        if (dir * steer < 0 && Math.abs(want) < 0.25) dir = 0;
        go = old.throttle > 0.3;
        stop = old.brake > 0.12;
      }
      steer = stepKeys(steer, dir, dt, m.speed, FEEL.keys);
      gas = stepPedal(gas, go, dt, FEEL.keys.gas);
      brake = stepPedal(brake, stop, dt, FEEL.keys.brake);
    } else {
      // An unsteady thumb: 4% wander.
      if (at++ % 30 === 0) noise = Math.sin(at * 12.9898) * 0.04;
      const f = FEEL.pad;
      const thumb = Math.sign(want) * Math.min(1, Math.abs(want) * 0.7 + 0.3 * Math.sqrt(Math.abs(want)));
      steer = stepStick(steer, stick(thumb + noise, f.inner, f.outer, f.centre), dt, m.speed, f);
      gas = old.throttle;
      brake = old.brake;
    }
    cmd.steer = steer * (assists & ASSIST.steering ? 1 : usefulLock(m, 1, Math.sign(steer)));
    cmd.throttle = gas;
    cmd.brake = brake;
    cmd.assists = assists;
    return cmd;
  };
}
const clampOne = (v: number): number => (v < -1 ? -1 : v > 1 ? 1 : v);
