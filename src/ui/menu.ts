import { ASSIST, type CarState } from '../shared/types.ts';
import type { Device } from '../input/mapping.ts';
import type { Input, WheelMap, WheelPart } from '../input/index.ts';
import type { Settings } from '../settings.ts';
import { CAMERAS } from '../render/index.ts';
import { el } from './dom.ts';
import { DEVICE_NAMES } from './tuning.ts';

const CONTROLS: Record<Device, [string, string][]> = {
  pad: [['Steer', 'Left stick'], ['Throttle, brake', 'Right trigger, left trigger'], ['Gears', 'RB or A up, LB or X down'], ['Camera, look back', 'Y, hold B'], ['Back on track', 'D-pad down'], ['Racing line, frame rate', 'D-pad left, right'], ['Tuning, menu', 'View, Menu']],
  keys: [['Steer', 'Left and right arrows, or A and D'], ['Throttle, brake', 'Up and down arrows, or W and S'], ['Gears', 'E up, Q down'], ['Camera, look back', 'C, hold V'], ['Back on track', 'R'], ['Racing line, sound', 'L, M'], ['Tuning, frame rate, menu', 'T, F, Esc']],
  mouse: [['Steer', 'Move the mouse left and right'], ['Throttle, brake', 'Left and right button, or W and S'], ['Gears', 'E up, Q down'], ['Camera, look back', 'C, hold V'], ['Back on track', 'R'], ['Tuning, menu', 'T, Esc']],
  wheel: [['Steer', 'Wheel'], ['Throttle, brake', 'Pedals'], ['Gears', 'Paddles'], ['Everything else', 'Keyboard: C, R, T, Esc']],
};
const AIDS: [string, string, number][] = [['Steering help', 'Keeps the front tyres at their best and turns into a slide', ASSIST.steering], ['Brake help (ABS)', 'The wheels do not lock', ASSIST.abs], ['Automatic gears', '', ASSIST.autoGears]];

export class Menu {
  readonly root = el('div', { class: 'panel menu' });
  private readonly card = el('div', { class: 'card' });
  private setup: AbortController | null = null;
  private device: Device = 'keys';
  private readonly d: { s: Settings; input: Input; start(): void; changed(): void; tier(): void; tuning(): void; car(): CarState };

  constructor(parent: HTMLElement, d: Menu['d']) {
    this.d = d;
    this.root.append(this.card);
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-label', 'Menu');
    parent.append(this.root);
    this.draw();
  }

  get open(): boolean {
    return !this.root.hidden;
  }

  show(): void {
    this.root.hidden = false;
    this.device = this.d.input.device;
    this.draw();
  }

  hide(): void {
    this.setup?.abort();
    this.root.hidden = true;
  }

  /** The player picked up another device while the menu is open. */
  follow(d: Device): void {
    if (this.open && !this.setup && d !== this.device) {
      this.device = d;
      this.draw();
    }
  }

