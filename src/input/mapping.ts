// From raw device values to steering and pedals. Pure: no DOM, so every rule has a test.
// Each device has its own numbers, and changing one never touches another.

export type Device = 'pad' | 'keys' | 'mouse' | 'wheel';

export interface Feel {
  pad: { inner: number; outer: number; centre: number; time: number; fade: number; lock: number; trigger: number; pedalCurve: number; rumble: number };
  keys: { turn: number; back: number; tap: number; fade: number; lock: number; gas: number; brake: number };
  mouse: { travel: number; centre: number; smooth: number; lock: number; gas: number; brake: number };
  wheel: { travel: number; centre: number; pedalCurve: number };
}

export const FEEL: Readonly<Feel> = {
  pad: { inner: 0.08, outer: 0.95, centre: 0.5, time: 0.14, fade: 0.5, lock: 1, trigger: 0.04, pedalCurve: 0.3, rumble: 0.8 },
  keys: { turn: 0.3, back: 0.16, tap: 0.45, fade: 0.5, lock: 1, gas: 0.22, brake: 0.16 },
  mouse: { travel: 420, centre: 0.65, smooth: 0.03, lock: 1, gas: 0.18, brake: 0.14 },
  wheel: { travel: 0.4, centre: 1, pedalCurve: 0.2 },
};

type Row = readonly [key: string, label: string, min: number, max: number, step: number, help: string];
export const FEEL_SPECS: { readonly [D in Device]: readonly Row[] } = {
  pad: [
    ['inner', 'Stick deadzone', 0, 0.3, 0.01, 'Raise it if the car wanders with the stick at rest'],
    ['outer', 'Stick full at', 0.6, 1, 0.01, 'Lower it if you never reach full steering'],
    ['centre', 'Stick near the centre', 0.1, 1, 0.05, 'Lower: finer small corrections. 1 is a straight line'],
    ['time', 'Steering time', 0, 0.5, 0.01, 'Seconds from straight to full. Lower: quicker, twitchier'],
    ['fade', 'Slower at speed', 0, 2, 0.05, 'How much longer that takes at 300 km/h'],
    ['lock', 'Lock at speed', 0.5, 2, 0.05, '1: full stick is the most the tyres can use'],
    ['trigger', 'Trigger deadzone', 0, 0.3, 0.01, ''],
    ['pedalCurve', 'Soft triggers', 0, 1, 0.05, 'More: finer control in the first half of the pull'],
    ['rumble', 'Rumble', 0, 1.5, 0.05, 'Kerbs, lock-ups and slides. 0 is off'],
  ],
  keys: [
    ['turn', 'Steering time', 0.08, 1, 0.01, 'Seconds from straight to full while a key is held'],
    ['back', 'Return time', 0.04, 0.8, 0.01, 'Seconds back to straight after letting go'],
    ['tap', 'Soft start', 0, 0.9, 0.05, 'More: a short tap steers less'],
    ['fade', 'Slower at speed', 0, 2, 0.05, 'How much longer that takes at 300 km/h'],
    ['lock', 'Lock at speed', 0.5, 2, 0.05, '1: a held key is the most the tyres can use'],
    ['gas', 'Throttle time', 0.02, 0.8, 0.02, 'Seconds to full throttle'],
    ['brake', 'Brake time', 0.02, 0.8, 0.02, 'Seconds to full brakes'],
  ],
  mouse: [
    ['travel', 'Mouse travel', 100, 1500, 10, 'Counts from straight to full. More: calmer'],
    ['centre', 'Near the centre', 0.1, 1, 0.05, 'Lower: finer small corrections'],
    ['smooth', 'Smoothing', 0, 0.2, 0.01, 'Seconds'],
    ['lock', 'Lock at speed', 0.5, 2, 0.05, '1: full travel is the most the tyres can use'],
    ['gas', 'Throttle time', 0.02, 0.8, 0.02, 'Left button or W, seconds to full'],
    ['brake', 'Brake time', 0.02, 0.8, 0.02, 'Right button or S, seconds to full'],
  ],
  wheel: [
    ['travel', 'Wheel travel used', 0.1, 1, 0.01, 'Share of the wheel\'s own range that gives full lock'],
    ['centre', 'Near the centre', 0.3, 1, 0.05, '1 is a straight line'],
    ['pedalCurve', 'Soft pedals', 0, 1, 0.05, ''],
  ],
};

