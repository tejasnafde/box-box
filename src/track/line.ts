// The fast way round: the path with the least bending inside the edges, and the speed the car
// can carry along it. Used by the drawn racing line and by the drivers. Deterministic.
import { hypot, sin, cos } from '../shared/dmath.ts';
import type { CarParams, RacingLine, Track } from '../shared/types.ts';

const G = 9.81;
const AIR = 1.2;

/** The path depends on the circuit alone; only the speeds depend on the car. */
const known = new WeakMap<Track, Float64Array>();

/** pace: share of the grip the line may use, 1 for all of it. */
export function racingLine(track: Track, p: Readonly<CarParams>, pace = 0.92): RacingLine {
  let offset = known.get(track);
  if (!offset) known.set(track, (offset = bend(track)));
  const n = track.n;
  const px = new Float64Array(n), pz = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    px[i] = track.x[i] - sin(track.heading[i]) * offset[i];
    pz[i] = track.z[i] + cos(track.heading[i]) * offset[i];
  }
  const curve = new Float64Array(n);
  const gap = new Float64Array(n);
  const reach = 4;
  for (let i = 0; i < n; i++) {
    const a = (i + n - reach) % n, b = (i + reach) % n;
    const ax = px[i] - px[a], az = pz[i] - pz[a], bx = px[b] - px[i], bz = pz[b] - pz[i];
    const la = hypot(ax, az), lb = hypot(bx, bz);
    curve[i] = (2 * (ax * bz - az * bx)) / (la * lb * hypot(ax + bx, az + bz));
    const j = (i + 1) % n;
    gap[i] = hypot(px[j] - px[i], pz[j] - pz[i]);
  }

  // Grip as one number for the whole car: a mean of the axles, less what load shift costs.
  const speed = new Float64Array(n);
  const press = (0.5 * AIR * p.downforce) / p.mass;
  const drag = (0.5 * AIR * p.drag) / p.mass;
  const grip = (v2: number): number => {
    const load = ((G + press * v2) * p.mass) / 4;
    return Math.min(p.gripFront, p.gripRear) * Math.max(0.55, 1 - (p.loadSensitivity * (load - 2000)) / 2000) * pace;
  };
  for (let i = 0; i < n; i++) {
    const k = Math.abs(curve[i]);
    // The road pushes back harder in a dip and less over a crest.
    const vert = (track.slope[(i + 3) % n] - track.slope[(i + n - 3) % n]) / (6 * track.step);
    const lean = -track.tilt[i] * (curve[i] < 0 ? -1 : 1);
    let v2 = 3000;
    for (let r = 0; r < 12; r++) {
      const mu = grip(v2);
      const need = k - mu * (press + vert) - 0;
      const next = need > 1e-5 ? ((mu + lean) * G) / need : 12000;
      v2 += (Math.max(60, Math.min(12000, next)) - v2) * 0.6;
    }
    speed[i] = Math.sqrt(v2);
  }
  for (let pass = 0; pass < 2; pass++) {
    // Backwards: braking. Forwards: engine and traction.
    for (let j = n - 1; j >= 0; j--) {
      const b = (j + 1) % n;
      const v2 = speed[b] * speed[b];
      const mu = grip(v2);
      const all = mu * (G + press * v2);
      const side = v2 * Math.abs(curve[b]);
      const free = Math.sqrt(Math.max(0, 1 - (side / all) * (side / all)));
      const v = Math.sqrt(v2 + 2 * gap[j] * (all * 0.9 * Math.max(0.12, free) + drag * v2 + G * track.slope[j]));
      if (v < speed[j]) speed[j] = v;
    }
    for (let j = 0; j < n; j++) {
      const b = (j + 1) % n;
      const v2 = speed[j] * speed[j];
      const all = grip(v2) * (G + press * v2);
      const side = v2 * Math.abs(curve[j]);
      const free = Math.sqrt(Math.max(0, 1 - (side / all) * (side / all)));
      const a = Math.min((p.power * 1000) / p.mass / Math.max(10, speed[j]), all * 0.6 * free) - drag * v2 - G * track.slope[j];
      const v = Math.sqrt(Math.max(50, v2 + 2 * gap[j] * a));
      if (v < speed[b]) speed[b] = v;
    }
  }
  return { offset, speed, curve };
}

/** Least total bending, coarse steps first so that the long shapes settle quickly. */
function bend(track: Track): Float64Array {
  const n = track.n;
  const limit = track.def.halfWidth - 1.15;
  const out = new Float64Array(n);
  let m = Math.floor(n / 32);
  let from: Float64Array | null = null;
  for (; ; m *= 2) {
    const x = new Float64Array(m), z = new Float64Array(m), nx = new Float64Array(m), nz = new Float64Array(m), o = new Float64Array(m);
    const px = new Float64Array(m), pz = new Float64Array(m);
    for (let i = 0; i < m; i++) {
      const k = Math.floor((i * n) / m);
      x[i] = track.x[k];
      z[i] = track.z[k];
      nx[i] = -sin(track.heading[k]);
      nz[i] = cos(track.heading[k]);
      if (from) o[i] = i & 1 ? (from[i >> 1] + from[((i >> 1) + 1) % (m / 2)]) / 2 : from[i >> 1];
      px[i] = x[i] + nx[i] * o[i];
      pz[i] = z[i] + nz[i] * o[i];
    }
    for (let round = 0; round < 500; round++) {
      for (let i = 0; i < m; i++) {
        const a = (i + m - 2) % m, b = (i + m - 1) % m, c = (i + 1) % m, d = (i + 2) % m;
        const gx = px[a] - 4 * px[b] + 6 * px[i] - 4 * px[c] + px[d];
        const gz = pz[a] - 4 * pz[b] + 6 * pz[i] - 4 * pz[c] + pz[d];
        const v = o[i] - ((gx * nx[i] + gz * nz[i]) / 6) * 1.5;
        o[i] = v > limit ? limit : v < -limit ? -limit : v;
        px[i] = x[i] + nx[i] * o[i];
        pz[i] = z[i] + nz[i] * o[i];
      }
    }
    from = o;
    if (m * 2 > n / 3) break;
  }
  for (let i = 0; i < n; i++) {
    // Between the coarse points: a smooth cubic, so the curve has no steps.
    const f = (i * m) / n;
    const k = Math.floor(f), t = f - k;
    const a = from[(k + m - 1) % m], b = from[k % m], c = from[(k + 1) % m], d = from[(k + 2) % m];
    out[i] = b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }
  return out;
}
