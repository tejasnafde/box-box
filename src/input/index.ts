// Reads keyboard, mouse, controller and steering wheel, and turns the one in use into an InputCmd.
// The last device touched is the one that drives. Nothing is ever mixed from two devices.
import { ASSIST, BUTTON, neutralCmd, type InputCmd } from '../shared/types.ts';
import { clamp, curve, stepKeys, stepPedal, stepStick, stick, trigger, usefulLock, type Device, type Feel, type Motion } from './mapping.ts';
import { choosePad, padActive, padName, readPad, readSource, type PadLike, type PadState, type Source } from './pads.ts';
import type { Rumble } from './rumble.ts';

/** What the rest of the game may be asked to do. */
export type Action = 'menu' | 'tuning' | 'camera' | 'line' | 'mute' | 'stats' | 'up' | 'down' | 'left' | 'right' | 'press' | 'back';

/** Which controls of a steering wheel do what. Filled in by the set-up steps in the menu. */
export type WheelPart = 'steer' | 'gas' | 'brake' | 'gearUp' | 'gearDown';
export type WheelMap = Partial<Record<WheelPart, Source>>;

const KEY_ACTIONS: Record<string, Action> = { Escape: 'menu', KeyP: 'menu', KeyT: 'tuning', KeyC: 'camera', KeyL: 'line', KeyM: 'mute', KeyF: 'stats' };
const DRIVE_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space', 'KeyQ', 'KeyE', 'KeyR', 'KeyV']);
const WHEEL_IDS = /wheel|g25|g27|g29|g920|g923|driving force|thrustmaster|t150|t248|t300|tmx|tx racing|fanatec|moza|simucube|simagic|cammus/i;
/** Logitech G29 order, the most common raw layout. Others are set up in the menu. */
const WHEEL_DEFAULT: WheelMap = {
  steer: { axis: 0, rest: 0, full: 1 }, gas: { axis: 2, rest: 1, full: -1 }, brake: { axis: 5, rest: 1, full: -1 },
  gearUp: { button: 4 }, gearDown: { button: 5 },
};

export interface InputDeps {
  feel(): Feel;
  assists(device: Device): number;
  wheelMap(id: string): WheelMap | undefined;
  /** The player likes to steer with the mouse. */
  mouseSteers(): boolean;
}

export class Input {
  device: Device = 'keys';
  padLabel = '';
  readonly cmd: InputCmd = neutralCmd();
  readonly actions: Action[] = [];
  lookBack = false;
  /** While a panel is open the d-pad moves through it. */
  panelOpen = false;
  /** Mouse steering, -1..1, for the marker on the screen. */
  mouseX = 0;
  /** Buttons that went down since a tick last saw them, so a short tap is never lost. */
  private queued = 0;
  private readonly held = new Set<string>();
  private readonly mouse = new Set<number>();
  private steer = 0;
  private gas = 0;
  private brake = 0;
  private padIndex: number | null = null;
  private last: Partial<PadState> = {};
  private wheelRest: number[] | null = null;
  private repeat = 0;
  /** The button that closed a panel must not also change gear: buttons wait until all are let go. */
  private letGo = false;

