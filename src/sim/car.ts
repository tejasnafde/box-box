// One car, one tick. A rigid body on four sprung wheels.
// Deterministic: only + - * /, Math.sqrt, Math.abs, Math.min, Math.max, Math.floor and shared/dmath.
// Nothing is allocated per tick.

import { atan2, cos, sin } from '../shared/dmath.ts';
import { ASSIST, BUTTON, DT, SURFACE, type CarParams, type CarState, type InputCmd, type SimEvent, type SurfaceHit, type Track, type WeatherState } from '../shared/types.ts';
import { KERB_WIDTH, newHit } from '../track/build.ts';
import { ENGINE_INERTIA, HALF_LENGTH, HALF_WIDTH, IDLE, LIMITER, PEAK_RPM, RADIUS, RATIO, REDLINE, TRACK_FRONT, TRACK_REAR, WHEELBASE, WHEEL_INERTIA } from './params.ts';

export const GRAVITY = 9.81;
export const AIR = 1.2; // kg/m3
const RPM = Math.PI / 30;
const DEG = Math.PI / 180;
/** Below this speed slip is measured against it, or a parked car would divide by zero. */
const SLOW = 5;
const BUMP_STOP = 0.05;
const DROOP = -0.07;
const SHIFT_UP = 0.035;
const SHIFT_DOWN = 0.055;
export const TYRE_BEST = 95;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Share of the peak grip at a combined slip s, where 1 is the peak. */
export function tyreCurve(s: number, bite: number, slideGrip: number): number {
  if (s < 1) return s * (bite + s * (3 - 2 * bite + s * (bite - 2)));
  const u = (s - 1) * 0.6;
  return slideGrip + (1 - slideGrip) / (1 + u * u);
}

/** Torque at the crank with the throttle open, Nm. */
export function engineTorque(rpm: number, power: number): number {
  if (rpm >= LIMITER) return 0;
  const top = (power * 1000) / (Math.max(rpm, PEAK_RPM) * RPM);
  const u = clamp((rpm - 3000) / 6000, 0, 1);
  return top * (0.45 + 0.55 * u);
}

/** Angle between the car's nose and the way its front axle travels, positive to the right. */
export function frontHeading(vx: number, vz: number, yawRight: number, lf: number): number {
  return atan2(vz + yawRight * lf, Math.max(vx, 3));
}

// Scratch, reused every tick.
const hits: SurfaceHit[] = [newHit(), newHit(), newHit(), newHit()];
const centre = newHit();
const N = (): number[] => [0, 0, 0, 0];
const rx = N(), ry = N(), rz = N(), wx = N(), wy = N(), wz = N(), tx = N(), ty = N(), tz = N();
const vLong = N(), vRef = N(), sLat = N(), top = N(), stiff = N(), comp = N(), brakeAt = N();