export const newFeel = (): Feel => structuredClone(FEEL) as Feel;

/** Feel from a file: unknown keys go, numbers are held inside the slider's range. */
export function cleanFeel(raw: unknown): Feel {
  const out = newFeel();
  for (const device of Object.keys(FEEL_SPECS) as Device[]) {
    const from = (raw as Record<string, Record<string, unknown>> | null | undefined)?.[device];
    const to = out[device] as Record<string, number>;
    for (const [key, , min, max] of FEEL_SPECS[device]) {
      const v = from?.[key];
      if (typeof v === 'number' && Number.isFinite(v)) to[key] = clamp(v, min, max);
    }
  }
  return out;
}

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** What the mapping needs to know about the car. */
export interface Motion {
  speed: number; // m/s
  /** The way the front axle travels against the nose, rad, positive right. Large in a slide. */
  drift: number;
  lockDeg: number;
}

/**
 * Share of the steering lock that is of use now, towards `side` (1 right, -1 left). Only for driving
 * without steering help. At 300 km/h the car needs two or three degrees, so full stick must not mean
 * full lock. In a slide it opens up on the side that catches it.
 */
export function usefulLock(m: Motion, scale: number, side: number): number {
  const v = Math.max(m.speed, 6);
  const tyres = Math.max(3, 7.5 + side * m.drift * 57.3);
  return clamp(((tyres + (57.3 * 3.6 * 17) / (v * v)) * scale) / m.lockDeg, 0.05, 1);
}

/** A straight part for small moves and a cubic part for the rest. Full stays full. */
export const curve = (x: number, centre: number): number => x * (centre + (1 - centre) * x * x);

export function stick(raw: number, inner: number, outer: number, centre: number): number {
  const a = Math.abs(raw);
  if (!(a > inner)) return 0; // also NaN
  return Math.sign(raw) * curve(clamp((a - inner) / Math.max(0.05, outer - inner), 0, 1), centre);
}

export function trigger(raw: number, dead: number, soft: number): number {
  const x = clamp((raw - dead) / (0.97 - dead), 0, 1) || 0;
  return x * (1 - soft + soft * x);
}

export const approach = (now: number, to: number, step: number): number => now + clamp(to - now, -step, step);

const slower = (speed: number, fade: number): number => 1 + fade * Math.min(1.2, speed / 83);

/** Steering as a share of the useful lock, before usefulLock is applied. Returns the next value. */
export function stepKeys(now: number, dir: number, dt: number, speed: number, k: Feel['keys']): number {
  const late = slower(speed, k.fade);
  if (dir === 0) return approach(now, 0, dt / k.back);
  // Going the other way: first give up what is left of the old side, at the quicker rate.
  if (now * dir < 0) return approach(now, 0, dt / k.back);
  const soft = 1 - k.tap * (1 - Math.min(1, Math.abs(now) * 2.5));
  return approach(now, dir, (dt * soft * (1 + k.tap * 0.35)) / (k.turn * late));
}

export function stepStick(now: number, want: number, dt: number, speed: number, p: Feel['pad']): number {
  if (p.time <= 0) return want;
  return approach(now, want, dt / (p.time * slower(speed, p.fade)));
}

export const stepPedal = (now: number, held: boolean, dt: number, time: number): number => approach(now, held ? 1 : 0, dt / (held ? time : Math.min(time, 0.08)));
