// Turns a TrackDef into a Track: a list of samples about 1 m apart, plus the surface under any
// point near it. The sim, the picture and the drivers all read the same samples.
// Deterministic: only plain arithmetic and shared/dmath.

import { atan2, cos, sin } from '../shared/dmath.ts';
import { SURFACE, type CornerDef, type SurfaceHit, type Track, type TrackCorner, type TrackDef } from '../shared/types.ts';

export const KERB_WIDTH = 1.4;
const RUN = { grass: 0, gravel: 1, tarmac: 2 } as const;
const TWO_PI = Math.PI * 2;

/** 0 to 1 with no jump in slope or in curve at either end. */
export function ease(t: number): number {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * x * (x * (x * 6 - 15) + 10);
}
export const wrapAngle = (a: number): number => a - TWO_PI * Math.floor((a + Math.PI) / TWO_PI);

interface Shape {
  /** Length of the whole corner and of the constant-radius part's start and end. */
  length: number;
  easing: number;
  turn: number;
  /** Distance from the meeting point of the straights to where the corner starts. */
  reach: number;
}

/** The curve rises over `easing`, holds at 1/radius and falls again. Finds the reach by adding up small steps. */
function shapeOf(c: CornerDef, turn: number): Shape {
  const a = Math.abs(turn);
  const easing = Math.min(c.easing, a * c.radius * 0.98);
  // The two eased parts together turn as much as one length `easing` at full curve.
  const length = a * c.radius + easing;
  let th = 0;
  let x = 0;
  let y = 0;
  const n = 4000;
  const h = length / n;
  for (let i = 0; i < n; i++) {
    const k = curveAt((i + 0.5) * h, length, easing, c.radius);
    x += cos(th + (k * h) / 2) * h;
    y += sin(th + (k * h) / 2) * h;
    th += k * h;
  }
  return { length, easing, turn, reach: y / sin(a) };
}

function curveAt(u: number, length: number, easing: number, radius: number): number {
  const edge = Math.min(u, length - u);
  if (edge <= 0) return 0;
  return ease(edge / easing) / radius;
}

