// The default car, and what the tuning panel shows for each number.
import type { CarParams } from '../shared/types.ts';

// Fixed geometry, metres. Public regulations of 2022 to 2025: wheelbase at most 3.6 m, width 2.0 m.
export const WHEELBASE = 3.6;
export const TRACK_FRONT = 0.8; // half the distance between the front contact patches
export const TRACK_REAR = 0.77;
export const RADIUS = 0.36; // 720 mm tyres
export const WHEEL_INERTIA = 1.3; // kg m2, tyre, rim and brake
export const ENGINE_INERTIA = 0.04; // kg m2 at the crank
export const HALF_LENGTH = 2.7;
export const HALF_WIDTH = 0.97;

// Engine and gearbox
export const IDLE = 4000;
export const REDLINE = 12000;
export const LIMITER = 12500;
export const PEAK_RPM = 10500; // fuel flow is capped above this, so power is flat from here on
/** Road speed in km/h at REDLINE in each gear. */
export const GEAR_SPEED = [104, 146, 188, 228, 266, 301, 332, 360] as const;
const RPM = Math.PI / 30;
/** Engine turns per wheel turn. RATIO[0] is reverse. */
export const RATIO: readonly number[] = [14, ...GEAR_SPEED.map((v) => (REDLINE * RPM * RADIUS) / (v / 3.6))];

export const DEFAULTS: Readonly<CarParams> = {
  mass: 800,
  weightFront: 0.455,
  cgHeight: 0.29,
  yawInertia: 1080,
  gripFront: 1.95,
  gripRear: 2.09,
  loadSensitivity: 0.06,
  peakAngleFront: 7.5,
  peakAngleRear: 7.5,
  peakSlip: 0.12,
  bite: 2.5,
  slideGrip: 0.88,
  tyreHeat: 1,
  tempEffect: 0.08,
  downforce: 5.4,
  drag: 1.35,
  aeroFront: 0.44,
  springFront: 190000,
  springRear: 170000,
  damping: 9000,
  rollBarFront: 60000,
  rollBarRear: 40000,
  power: 750,
  engineBrake: 90,
  diffPreload: 60,
  diffPower: 0.35,
  diffCoast: 0.45,
  throttleCurve: 0.35,
  brakeTorque: 18000,
  brakeBias: 0.57,
  steerLock: 25,
  steerRate: 360,
};

/** key, group, label, min, max, step, what it does to the feel. */
export type ParamSpec = readonly [keyof CarParams, string, string, number, number, number, string];
export const PARAM_SPECS: readonly ParamSpec[] = [
  ['gripFront', 'Tyres', 'Front grip', 1.2, 2.6, 0.01, 'More: sharper turn-in, the rear lets go sooner'],
  ['gripRear', 'Tyres', 'Rear grip', 1.2, 2.6, 0.01, 'More: calmer, pushes wide sooner'],
  ['slideGrip', 'Tyres', 'Grip in a slide', 0.5, 0.98, 0.01, 'More: slides are slower and easier to catch'],
  ['bite', 'Tyres', 'Tyre bite', 1.4, 3, 0.05, 'More: reacts to small steering'],
  ['peakAngleFront', 'Tyres', 'Front slip at the limit', 4, 14, 0.25, 'Degrees. More: softer steering'],
  ['peakAngleRear', 'Tyres', 'Rear slip at the limit', 4, 14, 0.25, 'Degrees. More: a wider, lazier slide'],
  ['peakSlip', 'Tyres', 'Wheelspin at the limit', 0.04, 0.25, 0.005, 'More: easier to hold without assists'],
  ['loadSensitivity', 'Tyres', 'Load sensitivity', 0, 0.2, 0.005, 'More: weight shifts change the balance more'],
  ['tyreHeat', 'Tyres', 'Tyre heating', 0, 3, 0.05, '0 turns heating off'],
  ['tempEffect', 'Tyres', 'Grip lost to temperature', 0, 0.4, 0.01, 'At 40 degrees off the best temperature'],
  ['downforce', 'Air', 'Downforce', 0, 8, 0.1, 'More: faster fast corners, slower straights feel'],
  ['drag', 'Air', 'Drag', 0.6, 2.5, 0.05, 'Sets the top speed'],
  ['aeroFront', 'Air', 'Downforce at the front', 0.35, 0.55, 0.005, 'More: sharper in fast corners'],
  ['mass', 'Body', 'Mass', 600, 1100, 5, 'kg with driver'],
  ['weightFront', 'Body', 'Weight at the front', 0.38, 0.55, 0.005, ''],
  ['cgHeight', 'Body', 'Centre of gravity', 0.15, 0.6, 0.01, 'Higher: more weight shift under braking'],
  ['yawInertia', 'Body', 'Resistance to turning', 500, 2000, 20, 'Less: quicker changes of direction'],
  ['springFront', 'Body', 'Front springs', 80000, 350000, 5000, 'Stiffer: flatter, harsher on kerbs'],
  ['springRear', 'Body', 'Rear springs', 80000, 350000, 5000, ''],
  ['damping', 'Body', 'Dampers', 2000, 14000, 250, 'Less: more float over the crest'],
  ['rollBarFront', 'Body', 'Front roll bar', 0, 250000, 5000, 'More: the front lets go first'],
  ['rollBarRear', 'Body', 'Rear roll bar', 0, 250000, 5000, 'More: the rear lets go first'],
  ['power', 'Engine', 'Power', 200, 1200, 10, 'kW'],
  ['throttleCurve', 'Engine', 'Soft throttle', 0, 1, 0.05, 'More: finer control at the start of the pedal'],
  ['engineBrake', 'Engine', 'Engine braking', 0, 250, 5, 'More: the rear moves when you lift'],
  ['diffPreload', 'Engine', 'Differential, always', 0, 400, 10, ''],
  ['diffPower', 'Engine', 'Differential, on power', 0, 1, 0.05, 'More: both rear wheels spin together'],
  ['diffCoast', 'Engine', 'Differential, off power', 0, 1, 0.05, 'More: steadier into the corner'],
  ['brakeTorque', 'Brakes', 'Brake force', 6000, 30000, 250, ''],
  ['brakeBias', 'Brakes', 'Brakes at the front', 0.45, 0.75, 0.005, 'Less: the rear steps out under braking'],
  ['steerLock', 'Steering', 'Steering lock', 10, 35, 0.5, 'Degrees at the front wheels'],
  ['steerRate', 'Steering', 'Steering speed', 60, 600, 10, 'Degrees per second at the front wheels'],
];

/** Numbers from a file or a saved preset: unknown keys go, values are held inside the slider's range. */
export function cleanParams(raw: unknown): Partial<CarParams> {
  const out: Partial<CarParams> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [key, , , min, max] of PARAM_SPECS) {
    const v = (raw as Record<string, unknown>)[key];
    if (typeof v === 'number' && Number.isFinite(v)) out[key] = Math.min(max, Math.max(min, v));
  }
  return out;
}
