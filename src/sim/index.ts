// The world: cars, laps and time. Same inputs give the same state on every machine.
import { cos, sin } from '../shared/dmath.ts';
import { BUTTON, DT, MAX_CARS, type CarEntry, type CarParams, type CarState, type Sim, type SimConfig, type SimEvent, type SimSnapshot, type Track, type WeatherState, type WheelState } from '../shared/types.ts';
import { getTrack, newHit } from '../track/index.ts';
import { stepCar } from './car.ts';
import { DEFAULTS, IDLE, RADIUS, RATIO, cleanParams } from './params.ts';

export { drive } from './driver.ts';
export { DEFAULTS, PARAM_SPECS, REDLINE, cleanParams } from './params.ts';

const START_TEMP = 88;

const newWheel = (): WheelState => ({
  spin: 0, angle: 0, travel: 0, travelRate: 0, load: 0, fx: 0, fy: 0, slipRatio: 0, slipAngle: 0, slide: 0, use: 0,
  surfaceTemp: START_TEMP, coreTemp: START_TEMP, surface: 0, wear: 0,
});

const newCar = (e: CarEntry): CarState => ({
  id: e.id, pos: [0, 0, 0], vel: [0, 0, 0], rot: [0, 0, 0, 1], spin: [0, 0, 0],
  wheels: [newWheel(), newWheel(), newWheel(), newWheel()],
  gear: 1, rpm: IDLE, shiftTimer: 0, shiftWait: 0, steer: 0, throttle: 0, brake: 0, lastButtons: 0, holdTimer: 0, upsideDown: 0,
  s: 0, d: 0, g: [0, 1, 0], steerTorque: 0, offTrack: false,
  lap: { count: -1, time: 0, sector: 0, sectorTimes: [0, 0, 0], last: 0, best: 0, valid: true, lastValid: false },
  compound: 'medium', damage: { frontWing: 0, rearWing: 0, floor: 0, suspension: [0, 0, 0, 0] },
  battery: 1, airDown: 1, airDrag: 1,
});

export const createSim = (config: SimConfig): Sim => createSimOn(getTrack(config.trackId), config);