export function stepCar(c: CarState, cmd: InputCmd, p: Readonly<CarParams>, track: Track, weather: WeatherState, emit: (e: SimEvent) => void): void {
  const pos = c.pos, vel = c.vel, spin = c.spin, q = c.rot;
  // The car's axes in the world: f forward, u up, r right.
  const qx = q[0], qy = q[1], qz = q[2], qw = q[3];
  const fx = 1 - 2 * (qy * qy + qz * qz), fy = 2 * (qx * qy + qz * qw), fz = 2 * (qx * qz - qy * qw);
  const ux = 2 * (qx * qy - qz * qw), uy = 1 - 2 * (qx * qx + qz * qz), uz = 2 * (qy * qz + qx * qw);
  const sx = 2 * (qx * qz + qy * qw), sy = 2 * (qy * qz - qx * qw), sz = 1 - 2 * (qx * qx + qy * qy);

  const lf = WHEELBASE * (1 - p.weightFront);
  const lr = WHEELBASE * p.weightFront;
  const speedF = vel[0] * fx + vel[1] * fy + vel[2] * fz;
  const speedR = vel[0] * sx + vel[1] * sy + vel[2] * sz;
  const yawRight = -(spin[0] * ux + spin[1] * uy + spin[2] * uz);
  const abs = (cmd.assists & ASSIST.abs) !== 0;
  const auto = (cmd.assists & ASSIST.autoGears) !== 0;

  // Pedals. In reverse with automatic gears the two pedals swap.
  let gas = clamp(cmd.throttle, 0, 1);
  let brake = clamp(cmd.brake, 0, 1);
  if (auto) {
    if (c.gear > 0 && brake > 0.3 && gas < 0.1 && speedF < 0.6) c.holdTimer += DT;
    else if (c.gear > 0) c.holdTimer = 0;
    if (c.gear > 0 && c.holdTimer > 0.35) c.gear = -1;
    if (c.gear < 0) {
      if (gas > 0.1 && speedF > -1.5) {
        c.gear = 1;
        c.holdTimer = 0;
      } else {
        const t = gas;
        gas = brake;
        brake = t;
      }
    }
  }

  stepGears(c, cmd, auto, gas, speedF, emit);

  // Steering
  const lock = p.steerLock * DEG;
  const ask = clamp(cmd.steer, -1, 1);
  let want = ask * lock;
  if (cmd.assists & ASSIST.steering && speedF > 3) {
    // With help the driver asks for a share of the front tyres' grip, not for an angle: half
    // stick is half the grip at any speed. The wheels are set at the matching angle to the way
    // the front axle travels, so in a slide they turn into it by themselves.
    const way = frontHeading(speedF, speedR, yawRight, lf);
    // It asks for less while the rear tyres are past their best, so that the back can follow.
    const rear = Math.abs(c.wheels[2].slipAngle + c.wheels[3].slipAngle) / (2 * p.peakAngleRear * DEG);
    const share = (1 - Math.sqrt(1 - Math.abs(ask))) * clamp(1 - (rear - 0.85) * 2, 0.1, 1);
    const helped = way + (ask < 0 ? -share : share) * p.peakAngleFront * DEG;
    want += (clamp(helped, -lock, lock) - want) * Math.min(1, (speedF - 3) / 7);
  }
  const turn = p.steerRate * DEG * DT;
  c.steer += clamp(want - c.steer, -turn, turn);
  const cs = cos(c.steer), sn = sin(c.steer);

  // Where each wheel stands
  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i];
    const lx = i < 2 ? lf : -lr;
    const lz = (i & 1 ? 1 : -1) * (i < 2 ? TRACK_FRONT : TRACK_REAR);
    const ly = -p.cgHeight;
    const ox = fx * lx + ux * ly + sx * lz, oy = fy * lx + uy * ly + sy * lz, oz = fz * lx + uz * ly + sz * lz;
    const hit = hits[i];
    track.probe(pos[0] + ox, pos[2] + oz, c.s + lx, hit);
    comp[i] = (hit.y - pos[1] - oy) * hit.ny;
    rx[i] = ox;
    ry[i] = hit.y - pos[1];
    rz[i] = oz;
    w.surface = hit.surface;
  }

  // Loads, wheel directions and slip across
  let Fx = 0, Fy = -p.mass * GRAVITY, Fz = 0, Mx = 0, My = 0, Mz = 0;
  const staticF = (p.mass * GRAVITY * p.weightFront) / 2;
  const staticR = (p.mass * GRAVITY * (1 - p.weightFront)) / 2;
  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i];
    const hit = hits[i];
    const front = i < 2;
    const vx = vel[0] + spin[1] * rz[i] - spin[2] * ry[i];
    const vy = vel[1] + spin[2] * rx[i] - spin[0] * rz[i];
    const vz = vel[2] + spin[0] * ry[i] - spin[1] * rx[i];
    const rate = -(vx * hit.nx + vy * hit.ny + vz * hit.nz);
    const z = comp[i];
    let load = 0;
    if (z > DROOP && uy > 0.2) {
      const k = front ? p.springFront : p.springRear;
      load = (front ? staticF : staticR) + k * z + (front ? p.rollBarFront : p.rollBarRear) * (z - Math.max(comp[i ^ 1], DROOP)) + clamp(p.damping * rate, -5000, 6000);
      if (z > BUMP_STOP) load += 3 * k * (z - BUMP_STOP);
      load = clamp(load, 0, 26000);
    }
    w.load = load;
    w.travel = Math.max(z, DROOP);
    w.travelRate = rate;

    // Wheel forward, laid flat on the surface, and its right-hand side.
    let ax = front ? cs * fx + sn * sx : fx, ay = front ? cs * fy + sn * sy : fy, az = front ? cs * fz + sn * sz : fz;
    const d = ax * hit.nx + ay * hit.ny + az * hit.nz;
    ax -= d * hit.nx;
    ay -= d * hit.ny;
    az -= d * hit.nz;
    const inv = 1 / Math.sqrt(ax * ax + ay * ay + az * az + 1e-12);
    wx[i] = ax *= inv;
    wy[i] = ay *= inv;
    wz[i] = az *= inv;
    tx[i] = ay * hit.nz - az * hit.ny;
    ty[i] = az * hit.nx - ax * hit.nz;
    tz[i] = ax * hit.ny - ay * hit.nx;
    vLong[i] = vx * ax + vy * ay + vz * az;
    const side = vx * tx[i] + vy * ty[i] + vz * tz[i];
    vRef[i] = Math.max(Math.abs(vLong[i]), SLOW);
    w.slipAngle = -side / vRef[i];
    // The angle is small, so its tangent is close enough to the angle itself.
    sLat[i] = w.slipAngle / ((front ? p.peakAngleFront : p.peakAngleRear) * DEG);

    const off = (w.surfaceTemp - TYRE_BEST) / 40;
    const warm = Math.max(0.75, 1 - p.tempEffect * off * off);
    const byLoad = Math.max(0.55, 1 - (p.loadSensitivity * (load - 2000)) / 2000);
    top[i] = (front ? p.gripFront : p.gripRear) * hit.grip * warm * byLoad * load;
    const sl = (w.spin * RADIUS - vLong[i]) / vRef[i] / p.peakSlip;
    const s = Math.sqrt(sl * sl + sLat[i] * sLat[i]);
    // Force per unit of slip speed. Held for this tick, it makes the wheel's equation linear,
    // so the wheel can be solved for its new speed and never overshoots.
    const secant = s > 1e-4 ? tyreCurve(s, p.bite, p.slideGrip) / s : p.bite;
    stiff[i] = (top[i] * secant) / (p.peakSlip * vRef[i]);
    w.slide = s;
  }

  // What the pedals ask of each wheel, after the assists
  const inGear = c.shiftTimer <= 0;
  const ratio = c.gear < 0 ? -RATIO[0] : RATIO[c.gear];
  const mean = (c.wheels[2].spin + c.wheels[3].spin) / 2;
  const geared = (mean * ratio) / RPM;
  const slipping = geared < 6500 && (c.gear === 1 || c.gear < 0); // the clutch, at a launch
  const rpm = slipping ? Math.max(geared, IDLE + 4500 * gas) : geared;
  const pedal = gas * (1 - p.throttleCurve + p.throttleCurve * gas);
  let push = inGear ? engineTorque(rpm, p.power) * pedal * Math.abs(ratio) : 0;
  const hold = inGear && !slipping ? p.engineBrake * (1 - pedal) * Math.abs(ratio) * clamp(geared / REDLINE, 0, 1.1) : 0;

  const level = cmd.assists & ASSIST.tractionFull ? 0.96 : cmd.assists & ASSIST.tractionLow ? 1.12 : 0;
  if (level > 0) {
    const dir = c.gear < 0 ? -1 : 1;
    const l = room(2) * level, r = room(3) * level;
    let cap = Math.min(l + r, 2 * Math.min(l, r) * (1 + p.diffPower)) * RADIUS;
    const over = (Math.max(slipAlong(c, 2, p), slipAlong(c, 3, p)) * dir - level) * 1.5;
    if (over > 0) cap *= Math.max(0, 1 - over);
    if (push > cap) push = cap;
  }
  const bias = p.brakeBias;
  const squeeze = brake * p.brakeTorque;
  for (let i = 0; i < 4; i++) {
    let t = (squeeze * (i < 2 ? bias : 1 - bias)) / 2;
    if (abs && Math.abs(vLong[i]) > 2) {
      let cap = room(i) * RADIUS * 0.97;
      const over = -slipAlong(c, i, p) * (vLong[i] < 0 ? -1 : 1) - 0.95;
      if (over > 0) cap *= Math.max(0, 1 - over * 1.5);
      if (i > 1) cap = Math.max(0, cap - hold / 2);
      if (t > cap) t = cap;
    }
    brakeAt[i] = t;
  }
  c.throttle = pedal > 0 && inGear ? push / Math.max(1, engineTorque(rpm, p.power) * Math.abs(ratio)) : 0;
  c.brake = p.brakeTorque > 0 ? (brakeAt[0] + brakeAt[1] + brakeAt[2] + brakeAt[3]) / p.brakeTorque : 0;

  // Wheel speeds. Front wheels are free, the rear pair is joined by the engine and the differential.
  const R = RADIUS;
  const jl = DT * R * R * stiff[2], jr = DT * R * R * stiff[3];
  const eng = inGear && !slipping ? (ENGINE_INERTIA * ratio * ratio) / 4 : 0;
  for (let i = 0; i < 2; i++) {
    const w = c.wheels[i];
    const I = WHEEL_INERTIA + DT * R * R * stiff[i];
    w.spin = slow((WHEEL_INERTIA * w.spin + DT * R * stiff[i] * vLong[i]) / I, (brakeAt[i] * DT) / I);
  }
  {
    const L = c.wheels[2], r = c.wheels[3];
    const sign = c.gear < 0 ? -1 : 1;
    const drive = (sign * (push - hold)) / 2;
    const a = WHEEL_INERTIA + eng + jl, b = WHEEL_INERTIA + eng + jr;
    const kl = WHEEL_INERTIA * L.spin + eng * (L.spin + r.spin) + DT * (drive + R * stiff[2] * vLong[2]);
    const kr = WHEEL_INERTIA * r.spin + eng * (L.spin + r.spin) + DT * (drive + R * stiff[3] * vLong[3]);
    const det = a * b - eng * eng;
    let ol = (kl * b - kr * eng) / det;
    let or = (kr * a - kl * eng) / det;
    const il = 1 / (WHEEL_INERTIA + jl), ir = 1 / (WHEEL_INERTIA + jr);
    const grab = (p.diffPreload + (push > hold ? p.diffPower * (push - hold) : p.diffCoast * (hold - push))) * DT;
    const gap = ol - or;
    const shut = Math.min(Math.abs(gap) / (il + ir), grab) * (gap < 0 ? -1 : 1);
    ol -= shut * il;
    or += shut * ir;
    L.spin = slow(ol, (brakeAt[2] * DT) / a);
    r.spin = slow(or, (brakeAt[3] * DT) / b);
  }

  // Tyre forces from the new wheel speeds
  let torque = 0;
  let allOff = true;
  for (let i = 0; i < 4; i++) {
    const w = c.wheels[i];
    const hit = hits[i];
    const sl = (w.spin * R - vLong[i]) / vRef[i] / p.peakSlip;
    const s = Math.sqrt(sl * sl + sLat[i] * sLat[i]);
    const g = tyreCurve(s, p.bite, p.slideGrip);
    // A spinning or locked tyre keeps more hold across than its slip alone would say. This is
    // kinder than a real tyre, and it is what makes a power slide catchable.
    const past = Math.abs(sl) - 1;
    const dir = past > 0 ? sl / (1 + 0.3 * past) : sl;
    const ds = Math.sqrt(dir * dir + sLat[i] * sLat[i]);
    const F = ds > 1e-6 ? (top[i] * g) / ds : 0;
    let along = F * dir;
    const across = F * sLat[i];
    w.slide = s;
    w.use = Math.min(1, g);
    w.slipRatio = sl * p.peakSlip;
    w.fx = along;
    w.fy = across;
    along -= ((0.012 + hit.drag) * w.load * vLong[i]) / (Math.abs(vLong[i]) + 1.5);
    const fX = hit.nx * w.load + wx[i] * along + tx[i] * across;
    const fY = hit.ny * w.load + wy[i] * along + ty[i] * across;
    const fZ = hit.nz * w.load + wz[i] * along + tz[i] * across;
    Fx += fX;
    Fy += fY;
    Fz += fZ;
    Mx += ry[i] * fZ - rz[i] * fY;
    My += rz[i] * fX - rx[i] * fZ;
    Mz += rx[i] * fY - ry[i] * fX;
    if (i < 2) torque -= across * (0.012 + 0.035 * Math.max(0, 1 - s));
    w.angle += w.spin * DT;
    if (w.angle > 6.283185307179586) w.angle -= 6.283185307179586;
    if (w.angle < 0) w.angle += 6.283185307179586;
    heat(w, Math.abs(along * (w.spin * R - vLong[i])) + Math.abs(across * w.slipAngle * vRef[i]), vRef[i], p.tyreHeat, weather);
    const edge = track.def.halfWidth + (hit.surface === SURFACE.kerb ? KERB_WIDTH : 0);
    if (Math.abs(hit.d) <= edge) allOff = false;
  }
  c.steerTorque = torque;
  c.offTrack = allOff;
  c.rpm += ((inGear ? clamp(rpm, IDLE, LIMITER + 400) : Math.max(IDLE, c.rpm)) - c.rpm) * 0.25;

  // Air. Downforce comes from the speed along the car, so a car that is sideways loses it.
  const dyn = 0.5 * AIR;
  const wingF = 1 - 0.8 * c.damage.frontWing, wingR = 1 - 0.8 * c.damage.rearWing, floor = 1 - 0.5 * c.damage.floor;
  const press = speedF > 0 ? dyn * p.downforce * speedF * speedF * c.airDown * floor : 0;
  const pf = press * p.aeroFront * wingF, pr = press * (1 - p.aeroFront) * wingR;
  Fx -= ux * (pf + pr);
  Fy -= uy * (pf + pr);
  Fz -= uz * (pf + pr);
  const arm = pr * lr - pf * lf; // nose up is positive, about the right-hand axis
  Mx += sx * arm;
  My += sy * arm;
  Mz += sz * arm;
  const speed = Math.sqrt(vel[0] * vel[0] + vel[1] * vel[1] + vel[2] * vel[2]);
  const pull = dyn * p.drag * c.airDrag * speed;
  Fx -= vel[0] * pull;
  Fy -= vel[1] * pull;
  Fz -= vel[2] * pull;

  // A car on its side or nose touches the ground with its body.
  if (uy < 0.92 || comp[0] > 0.12 || comp[1] > 0.12 || comp[2] > 0.12 || comp[3] > 0.12) {
    for (let i = 0; i < 6; i++) {
      const lx = i < 4 ? (i < 2 ? 2.6 : -2.2) : -0.6;
      const ly = i < 4 ? -p.cgHeight + 0.05 : 0.6;
      const lz = i < 4 ? (i & 1 ? 0.8 : -0.8) : i === 4 ? -0.15 : 0.15;
      const ox = fx * lx + ux * ly + sx * lz, oy = fy * lx + uy * ly + sy * lz, oz = fz * lx + uz * ly + sz * lz;
      track.probe(pos[0] + ox, pos[2] + oz, c.s, centre);
      const deep = centre.y - pos[1] - oy;
      if (deep <= 0) continue;
      const vx = vel[0] + spin[1] * oz - spin[2] * oy;
      const vy = vel[1] + spin[2] * ox - spin[0] * oz;
      const vz = vel[2] + spin[0] * oy - spin[1] * ox;
      const up = clamp(90000 * deep - 5000 * vy, 0, 40000);
      const rub = (0.4 * up) / (Math.sqrt(vx * vx + vz * vz) + 1);
      const a = -vx * rub, b = -vz * rub;
      Fx += a;
      Fy += up;
      Fz += b;
      Mx += oy * b - oz * up;
      My += oz * a - ox * b;
      Mz += ox * up - oy * a;
    }
  }

  // Motion
  const im = 1 / p.mass;
  const gx = Fx * im, gy = Fy * im + GRAVITY, gz = Fz * im;
  const soft = 0.15;
  c.g[0] += ((gx * fx + gy * fy + gz * fz) / GRAVITY - c.g[0]) * soft;
  c.g[1] += ((gx * ux + gy * uy + gz * uz) / GRAVITY - c.g[1]) * soft;
  c.g[2] += ((gx * sx + gy * sy + gz * sz) / GRAVITY - c.g[2]) * soft;
  vel[0] += Fx * im * DT;
  vel[1] += Fy * im * DT;
  vel[2] += Fz * im * DT;

  // Turning, about the car's own axes: roll, yaw, pitch
  const Ir = p.yawInertia * 0.14, Iy = p.yawInertia, Ip = p.yawInertia * 0.95;
  let a = spin[0] * fx + spin[1] * fy + spin[2] * fz;
  let b = spin[0] * ux + spin[1] * uy + spin[2] * uz;
  let e = spin[0] * sx + spin[1] * sy + spin[2] * sz;
  const ta = Mx * fx + My * fy + Mz * fz - (Ip - Iy) * b * e;
  const tb = Mx * ux + My * uy + Mz * uz - (Ir - Ip) * e * a;
  const te = Mx * sx + My * sy + Mz * sz - (Iy - Ir) * a * b;
  a = clamp(a + (ta / Ir) * DT, -12, 12);
  b = clamp(b + (tb / Iy) * DT, -12, 12);
  e = clamp(e + (te / Ip) * DT, -12, 12);
  spin[0] = a * fx + b * ux + e * sx;
  spin[1] = a * fy + b * uy + e * sy;
  spin[2] = a * fz + b * uz + e * sz;

  pos[0] += vel[0] * DT;
  pos[1] += vel[1] * DT;
  pos[2] += vel[2] * DT;
  const h = DT / 2, x = spin[0] * h, y = spin[1] * h, z = spin[2] * h;
  const nx = qx + x * qw + y * qz - z * qy;
  const ny = qy + y * qw + z * qx - x * qz;
  const nz = qz + z * qw + x * qy - y * qx;
  const nw = qw - x * qx - y * qy - z * qz;
  const inv = 1 / Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
  q[0] = nx * inv;
  q[1] = ny * inv;
  q[2] = nz * inv;
  q[3] = nw * inv;

  track.probe(pos[0], pos[2], c.s, centre);
  c.s = centre.s;
  c.d = centre.d;
  if (pos[1] < centre.y - 1) pos[1] = centre.y + p.cgHeight; // never under the ground
  c.upsideDown = uy < 0.3 ? c.upsideDown + DT : 0;
  hitWall(c, p, track, fx, fz, emit);
}