export function buildTrack(def: TrackDef): Track {
  const cs = def.corners;
  const m = cs.length;
  const dirs: number[] = [];
  const legs: number[] = [];
  for (let i = 0; i < m; i++) {
    // dirs[i] is the heading of the straight that arrives at corner i.
    const a = cs[(i + m - 1) % m];
    const b = cs[i];
    dirs.push(atan2(b.z - a.z, b.x - a.x));
    legs.push(Math.sqrt((b.x - a.x) * (b.x - a.x) + (b.z - a.z) * (b.z - a.z)));
  }
  const shapes = cs.map((c, i) => shapeOf(c, wrapAngle(dirs[(i + 1) % m] - dirs[i])));

  // Walk once round, from the start line on the straight that arrives at corner 0.
  const straight: number[] = [];
  let length = 0;
  for (let i = 0; i < m; i++) {
    const free = legs[i] - shapes[i].reach - shapes[(i + m - 1) % m].reach;
    if (free < 0) throw new Error(`Corners ${cs[(i + m - 1) % m].name} and ${cs[i].name} overlap by ${(-free).toFixed(1)} m`);
    straight.push(free);
    length += free + shapes[i].length;
  }
  const n = Math.round(length);
  const step = length / n;
  const make = (): Float64Array => new Float64Array(n);
  const x = make(), z = make(), y = make(), heading = make(), curve = make(), slope = make(), tilt = make(), kerbL = make(), kerbR = make();
  const runL = new Uint8Array(n);
  const runR = new Uint8Array(n);

  const lineAt = def.line - shapes[m - 1].reach;
  const corners: TrackCorner[] = [];
  let at = straight[0] - lineAt;
  for (let i = 0; i < m; i++) {
    corners.push({ def: cs[i], from: at, apex: at + shapes[i].length / 2, to: at + shapes[i].length, side: shapes[i].turn > 0 ? 1 : -1 });
    at += shapes[i].length + straight[(i + 1) % m];
  }

  const ux = cos(dirs[0]);
  const uz = sin(dirs[0]);
  let px = cs[m - 1].x + ux * def.line;
  let pz = cs[m - 1].z + uz * def.line;
  let th = dirs[0];
  const sub = 8;
  const h = step / sub;
  const curveOf = (s: number): number => {
    for (const c of corners) {
      if (s > c.from && s < c.to) return c.side * curveAt(s - c.from, c.to - c.from, shapes[corners.indexOf(c)].easing, c.def.radius);
    }
    return 0;
  };
  for (let i = 0; i < n; i++) {
    x[i] = px;
    z[i] = pz;
    heading[i] = th;
    curve[i] = curveOf(i * step);
    for (let j = 0; j < sub; j++) {
      const k = curveOf(i * step + (j + 0.5) * h);
      px += cos(th + (k * h) / 2) * h;
      pz += sin(th + (k * h) / 2) * h;
      th += k * h;
    }
  }
  // What is left of the rounding is spread over the lap: a few centimetres at most.
  const ex = px - x[0];
  const ez = pz - z[0];
  if (Math.abs(ex) + Math.abs(ez) > 0.5) throw new Error(`Track does not close: ${ex.toFixed(2)}, ${ez.toFixed(2)}`);

  for (let i = 0; i < n; i++) {
    x[i] -= (ex * i) / n;
    z[i] -= (ez * i) / n;
    const s = i * step;
    for (const c of def.climbs) y[i] += c.rise * ease((s - c.from) / (c.to - c.from));
    corners.forEach((c, j) => {
      const e = shapes[j].easing;
      const into = Math.min(s - c.from + e, c.to + e - s);
      if (into <= 0) return;
      if (c.def.bank) tilt[i] -= c.side * (c.def.bank * Math.PI / 180) * ease(into / (2 * e));
      const kerb = c.def.kerbHeight ?? 0.05;
      const inner = kerb * ease(Math.min(s - c.from - e * 0.4, c.to - e * 0.4 - s) / 6);
      const outerExit = kerb * 0.8 * ease(Math.min(s - c.apex - (c.to - c.apex) * 0.35, c.to + 45 - s) / 8);
      const outerEntry = kerb * 0.6 * ease(Math.min(s - c.from + 25, c.from + e - s) / 8);
      const outer = Math.max(outerExit, outerEntry);
      if (c.side > 0) {
        kerbR[i] = Math.max(kerbR[i], inner);
        kerbL[i] = Math.max(kerbL[i], outer);
      } else {
        kerbL[i] = Math.max(kerbL[i], inner);
        kerbR[i] = Math.max(kerbR[i], outer);
      }
      const run = RUN[c.def.runoff ?? 'grass'];
      if (run && s > c.from - 40 && s < c.to + 60) (c.side > 0 ? runL : runR)[i] = run;
    });
  }
  for (let i = 0; i < n; i++) slope[i] = (y[(i + 1) % n] - y[(i + n - 1) % n]) / (2 * step);

  const wallAt = def.halfWidth + def.verge;

  function locate(qx: number, qz: number): number {
    let best = Infinity;
    let at = 0;
    for (let i = 0; i < n; i++) {
      const d = (qx - x[i]) * (qx - x[i]) + (qz - z[i]) * (qz - z[i]);
      if (d < best) {
        best = d;
        at = i;
      }
    }
    return at * step;
  }

  function probe(qx: number, qz: number, hint: number, out: SurfaceHit): void {
    let i = Math.floor(hint / step + 0.5) % n;
    if (i < 0) i += n;
    let along = 0;
    let lat = 0;
    let k = 1;
    // Walk to the nearest sample. Two or three rounds are enough when the hint is recent.
    for (let round = 0; round < 12; round++) {
      const tx = cos(heading[i]);
      const tz = sin(heading[i]);
      const dx = qx - x[i];
      const dz = qz - z[i];
      along = dx * tx + dz * tz;
      lat = dz * tx - dx * tz;
      k = 1 - curve[i] * lat;
      if (k < 0.15) k = 0.15;
      const move = Math.floor(along / k / step + 0.5);
      if (move === 0) break;
      i = (i + (move > 40 ? 40 : move < -40 ? -40 : move) + n * 2) % n;
    }
    const ds = along / k;
    const d = lat - (0.5 * curve[i] * along * along) / k;
    let s = i * step + ds;
    if (s < 0) s += length;
    if (s >= length) s -= length;

    const f = s / step;
    const a = Math.floor(f) % n;
    const b = (a + 1) % n;
    const t = f - Math.floor(f);
    // Height along the centre: a cubic through both samples and both slopes.
    const t2 = t * t;
    const t3 = t2 * t;
    const y0 = y[a], y1 = y[b], m0 = slope[a] * step, m1 = slope[b] * step;
    let yy = (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * y1 + (t3 - t2) * m1;
    let ySlope = ((6 * t2 - 6 * t) * (y0 - y1) + (3 * t2 - 4 * t + 1) * m0 + (3 * t2 - 2 * t) * m1) / step;
    const lean = tilt[a] + (tilt[b] - tilt[a]) * t;
    // The banking flattens out past the kerb, so the verge does not climb for ever.
    yy += lean * d;
    ySlope += ((tilt[b] - tilt[a]) / step) * d;
    let ySide = lean;

    const side = d < 0 ? -1 : 1;
    const over = d * side - def.halfWidth;
    let surface: SurfaceHit['surface'] = SURFACE.tarmac;
    let grip = 1;
    let drag = 0;
    // The road is not a mirror: 3 mm waves keep the wheel alive on the straights.
    yy += 0.003 * sin(s * 0.61) * sin(s * 0.173 + d * 0.4);
    if (over > 0) {
      const kerb = side < 0 ? kerbL : kerbR;
      const height = kerb[a] + (kerb[b] - kerb[a]) * t;
      if (height > 0.004 && over < KERB_WIDTH + 0.5) {
        surface = SURFACE.kerb;
        grip = 0.93;
        const u = over / KERB_WIDTH;
        // Up over the first third, flat with teeth, then down to the verge.
        const up = u < 0.35 ? ease(u / 0.35) : u > 1 ? ease((KERB_WIDTH + 0.5 - over) / 0.5) : 1;
        yy += up * (height + height * 0.22 * sin(s * 5.2));
        if (u < 0.35) ySide += (side * height) / (0.35 * KERB_WIDTH);
      } else {
        const run = side < 0 ? runL[a] : runR[a];
        if (run === RUN.tarmac) grip = 0.96;
        else if (run === RUN.gravel) {
          surface = SURFACE.gravel;
          grip = 0.55;
          drag = 0.22;
        } else {
          surface = SURFACE.grass;
          grip = 0.5;
          drag = 0.05;
        }
        if (surface !== SURFACE.tarmac) {
          const soft = ease(over / 2);
          yy += soft * (0.014 * sin(s * 1.7) * sin(d * 1.1) + 0.01 * sin(s * 0.7 + d));
        }
      }
    }

    const h0 = heading[a];
    const hh = h0 + wrapAngle(heading[b] - h0) * t;
    const tx = cos(hh);
    const tz = sin(hh);
    const g = ySlope / k;
    // Normal of a surface with slope g along (tx, tz) and ySide along (-tz, tx).
    const nx = -(g * tx - ySide * tz);
    const nz = -(g * tz + ySide * tx);
    const inv = 1 / Math.sqrt(nx * nx + 1 + nz * nz);
    out.s = s;
    out.d = d;
    out.y = yy;
    out.nx = nx * inv;
    out.ny = inv;
    out.nz = nz * inv;
    out.grip = grip;
    out.drag = drag;
    out.surface = surface;
  }

  return { def, length, n, step, x, z, y, heading, curve, slope, tilt, kerbL, kerbR, runL, runR, corners, probe, locate, wall: () => wallAt };
}

export const newHit = (): SurfaceHit => ({ s: 0, d: 0, y: 0, nx: 0, ny: 1, nz: 0, grip: 1, drag: 0, surface: SURFACE.tarmac });