/** For tests that bring their own ground. */
export function createSimOn(track: Track, config: SimConfig): Sim {
  if (config.cars.length > MAX_CARS) throw new Error(`At most ${MAX_CARS} cars`);
  const weather: WeatherState = { rain: 0, trackWet: 0, airTemp: 26, trackTemp: 38, wind: [0, 0], ...config.weather };
  let cars = config.cars.map(newCar);
  const params = config.cars.map((e): CarParams => ({ ...DEFAULTS, ...cleanParams(e.params) }));
  let events: SimEvent[] = [];
  let tick = 0;
  let random = config.seed >>> 0;
  const emit = (e: SimEvent): void => void events.push(e);
  const hit = newHit();

  function place(i: number, s: number, speed = 0): void {
    const c = cars[i];
    const at = ((s % track.length) + track.length) % track.length;
    const k = Math.floor(at / track.step) % track.n;
    const h = track.heading[k];
    c.pos[0] = track.x[k];
    c.pos[2] = track.z[k];
    track.probe(c.pos[0], c.pos[2], at, hit);
    c.pos[1] = hit.y + params[i].cgHeight;
    // Nose along the road, then tilted to the road's own slope and lean.
    const a = -h / 2;
    const pitch = Math.sqrt(1 + track.slope[k] * track.slope[k]);
    const sinP = track.slope[k] / pitch, half = Math.sqrt((1 + 1 / pitch) / 2);
    const sy = sin(a), cy = cos(a), sz = sinP / (2 * half);
    c.rot = [sy * sz, sy * half, cy * sz, cy * half];
    c.vel = [(cos(h) * speed) / pitch, sinP * speed, (sin(h) * speed) / pitch];
    c.spin = [0, 0, 0];
    c.steer = 0;
    c.shiftTimer = c.shiftWait = c.holdTimer = c.upsideDown = 0;
    c.gear = 1;
    while (c.gear < 8 && ((speed / RADIUS) * RATIO[c.gear] * 30) / Math.PI > 11000) c.gear++;
    c.rpm = Math.max(IDLE, ((speed / RADIUS) * RATIO[c.gear] * 30) / Math.PI);
    for (const w of c.wheels) w.spin = speed / RADIUS;
    c.s = hit.s;
    c.d = hit.d;
  }
  // On a grid of two columns behind the line, unless told otherwise.
  config.cars.forEach((_, i) => place(i, config.startAt !== undefined ? config.startAt - i * 8 : -16 - i * 8));

  function laps(c: CarState, before: number): void {
    const lap = c.lap;
    lap.time += DT;
    if (c.offTrack) lap.valid = false;
    const L = track.length;
    if (before > L * 0.75 && c.s < L * 0.25) {
      // The line was crossed inside this tick: take off the part after it.
      let moved = c.s - before + L;
      if (moved < 1e-6) moved = 1e-6;
      const late = (DT * c.s) / moved;
      if (lap.count >= 0 && lap.sector === 2) {
        lap.last = lap.time - late;
        lap.sectorTimes[2] = lap.last - lap.sectorTimes[0] - lap.sectorTimes[1];
        lap.lastValid = lap.valid;
        const best = lap.valid && (lap.best === 0 || lap.last < lap.best);
        if (best) lap.best = lap.last;
        emit({ type: 'lap', car: c.id, time: lap.last, valid: lap.valid, best });
        lap.count++;
      } else if (lap.count < 0) lap.count = 0;
      lap.time = late;
      lap.sector = 0;
      lap.valid = true;
    } else if (before < L * 0.25 && c.s > L * 0.75) {
      lap.count = Math.max(-1, lap.count - 1); // back over the line
      lap.valid = false;
      lap.sector = 0;
    } else if (lap.count >= 0 && lap.sector < 2 && c.s > (L * (lap.sector + 1)) / 3 && c.s < (L * (lap.sector + 2)) / 3) {
      lap.sectorTimes[lap.sector] = lap.sector === 0 ? lap.time : lap.time - lap.sectorTimes[0];
      emit({ type: 'sector', car: c.id, sector: lap.sector, time: lap.time });
      lap.sector++;
    }
  }

  return {
    config, track,
    get tick() { return tick; },
    get cars() { return cars; },
    weather,
    step(cmds) {
      for (let i = 0; i < cars.length; i++) {
        const c = cars[i];
        const cmd = cmds[i];
        const before = c.s;
        const reset = (cmd.buttons & ~c.lastButtons & BUTTON.reset) !== 0;
        if (reset || c.upsideDown > 2) {
          place(i, c.s, 0);
          c.lap.valid = false;
          c.lastButtons = cmd.buttons;
          emit({ type: 'reset', car: c.id });
        }
        stepCar(c, cmd, params[i], track, weather, emit);
        laps(c, before);
      }
      tick++;
    },
    drainEvents() {
      const out = events;
      events = [];
      return out;
    },
    params: (i) => params[i],
    setParams: (i, patch) => void Object.assign(params[i], cleanParams(patch)),
    place,
    snapshot: (): SimSnapshot => structuredClone({ tick, cars, weather, random }),
    restore(snap) {
      const s = structuredClone(snap);
      tick = s.tick;
      cars = s.cars;
      Object.assign(weather, s.weather);
      random = s.random;
      events = [];
    },
    hash: () => hashState(tick, cars),
  };
}

/** FNV-1a over the exact bits of every number in the state. */
function hashState(tick: number, cars: readonly CarState[]): string {
  const view = new DataView(new ArrayBuffer(8));
  let h = 0x811c9dc5;
  const word = (v: number): void => {
    for (let k = 0; k < 4; k++) h = Math.imul(h ^ ((v >>> (k * 8)) & 255), 0x01000193) >>> 0;
  };
  const add = (v: unknown): void => {
    if (typeof v === 'number') {
      view.setFloat64(0, v === 0 ? 0 : v);
      word(view.getUint32(0));
      word(view.getUint32(4));
    } else if (typeof v === 'boolean') word(v ? 1 : 0);
    else if (typeof v === 'string') for (let i = 0; i < v.length; i++) word(v.charCodeAt(i));
    else if (v && typeof v === 'object') for (const k of Object.keys(v)) add((v as Record<string, unknown>)[k]);
  };
  add(tick);
  for (const c of cars) add(c);
  return h.toString(16).padStart(8, '0');
}
