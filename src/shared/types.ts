// The contracts between modules. Designed for the finished game (20 cars, replays, ghosts,
// multiplayer, weather, wear, damage). Parts marked "later" have a place here and nothing else.
//
// Axes. World: metres, y up, x and z on the ground. Car: x forward, y up, z right, origin at the
// centre of gravity. Wheels are always in the order front left, front right, rear left, rear right.

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number]; // x, y, z, w

export const TICK_RATE = 240;
export const DT = 1 / TICK_RATE;
export const MAX_CARS = 20;
export const FL = 0, FR = 1, RL = 2, RR = 3;

/** Bits in InputCmd.assists. They travel with the input, so a replay or a host sees every change. */
export const ASSIST = {
  tractionLow: 1,
  tractionFull: 2,
  abs: 4,
  steering: 8,
  autoGears: 16,
} as const;
export const ASSISTS_ALL = ASSIST.tractionFull | ASSIST.abs | ASSIST.steering | ASSIST.autoGears;

/** Bits in InputCmd.buttons. Each acts on the tick where it goes from up to down. */
export const BUTTON = { gearUp: 1, gearDown: 2, reset: 4, boost: 8, pitLimiter: 16 } as const;

/** Everything a driver, a bot, a replay or a network peer may do to a car in one tick. */
export interface InputCmd {
  /** -1 full left, 1 full right. A share of the rack's travel, or with the steering assist on, of the front tyres' grip. */
  steer: number;
  throttle: number; // 0..1
  brake: number; // 0..1
  buttons: number;
  assists: number;
}
export const neutralCmd = (): InputCmd => ({ steer: 0, throttle: 0, brake: 0, buttons: 0, assists: ASSISTS_ALL });

/** Codes, so they fit in one byte of a snapshot. */
export const SURFACE = { tarmac: 0, kerb: 1, grass: 2, gravel: 3 } as const;
export type Surface = (typeof SURFACE)[keyof typeof SURFACE];

export type Compound = 'soft' | 'medium' | 'hard' | 'intermediate' | 'wet';

export interface WheelState {
  /** rad/s, positive when rolling forward. */
  spin: number;
  /** Turned angle, for drawing only. */
  angle: number;
  /** Suspension travel from the static position, metres, positive in compression, and its rate. */
  travel: number;
  travelRate: number;
  /** Tyre load, N. */
  load: number;
  /** Tyre forces along and across the wheel, N. */
  fx: number;
  fy: number;
  slipRatio: number;
  slipAngle: number;
  /** Combined slip: 1 is the peak of the tyre, above it the tyre slides. */
  slide: number;
  /** Share of the available grip in use, 0..1. */
  use: number;
  surfaceTemp: number; // Celsius
  coreTemp: number;
  surface: Surface;
  /** Later: 0 new, 1 worn out. */
  wear: number;
}

/** Later: 0 is whole, 1 is lost. */
export interface DamageState {
  frontWing: number;
  rearWing: number;
  floor: number;
  suspension: [number, number, number, number];
}

export interface LapState {
  /** Laps completed. -1 until the start line is crossed for the first time. */
  count: number;
  /** Seconds since the last crossing. */
  time: number;
  sector: number;
  sectorTimes: [number, number, number];
  last: number;
  best: number;
  /** False once all four wheels have left the track on this lap. */
  valid: boolean;
  lastValid: boolean;
}

/** Plain data only: a snapshot is a deep copy of this. */
export interface CarState {
  id: number;
  pos: Vec3;
  vel: Vec3;
  rot: Quat;
  /** World frame, rad/s. */
  spin: Vec3;
  wheels: [WheelState, WheelState, WheelState, WheelState];
  /** -1 reverse, 0 neutral, 1 to 8. */
  gear: number;
  rpm: number;
  /** Seconds left of a gear change, and until the next may start. */
  shiftTimer: number;
  shiftWait: number;
  /** Front wheel angle, rad, positive right. */
  steer: number;
  /** What reached the engine and the brakes after the assists. */
  throttle: number;
  brake: number;
  lastButtons: number;
  /** Seconds the brake has been held at a standstill: automatic reverse. */
  holdTimer: number;
  upsideDown: number;
  /** Where the car is on the circuit: metres from the line, and metres right of the centre. */
  s: number;
  d: number;
  /** Felt acceleration in the car's axes, in g. */
  g: Vec3;
  /** Self-aligning torque at the front wheels, Nm. For rumble now, force feedback later. */
  steerTorque: number;
  offTrack: boolean;
  lap: LapState;
  compound: Compound;
  damage: DamageState;
  /** Later: energy store 0..1, and dirty air and slipstream as factors on downforce and drag. */
  battery: number;
  airDown: number;
  airDrag: number;
}

/** Later: the sim reads it, nothing changes it yet. */
export interface WeatherState {
  rain: number; // 0..1
  trackWet: number; // 0..1
  airTemp: number;
  trackTemp: number;
  wind: [number, number];
}

export type SimEvent =
  | { type: 'shift'; car: number; gear: number }
  | { type: 'lap'; car: number; time: number; valid: boolean; best: boolean }
  | { type: 'sector'; car: number; sector: number; time: number }
  | { type: 'wall'; car: number; force: number }
  | { type: 'reset'; car: number };

export interface CarEntry {
  id: number;
  /** Shown to people. Names typed by a player stay on that player's machine. */
  name: string;
  team: string;
  number: number;
  control: 'player' | 'bot' | 'remote' | 'ghost';
  params?: Partial<CarParams>;
}