/** Grip left along the wheel once the grip used across it is taken off, N. */
function room(i: number): number {
  const s = Math.min(0.98, Math.abs(sLat[i]));
  return top[i] * Math.sqrt(1 - s * s);
}
const slipAlong = (c: CarState, i: number, p: Readonly<CarParams>): number => (c.wheels[i].spin * RADIUS - vLong[i]) / vRef[i] / p.peakSlip;
/** Friction can stop a wheel but never turn it backwards. */
const slow = (spin: number, by: number): number => (spin > by ? spin - by : spin < -by ? spin + by : 0);

function heat(w: CarState['wheels'][number], work: number, speed: number, scale: number, weather: WeatherState): void {
  if (scale === 0) {
    w.surfaceTemp = w.coreTemp = TYRE_BEST;
    return;
  }
  const flow = (w.surfaceTemp - w.coreTemp) * 0.3;
  const cool = (w.surfaceTemp - weather.airTemp) * (0.01 + 0.0013 * speed) + (w.load > 0 ? (w.surfaceTemp - weather.trackTemp) * 0.012 : 0);
  // Rolling bends the tyre and warms it from the inside.
  const bend = w.load * speed * 1.6e-6;
  w.surfaceTemp = clamp(w.surfaceTemp + (work * scale * 0.00028 - flow - cool) * DT, weather.airTemp, 220);
  w.coreTemp = clamp(w.coreTemp + (flow * 0.3 + bend * scale - (w.coreTemp - weather.airTemp) * 0.002) * DT, weather.airTemp, 180);
}

