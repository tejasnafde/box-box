// Wiring and the frame loop only.
import './ui/style.css';
import { createAudio, type Audio } from './audio/index.ts';
import { Input } from './input/index.ts';
import type { Motion } from './input/mapping.ts';
import { rumbleFor } from './input/rumble.ts';
import { Renderer, newPose, readPose } from './render/index.ts';
import { load, save } from './settings.ts';
import { DT, neutralCmd, type CarParams, type InputCmd, type SimEvent } from './shared/types.ts';
import { DEFAULTS, REDLINE, createSim, drive } from './sim/index.ts';
import { motionOf } from './sim/hands.ts';
import { getTrack, racingLine } from './track/index.ts';
import { navigate } from './ui/dom.ts';
import { Hud, LIGHTS, gearName, signed } from './ui/hud.ts';
import { Menu } from './ui/menu.ts';
import { DEVICE_NAMES, Tuning } from './ui/tuning.ts';

const canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const ui = document.querySelector<HTMLElement>('#ui')!;
const settings = load();
const track = getTrack('grey');
const PACE = 0.88;
let carParams: CarParams = { ...DEFAULTS, ...settings.car };
let line = racingLine(track, carParams, PACE);
const sim = createSim({ trackId: 'grey', seed: 1, startAt: -60, cars: [{ id: 0, name: 'You', team: '', number: 1, control: 'player', params: settings.car }] });
const renderer = new Renderer(canvas, track, line, carParams, settings.tier);
const input = new Input(canvas, {
  feel: () => settings.feel, assists: (d) => settings.assists[d], wheelMap: (id) => settings.wheels[id], mouseSteers: () => settings.mouse,
});
const hud = new Hud(ui);

let saveAt = 0;
let lineAt = 0;
function changed(): void {
  saveAt = performance.now() + 400;
  const next = { ...DEFAULTS, ...settings.car };
  if ((Object.keys(next) as (keyof CarParams)[]).some((k) => next[k] !== carParams[k])) {
    carParams = next;
    sim.setParams(0, next);
    lineAt = performance.now() + 900; // the drawn line follows once the slider rests
  }
}
function rebuild(): void {
  line = racingLine(track, carParams, PACE);
  renderer.rebuild(settings.tier, line, carParams);
}

/** The desktop application, when the game runs in it (electron/preload.cjs). */
const shell = (window as { shell?: { driving(on: boolean): void } }).shell;
let running = false;
let audio: Audio | null = null;
function start(): void {
  menu.hide();
  running = true;
  shell?.driving(true);
  last = performance.now();
  canvas.focus();
  if (!audio) {
    try {
      audio = createAudio(new AudioContext({ latencyHint: 'interactive' }));
    } catch { /* no sound device: drive in silence */ }
  }
  wake();
  // Browsers may not count a controller button as a wish for sound.
  setTimeout(() => running && audio?.ctx.state === 'suspended' && hud.say('Press any key on the keyboard for sound', 5), 1200);
}
const wake = (): void => void (audio?.ctx as AudioContext | undefined)?.resume();
for (const e of ['keydown', 'pointerdown'] as const) addEventListener(e, () => running && wake());
function pause(): void {
  running = false;
  shell?.driving(false);
  if (document.pointerLockElement) document.exitPointerLock();
  tuning.root.hidden = true;
  void (audio?.ctx as AudioContext | undefined)?.suspend();
  menu.show();
}
const showTuning = (on: boolean): void => {
  if (on) {
    if (menu.open) start();
    if (document.pointerLockElement) document.exitPointerLock();
    tuning.show(input.device);
  } else {
    tuning.root.hidden = true;
    canvas.focus();
  }
};
const tuning = new Tuning(ui, settings, changed, () => showTuning(false));
const menu = new Menu(ui, { s: settings, input, start, changed, tier: () => rebuild(), tuning: () => showTuning(true), car: () => sim.cars[0] });
addEventListener('blur', () => running && !demo && pause());
// With the mouse locked, browsers may keep the first Esc for themselves and only release the mouse.
let mouseLostAt = -Infinity;
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement || !running || !tuning.root.hidden) return;
  mouseLostAt = performance.now();
  pause();
});

// Time against the best lap, taken every 10 m.
let trace: number[] = [];
let bestTrace: number[] | null = null;
let delta: number | null = null;

const demo = new URLSearchParams(location.search).has('demo');
const prev = newPose(), next = newPose();
readPose(sim.cars[0], prev);
readPose(sim.cars[0], next);
const motion: Motion = { speed: 0, drift: 0, lockDeg: 1 };
const rumble = { weak: 0, strong: 0, left: 0, right: 0 };
const cmds: InputCmd[] = [input.cmd];
let last = performance.now();
let owed = 0;
let rumbleT = 0;
let shownDevice = input.device;
let volume = 0;
const times: number[] = [];
let work = 0;
let statsT = 0;
let lastFrame = last;
let drawn = false;