export interface SimConfig {
  trackId: string;
  cars: CarEntry[];
  seed: number;
  weather?: Partial<WeatherState>;
  /** Metres from the line where the first car starts. Default: on the straight before it. */
  startAt?: number;
}

export interface SimSnapshot {
  tick: number;
  cars: CarState[];
  weather: WeatherState;
  random: number;
}

export interface Sim {
  readonly config: SimConfig;
  readonly tick: number;
  readonly cars: readonly CarState[];
  readonly weather: WeatherState;
  readonly track: Track;
  /** One tick of 1/240 s. cmds[i] drives cars[i]. */
  step(cmds: readonly InputCmd[]): void;
  /** Events since the last call. They are for sound, picture and timing: not part of the state. */
  drainEvents(): SimEvent[];
  params(car: number): Readonly<CarParams>;
  setParams(car: number, patch: Partial<CarParams>): void;
  /** Puts a car on the centre of the track, s metres from the line, at a speed in m/s. */
  place(car: number, s: number, speed?: number): void;
  snapshot(): SimSnapshot;
  restore(snap: SimSnapshot): void;
  /** Same inputs, same number, on every machine. */
  hash(): string;
}

/** A replay is the config and the inputs. A ghost is a replay with one car. */
export interface Replay {
  version: 1;
  config: SimConfig;
  /** inputs[car] as [ticks held, steer, throttle, brake, buttons, assists]. */
  inputs: [number, number, number, number, number, number][][];
  /** Changes of the car while driving: [tick, car, patch]. */
  changes: [number, number, Partial<CarParams>][];
  hash: string;
}

// Track

export interface CornerDef {
  name: string;
  /** Where the two straights would meet, metres. */
  x: number;
  z: number;
  radius: number;
  /** Length over which the curve tightens, on each side. */
  easing: number;
  /** Degrees, positive leans into the corner. */
  bank?: number;
  kerbHeight?: number;
  /** Outside of the corner, past the kerb. */
  runoff?: 'grass' | 'gravel' | 'tarmac';
}

export interface TrackDef {
  id: string;
  name: string;
  corners: CornerDef[];
  halfWidth: number;
  /** From the edge of the track to the barrier. */
  verge: number;
  /** Smooth climbs and drops: metres from the line, and metres of height. They must add up to 0. */
  climbs: { from: number; to: number; rise: number }[];
  /** Metres along the first straight, from the last corner's meeting point, to the line. */
  line: number;
}

export interface SurfaceHit {
  s: number;
  d: number;
  y: number;
  nx: number;
  ny: number;
  nz: number;
  grip: number;
  /** Rolling drag as a share of the load. */
  drag: number;
  surface: Surface;
}

export interface TrackCorner {
  def: CornerDef;
  from: number;
  apex: number;
  to: number;
  /** 1 right, -1 left. */
  side: number;
}

export interface Track {
  readonly def: TrackDef;
  readonly length: number;
  /** Number of samples. They are `step` metres apart. */
  readonly n: number;
  readonly step: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly y: Float64Array;
  /** Heading: atan2(dz, dx). */
  readonly heading: Float64Array;
  /** 1/m, positive for a right-hand curve. */
  readonly curve: Float64Array;
  readonly slope: Float64Array;
  /** Height change per metre to the right. */
  readonly tilt: Float64Array;
  /** Kerb height on each side, metres, 0 for none. */
  readonly kerbL: Float64Array;
  readonly kerbR: Float64Array;
  readonly runL: Uint8Array;
  readonly runR: Uint8Array;
  readonly corners: TrackCorner[];
  /** Surface under a point. hint is the last known s. */
  probe(x: number, z: number, hint: number, out: SurfaceHit): void;
  /** Slow search over the whole circuit. */
  locate(x: number, z: number): number;
  /** Distance of the barrier from the centre at s. */
  wall(s: number): number;
}

export interface RacingLine {
  /** Per track sample: metres right of the centre, speed in m/s, curve in 1/m. */
  readonly offset: Float64Array;
  readonly speed: Float64Array;
  readonly curve: Float64Array;
}

/** Every number the tuning panel can change. SI units unless the name says otherwise. */
export interface CarParams {
  mass: number;
  /** Share of the weight on the front wheels. */
  weightFront: number;
  cgHeight: number;
  yawInertia: number;
  // Tyres
  gripFront: number;
  gripRear: number;
  /** Grip lost per 2000 N of extra load. */
  loadSensitivity: number;
  /** Slip at the peak: degrees across, share along. */
  peakAngleFront: number;
  peakAngleRear: number;
  peakSlip: number;
  /** How quickly grip builds before the peak. 2 is soft. */
  bite: number;
  /** Grip left when the tyre slides far past the peak. */
  slideGrip: number;
  tyreHeat: number;
  tempEffect: number;
  // Air
  downforce: number; // m2
  drag: number; // m2
  /** Share of the downforce on the front. */
  aeroFront: number;
  // Suspension
  springFront: number; // N/m at the wheel
  springRear: number;
  damping: number;
  rollBarFront: number;
  rollBarRear: number;
  // Engine and drive
  power: number; // kW
  engineBrake: number; // Nm at the crank
  diffPreload: number;
  /** Locking as a share of the driving or slowing torque. */
  diffPower: number;
  diffCoast: number;
  throttleCurve: number;
  // Brakes
  brakeTorque: number; // Nm, all four wheels together
  brakeBias: number;
  // Steering
  steerLock: number; // degrees at the wheels
  steerRate: number; // degrees per second at the wheels
}