function stepGears(c: CarState, cmd: InputCmd, auto: boolean, gas: number, speedF: number, emit: (e: SimEvent) => void): void {
  const pressed = cmd.buttons & ~c.lastButtons;
  c.lastButtons = cmd.buttons;
  if (c.shiftTimer > 0) c.shiftTimer = Math.max(0, c.shiftTimer - DT);
  if (c.shiftWait > 0) c.shiftWait = Math.max(0, c.shiftWait - DT);
  const at = (gear: number): number => ((speedF / RADIUS) * RATIO[gear]) / RPM;
  let to = c.gear;
  if (pressed & BUTTON.gearUp) to = c.gear < 0 ? 1 : Math.min(8, c.gear + 1);
  else if (pressed & BUTTON.gearDown) {
    if (c.gear > 1 && at(c.gear - 1) < LIMITER) to = c.gear - 1;
    else if (c.gear === 1 && speedF < 1.5) to = -1;
  } else if (auto && c.gear > 0 && c.shiftWait <= 0 && c.shiftTimer <= 0) {
    const mean = (c.wheels[2].spin + c.wheels[3].spin) / 2;
    const spinning = (mean * RATIO[c.gear]) / RPM;
    if (c.gear < 8 && gas > 0.2 && (at(c.gear) > 11800 || (spinning > 12100 && at(c.gear) > 8500))) to = c.gear + 1;
    else if (c.gear > 1 && at(c.gear - 1) < (gas < 0.1 ? 10800 : 10000)) to = c.gear - 1;
  }
  if (to === c.gear) return;
  const up = to > c.gear;
  c.gear = to;
  c.shiftTimer = up ? SHIFT_UP : SHIFT_DOWN;
  c.shiftWait = up ? 0.18 : 0.1;
  emit({ type: 'shift', car: c.id, gear: to });
}