function act(): void {
  for (const a of input.actions.splice(0)) {
    if (a === 'menu') {
      if (!menu.open) pause();
      else if (performance.now() - mouseLostAt > 300) start(); // else the same Esc opened it
    } else if (a === 'tuning') showTuning(!!tuning.root.hidden);
    else if (a === 'back' && !tuning.root.hidden) showTuning(false);
    else if (a === 'back' && menu.open) start();
    else if (menu.open) navigate(menu.root, a);
    else if (!tuning.root.hidden && navigate(tuning.root, a)) continue;
    else if (a === 'camera') settings.camera = (settings.camera + 1) % 3;
    else if (a === 'line') settings.line = !settings.line;
    else if (a === 'mute') settings.muted = !settings.muted;
    else if (a === 'stats') settings.stats = !settings.stats;
    changed();
  }
}

function onEvents(events: readonly SimEvent[]): void {
  for (const e of events) {
    if (e.type === 'lap') {
      if (e.best) {
        bestTrace = trace;
        hud.say('Best lap');
      }
      trace = [];
    }
    if (e.type === 'reset') renderer.cut();
  }
}

function frame(now: number): void {
  requestAnimationFrame(frame);
  const began = performance.now();
  const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
  last = now;
  input.panelOpen = menu.open || !tuning.root.hidden;
  const c0 = sim.cars[0];
  motionOf(c0, carParams, motion);
  const cmd = input.poll(dt, motion);
  if (demo) drive(c0, line, track, carParams, cmd);
  act();
  if (input.device !== shownDevice) {
    shownDevice = input.device;
    if (running) hud.say(DEVICE_NAMES[shownDevice], 1.4);
    menu.follow(shownDevice);
  }
  if (running) {
    owed += dt;
    let steps = 0;
    while (owed >= DT) {
      owed -= DT;
      steps++;
      readPose(sim.cars[0], prev);
      if (demo) drive(sim.cars[0], line, track, carParams, cmd);
      sim.step(cmds);
      readPose(sim.cars[0], next);
      const { s, lap } = sim.cars[0];
      if (lap.count >= 0) trace[Math.floor(s / 10)] ??= lap.time;
    }
    if (steps) input.consumed();
  }
  const c = sim.cars[0];
  const events = sim.drainEvents();
  onEvents(events);
  const ref = c.lap.count >= 0 ? bestTrace?.[Math.floor(c.s / 10)] : undefined;
  const mine = trace[Math.floor(c.s / 10)];
  delta = ref !== undefined && mine !== undefined ? mine - ref : null;
  const lights = Math.round(Math.max(0, Math.min(1, (c.rpm - 9000) / (REDLINE - 200 - 9000))) * LIGHTS);
  renderer.draw(prev, next, running ? owed / DT : 1, c, running ? dt : 0, settings.camera, settings.view, settings.line, input.lookBack, {
    gear: gearName(c.gear), speed: Math.round(motion.speed * 3.6), delta: delta === null ? '' : signed(delta), lights,
  });
  if (!drawn) {
    drawn = true;
    console.info('[bb] drawn'); // the desktop application waits for this line
  }
  hud.update(c, lights, delta, cmd.steer, cmd.throttle, cmd.brake, dt);
  volume = settings.muted ? 0 : settings.volume;
  audio?.update(c, events, running ? volume : 0, settings.camera === 2);
  if (running && (rumbleT += dt) > 0.045) {
    rumbleT = 0;
    input.rumble(rumbleFor(c, rumble), settings.feel.pad.rumble);
  }

  work += performance.now() - began;
  times.push(now - lastFrame);
  lastFrame = now;
  if ((statsT += dt) > 0.5 && times.length > 4) {
    const sorted = times.slice().sort((a, b) => a - b);
    const mean = times.reduce((a, b) => a + b, 0) / times.length;
    hud.frames(settings.stats ? [`${(1000 / mean).toFixed(0)} fps`, `frame ${mean.toFixed(1)} ms, slowest ${sorted[sorted.length - 1].toFixed(1)} ms`, `our code ${(work / times.length).toFixed(1)} ms`, `${renderer.size}, ${renderer.tier}`, renderer.gpu.replace(/^ANGLE \((.*)\)$/, '$1').split(',').slice(0, 2).join(',').replace(/ Direct3D.*/, '')] : null);
    times.length = 0;
    work = statsT = 0;
  }
  if (saveAt && now > saveAt) {
    saveAt = 0;
    save(settings);
  }
  if (lineAt && now > lineAt) {
    lineAt = 0;
    line = racingLine(track, carParams, PACE);
    renderer.setLine(line, carParams);
  }
}
requestAnimationFrame(frame);
if (demo) start();
// For the checks in dev/.
Object.assign(window, { __bb: { sim, renderer, input, settings, wish: () => { const w = neutralCmd(); drive(sim.cars[0], racingLine(track, carParams, 0.72), track, carParams, w); return w; } } });