  private readonly deps: InputDeps;
  constructor(canvas: HTMLElement, deps: InputDeps) {
    this.deps = deps;
    const typing = (e: Event): boolean => e.target instanceof HTMLInputElement && e.target.type !== 'range' && e.target.type !== 'checkbox' || e.target instanceof HTMLTextAreaElement;
    addEventListener('keydown', (e) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      const action = KEY_ACTIONS[e.code];
      if (action && !e.repeat) this.actions.push(action);
      if (!DRIVE_KEYS.has(e.code)) return;
      // Arrows still move a slider that has the focus. The letters go on driving.
      if ((e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement || e.target instanceof HTMLElement && e.target.tagName === 'SUMMARY') && !e.code.startsWith('Key')) return;
      if (e.target instanceof HTMLButtonElement && e.code === 'Space') return;
      e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      if (e.code === 'KeyE') this.queued |= BUTTON.gearUp;
      if (e.code === 'KeyQ') this.queued |= BUTTON.gearDown;
      if (e.code === 'KeyR') this.queued |= BUTTON.reset;
      if (this.device !== 'mouse' || !/Key[WS]|Arrow(Up|Down)/.test(e.code)) this.use(this.deps.mouseSteers() && !/Key[AD]|Arrow(Left|Right)/.test(e.code) ? 'mouse' : 'keys');
    });
    addEventListener('keyup', (e) => this.held.delete(e.code));
    addEventListener('blur', () => this.release());
    document.addEventListener('visibilitychange', () => document.hidden && this.release());
    canvas.addEventListener('mousedown', (e) => {
      if (!this.deps.mouseSteers()) return;
      if (document.pointerLockElement !== canvas) void Promise.resolve(canvas.requestPointerLock()).catch(() => undefined);
      this.use('mouse');
      this.mouse.add(e.button);
    });
    addEventListener('mouseup', (e) => this.mouse.delete(e.button));
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      if (Math.abs(e.movementX) > 3) this.use('mouse');
      this.mouseX = clamp(this.mouseX + e.movementX / this.deps.feel().mouse.travel, -1, 1);
    });
  }

  private use(d: Device): void {
    if (this.device === d) return;
    this.device = d;
    this.steer = this.gas = this.brake = this.mouseX = 0;
  }

  release(): void {
    this.held.clear();
    this.mouse.clear();
    this.queued = 0;
  }

  /** Call once a frame. The result holds for every tick of the frame. */
  poll(dt: number, m: Motion): InputCmd {
    const feel = this.deps.feel();
    const cmd = this.cmd;
    let buttons = 0;
    this.lookBack = this.held.has('KeyV');
    buttons |= this.readPads(dt, m, feel);
    const k = this.held;
    const down = (...codes: string[]): boolean => codes.some((c) => k.has(c));
    if (this.device === 'keys') {
      const dir = (down('ArrowRight', 'KeyD') ? 1 : 0) - (down('ArrowLeft', 'KeyA') ? 1 : 0);
      this.steer = stepKeys(this.steer, dir, dt, m.speed, feel.keys);
      this.gas = stepPedal(this.gas, down('ArrowUp', 'KeyW'), dt, feel.keys.gas);
      this.brake = stepPedal(this.brake, down('ArrowDown', 'KeyS', 'Space'), dt, feel.keys.brake);
    } else if (this.device === 'mouse') {
      const to = Math.sign(this.mouseX) * curve(Math.abs(this.mouseX), feel.mouse.centre);
      this.steer += (to - this.steer) * (feel.mouse.smooth > 0 ? 1 - Math.exp(-dt / feel.mouse.smooth) : 1);
      this.gas = stepPedal(this.gas, this.mouse.has(0) || down('ArrowUp', 'KeyW'), dt, feel.mouse.gas);
      this.brake = stepPedal(this.brake, this.mouse.has(2) || down('ArrowDown', 'KeyS', 'Space'), dt, feel.mouse.brake);
    }
    if (down('KeyE')) buttons |= BUTTON.gearUp;
    if (down('KeyQ')) buttons |= BUTTON.gearDown;
    if (down('KeyR')) buttons |= BUTTON.reset;
    cmd.assists = this.deps.assists(this.device);
    // With steering help the wish is a share of the grip and is right as it is. Without it, or on
    // a real wheel, it is an angle.
    const scale = this.device === 'pad' ? feel.pad.lock : this.device === 'mouse' ? feel.mouse.lock : feel.keys.lock;
    const helped = (cmd.assists & ASSIST.steering) !== 0;
    cmd.steer = helped ? clamp(this.steer * scale, -1, 1) : this.device === 'wheel' ? this.steer : this.steer * usefulLock(m, scale, Math.sign(this.steer));
    cmd.throttle = this.gas;
    cmd.brake = this.brake;
    cmd.buttons = buttons | this.queued;
    return cmd;
  }

  /** The ticks of this frame have seen the buttons. */
  consumed(): void {
    this.queued = 0;
  }

  private pads(): PadLike[] {
    return [...(navigator.getGamepads?.() ?? [])].filter((p): p is Gamepad => p !== null && p.connected);
  }

  private readPads(dt: number, m: Motion, feel: Feel): number {
    const pads = this.pads();
    const read = pads.map((p) => ({ p, wheel: WHEEL_IDS.test(p.id) || this.deps.wheelMap(p.id) !== undefined }));
    const states = read.map(({ p, wheel }) => (wheel ? null : readPad(p)));
    const pick = choosePad(this.padIndex, read.flatMap(({ p, wheel }, i) => [{ index: p.index, active: wheel ? this.wheelMoved(p) : padActive(states[i]!), standard: wheel || p.mapping === 'standard' }]));
    this.padIndex = pick;
    const at = read.findIndex(({ p }) => p.index === pick);
    if (at < 0) {
      if (this.device === 'pad' || this.device === 'wheel') this.use('keys');
      return 0;
    }
    const { p, wheel } = read[at];
    this.padLabel = padName(p.id);
    if (wheel) return this.readWheel(p, feel);
    const s = states[at]!;
    if (padActive(s)) this.use('pad');
    let buttons = 0;
    const edge = (key: keyof PadState): boolean => {
      const on = s[key] === true;
      const was = this.last[key] === true;
      return on && !was;
    };
    if (edge('start')) this.actions.push('menu');
    if (edge('select')) this.actions.push('tuning');
    if (this.panelOpen) {
      this.letGo = true;
      const dirs = ['up', 'down', 'left', 'right'] as const;
      for (const d of dirs) if (edge(d)) this.actions.push(d);
      // Held left or right keeps moving a slider.
      const hold = s.left ? 'left' : s.right ? 'right' : s.up ? 'up' : s.down ? 'down' : null;
      this.repeat = hold ? this.repeat + dt : 0;
      if (hold && this.repeat > 0.4) {
        this.repeat -= 0.06;
        this.actions.push(hold);
      }
      if (edge('south')) this.actions.push('press');
      if (edge('east')) this.actions.push('back');
    } else if (this.letGo && (s.south || s.east || s.west || s.north || s.up || s.down || s.left || s.right)) {
      this.last = s;
    } else {
      this.letGo = false;
      if (edge('north') || edge('up')) this.actions.push('camera');
      if (edge('left')) this.actions.push('line');
      if (edge('right')) this.actions.push('stats');
      if (s.down) buttons |= BUTTON.reset;
      if (s.south) buttons |= BUTTON.gearUp;
      if (s.west) buttons |= BUTTON.gearDown;
      this.lookBack ||= s.east;
    }
    if (s.rb) buttons |= BUTTON.gearUp;
    if (s.lb) buttons |= BUTTON.gearDown;
    this.last = s;
    if (this.device === 'pad') {
      const f = feel.pad;
      this.steer = stepStick(this.steer, stick(s.lx, f.inner, f.outer, f.centre), dt, m.speed, f);
      this.gas = trigger(s.rt, f.trigger, f.pedalCurve);
      this.brake = trigger(s.lt, f.trigger, f.pedalCurve);
    }
    return buttons;
  }

  private wheelMoved(p: PadLike): boolean {
    if (!this.wheelRest || this.wheelRest.length !== p.axes.length) this.wheelRest = [...p.axes];
    return p.buttons.some((b) => b.pressed) || p.axes.some((a, i) => Math.abs(a - this.wheelRest![i]) > 0.15);
  }

  private readWheel(p: PadLike, feel: Feel): number {
    const map = this.deps.wheelMap(p.id) ?? WHEEL_DEFAULT;
    if (this.wheelMoved(p)) this.use('wheel');
    if (this.device !== 'wheel') return 0;
    const f = feel.wheel;
    const raw = clamp(readSource(p, map.steer) / f.travel, -1, 1);
    this.steer = Math.sign(raw) * curve(Math.abs(raw), f.centre);
    this.gas = trigger(readSource(p, map.gas), 0.02, f.pedalCurve);
    this.brake = trigger(readSource(p, map.brake), 0.02, f.pedalCurve);
    const up = readSource(p, map.gearUp) > 0.5, down = readSource(p, map.gearDown) > 0.5;
    return (up ? BUTTON.gearUp : 0) | (down ? BUTTON.gearDown : 0);
  }

  /** For the wheel set-up: resolves with the control that moved most since the call. */
  async listen(signal: AbortSignal): Promise<{ id: string; source: Source } | null> {
    const start = new Map(this.pads().map((p) => [p.index, { axes: [...p.axes], buttons: p.buttons.map((b) => b.pressed) }]));
    while (!signal.aborted) {
      await new Promise(requestAnimationFrame);
      for (const p of this.pads()) {
        const s = start.get(p.index);
        if (!s) {
          start.set(p.index, { axes: [...p.axes], buttons: p.buttons.map((b) => b.pressed) });
          continue;
        }
        const b = p.buttons.findIndex((x, i) => x.pressed && !s.buttons[i]);
        if (b >= 0) return { id: p.id, source: { button: b } };
        const a = p.axes.findIndex((x, i) => Math.abs(x - s.axes[i]) > 0.5);
        if (a >= 0) {
          const from = s.axes[a];
          const to = p.axes[a];
          // A pedal rests at one end, a wheel in the middle.
          const rest = Math.abs(from) > 0.6 ? Math.sign(from) : 0;
          return { id: p.id, source: { axis: a, rest, full: rest ? -rest : Math.sign(to - from) } };
        }
      }
    }
    return null;
  }

  rumble(r: Rumble, strength: number): void {
    if (this.device !== 'pad' || this.padIndex === null || strength <= 0) return;
    const pad = navigator.getGamepads()[this.padIndex];
    const motor = pad?.vibrationActuator as (GamepadHapticActuator & { effects?: string[] }) | null | undefined;
    if (!motor?.playEffect) return;
    const k = (v: number): number => clamp(v * strength, 0, 1);
    const triggers = motor.effects?.includes('trigger-rumble');
    const effect = { duration: 90, weakMagnitude: k(r.weak), strongMagnitude: k(r.strong), ...(triggers ? { leftTrigger: k(r.left), rightTrigger: k(r.right) } : {}) };
    motor.playEffect((triggers ? 'trigger-rumble' : 'dual-rumble') as GamepadHapticEffectType, effect).catch(() => undefined);
  }
}