  private draw(): void {
    const { s, input } = this.d;
    const dev = this.device;
    const again = (): void => {
      this.d.changed();
      const i = [...this.card.querySelectorAll('button, select, input')].indexOf(document.activeElement!);
      this.draw();
      ([...this.card.querySelectorAll('button, select, input')][i] as HTMLElement | undefined)?.focus();
    };
    const pick = (label: string, on: boolean, act: () => void): HTMLButtonElement => {
      const b = el('button', { type: 'button', onclick: () => { act(); again(); } }, label);
      b.setAttribute('aria-pressed', String(on));
      return b;
    };
    const aid = s.assists[dev];
    const setTraction = (bits: number): void => void (s.assists[dev] = (aid & ~(ASSIST.tractionFull | ASSIST.tractionLow)) | bits);
    const row = (label: string, ...control: Node[]): HTMLElement => el('label', { class: 'line' }, el('span', {}, label), el('span', { class: 'set' }, ...control));
    const volume = el('input', { type: 'range', min: '0', max: '1', step: '0.05', value: String(s.volume), oninput: () => { s.volume = Number(volume.value); s.muted = false; this.d.changed(); } });
    volume.setAttribute('aria-label', 'Volume');
    const who = dev === 'pad' && input.padLabel ? `Controller (${input.padLabel})` : DEVICE_NAMES[dev];
    const main = el('button', { type: 'button', class: 'main', onclick: () => this.d.start() }, 'Drive');
    this.card.replaceChildren(
      el('h1', {}, 'Box Box'),
      el('p', {}, 'One car, one grey test circuit, as many laps as you like. Green line: full throttle. Red: brake now.'),
      el('div', { class: 'set' }, main, el('button', { type: 'button', onclick: () => this.d.tuning() }, 'Tuning'), ...(document.fullscreenEnabled ? [el('button', { type: 'button', onclick: () => void (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()).catch(() => undefined) }, 'Full screen')] : [])),
      el('div', { class: 'cols' },
        el('section', {}, el('h2', {}, who),
          ...(dev === 'keys' || dev === 'mouse' ? [el('div', { class: 'set' }, pick('Keys steer', !s.mouse, () => { s.mouse = false; this.device = 'keys'; }), pick('Mouse steers', s.mouse, () => { s.mouse = true; this.device = 'mouse'; }))] : []),
          el('table', { class: 'keys' }, el('tbody', {}, ...CONTROLS[dev].map(([a, b]) => el('tr', {}, el('td', {}, a), el('td', {}, b))))),
          el('p', {}, dev === 'pad' ? 'Touch the keyboard and this page follows. So does the car.' : 'Pick up a controller and press a button: this page follows, and so does the car.'),
          this.wheelSetup()),
        el('section', {}, el('h2', {}, `Help with the ${DEVICE_NAMES[dev].toLowerCase()}`),
          ...AIDS.map(([label, help, bit]) => {
            const r = row(label, pick('On', (aid & bit) !== 0, () => void (s.assists[dev] = aid | bit)), pick('Off', (aid & bit) === 0, () => void (s.assists[dev] = aid & ~bit)));
            r.title = help;
            return r;
          }),
          row('Traction control', pick('Full', (aid & ASSIST.tractionFull) !== 0, () => setTraction(ASSIST.tractionFull)), pick('Some', (aid & ASSIST.tractionLow) !== 0, () => setTraction(ASSIST.tractionLow)), pick('Off', !(aid & 3), () => setTraction(0))),
          row('Racing line', pick('On', s.line, () => void (s.line = true)), pick('Off', !s.line, () => void (s.line = false))),
          el('h2', {}, 'Picture and sound'),
          row('Camera', ...CAMERAS.map((c, i) => pick(['Chase', 'Above', 'Cockpit'][i] ?? c, s.camera === i, () => void (s.camera = i)))),
          row('Picture', ...(['auto', 'light', 'balanced', 'full'] as const).map((t) => pick({ auto: 'Auto', light: 'Light', balanced: 'Mid', full: 'Full' }[t], s.tier === t, () => { s.tier = t; this.d.tier(); }))),
          row('Volume', volume),
        )),
    );
    if (this.open && !this.card.contains(document.activeElement)) main.focus({ preventScroll: true });
  }

  /** Any wheel can be used: the player moves each control once when asked. */
  private wheelSetup(): HTMLElement {
    const out = el('div', {});
    const go = async (): Promise<void> => {
      const stop = (this.setup = new AbortController());
      const steps: [WheelPart, string][] = [['steer', 'Turn the wheel to the right, about a quarter turn'], ['gas', 'Press the throttle all the way'], ['brake', 'Press the brake all the way'], ['gearUp', 'Pull the paddle for a higher gear'], ['gearDown', 'Pull the paddle for a lower gear']];
      const map: WheelMap = {};
      let id = '';
      for (const [part, ask] of steps) {
        out.replaceChildren(el('p', { class: 'good' }, ask), el('button', { type: 'button', onclick: () => stop.abort() }, 'Cancel'));
        const got = await this.d.input.listen(stop.signal);
        if (!got) break;
        map[part] = got.source;
        id = got.id;
        out.replaceChildren(el('p', { class: 'good' }, 'Got it. Let go.'));
        await new Promise((r) => setTimeout(r, 900));
      }
      this.setup = null;
      if (map.gearDown) {
        this.d.s.wheels[id] = map;
        this.d.changed();
      }
      if (this.open) this.draw();
    };
    out.append(el('button', { type: 'button', onclick: () => void go() }, 'Set up a steering wheel'));
    return out;
  }
}
