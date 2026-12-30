// Road test figures on an endless flat plane. Shared by the tests and dev/figures.ts.
import { ASSISTS_ALL, DT, SURFACE, neutralCmd, type CarParams, type Sim, type Track } from '../shared/types.ts';
import { createSimOn } from './index.ts';

const flat: Track = {
  def: { id: 'flat', name: 'Flat', corners: [], halfWidth: 1e9, verge: 0, climbs: [], line: 0 },
  length: 1e9, n: 1, step: 1e9,
  x: new Float64Array(1), z: new Float64Array(1), y: new Float64Array(1), heading: new Float64Array(1), curve: new Float64Array(1),
  slope: new Float64Array(1), tilt: new Float64Array(1), kerbL: new Float64Array(1), kerbR: new Float64Array(1),
  runL: new Uint8Array(1), runR: new Uint8Array(1), corners: [],
  probe(x, z, _hint, out) {
    out.s = x; out.d = z; out.y = 0; out.nx = 0; out.ny = 1; out.nz = 0; out.grip = 1; out.drag = 0; out.surface = SURFACE.tarmac;
  },
  locate: (x) => x,
  wall: () => 1e9,
};

export const flatSim = (params: Partial<CarParams> = {}): Sim =>
  createSimOn(flat, { trackId: 'flat', seed: 1, startAt: 0, cars: [{ id: 0, name: 'Test', team: '', number: 1, control: 'bot', params }] });

const speedOf = (sim: Sim): number => Math.sqrt(sim.cars[0].vel[0] ** 2 + sim.cars[0].vel[2] ** 2);

/** Top speed, sprint times in seconds, distances in metres, cornering in g. */
export function measure(params: Partial<CarParams> = {}): Record<string, number> {
  const out: Record<string, number> = {};
  const cmd = { ...neutralCmd(), assists: ASSISTS_ALL };
  const go = flatSim(params);
  cmd.throttle = 1;
  for (let i = 1; i < 240 * 60; i++) {
    go.step([cmd]);
    const v = speedOf(go) * 3.6;
    for (const mark of [100, 200, 300]) if (v >= mark) out[`to${mark}`] ??= i * DT;
  }
  out.top = speedOf(go) * 3.6;

  const stop = (from: number, to: number): [number, number, number] => {
    const sim = flatSim(params);
    sim.place(0, 0, from / 3.6);
    const c = { ...neutralCmd(), brake: 1 };
    let t = 0;
    let peak = 0;
    while (speedOf(sim) * 3.6 > to && t < 12) {
      sim.step([c]);
      t += DT;
      peak = Math.max(peak, -sim.cars[0].g[0]);
    }
    return [sim.cars[0].pos[0], t, peak];
  };
  [out.stop100] = stop(100, 1);
  [out.stop200] = stop(200, 1);
  [out.stop320to84, out.stop320time, out.brakePeakG] = stop(320, 84);

  // Cornering: hold a speed and wind on lock until the tyres give no more.
  for (const kmh of [80, 150, 250]) {
    const sim = flatSim(params);
    sim.place(0, 0, kmh / 3.6);
    const c = neutralCmd();
    let best = 0;
    let mean = 0;
    for (let i = 0; i < 240 * 6; i++) {
      c.steer = Math.min(1, i / 480);
      const v = speedOf(sim) * 3.6;
      c.throttle = Math.max(0, Math.min(1, (kmh - v) * 0.5 + 0.3));
      sim.step([c]);
      mean += (Math.abs(sim.cars[0].g[2]) - mean) * 0.01;
      if (v > kmh * 0.97) best = Math.max(best, mean);
    }
    out[`corner${kmh}`] = best;
  }
  return out;
}