/** The barrier: an impulse at each corner of the car that has gone through it. */
function hitWall(c: CarState, p: Readonly<CarParams>, track: Track, fx: number, fz: number, emit: (e: SimEvent) => void): void {
  const limit = track.wall(c.s);
  if (Math.abs(c.d) < limit - 3) return;
  const side = c.d < 0 ? -1 : 1;
  const i = Math.floor(c.s / track.step) % track.n;
  const h = track.heading[i];
  // Points back at the track.
  const nx = side * sin(h), nz = -side * cos(h);
  let worst = 0;
  let hard = 0;
  for (let k = 0; k < 4; k++) {
    const lx = k < 2 ? HALF_LENGTH : -HALF_LENGTH;
    const lz = k & 1 ? HALF_WIDTH : -HALF_WIDTH;
    const ox = fx * lx - fz * lz, oz = fz * lx + fx * lz;
    const deep = Math.abs(c.d) - (ox * nx + oz * nz) - limit;
    if (deep <= 0) continue;
    worst = Math.max(worst, deep);
    const vx = c.vel[0] + c.spin[1] * oz, vz = c.vel[2] - c.spin[1] * ox;
    const into = vx * nx + vz * nz;
    if (into >= 0) continue;
    const arm = oz * nx - ox * nz;
    const j = (-1.15 * into) / (1 / p.mass + (arm * arm) / p.yawInertia);
    const along = -vx * nz + vz * nx; // speed along the barrier, direction (-nz, nx)
    const rub = clamp(-along * p.mass * 0.2, -0.25 * j, 0.25 * j);
    const jx = nx * j - nz * rub, jz = nz * j + nx * rub;
    c.vel[0] += jx / p.mass;
    c.vel[2] += jz / p.mass;
    c.spin[1] += (oz * jx - ox * jz) / p.yawInertia;
    hard = Math.max(hard, -into);
  }
  if (worst > 0) {
    c.pos[0] += nx * worst;
    c.pos[2] += nz * worst;
  }
  if (hard > 0.8) emit({ type: 'wall', car: c.id, force: hard });
}
