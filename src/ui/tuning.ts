// Live sliders for the car, the controls and the camera, with presets that can travel as a file or text.
import type { CarParams } from '../shared/types.ts';
import { DEFAULTS, PARAM_SPECS } from '../sim/params.ts';
import { FEEL, FEEL_SPECS, newFeel, type Device } from '../input/mapping.ts';
import { VIEW_SPECS, defaults, parsePreset, type Preset, type Settings } from '../settings.ts';
import { el } from './dom.ts';

export const DEVICE_NAMES: Record<Device, string> = { pad: 'Controller', keys: 'Keyboard', mouse: 'Mouse', wheel: 'Steering wheel' };

interface Row { label: string; help: string; min: number; max: number; step: number; base: number; get(): number; set(v: number): void }

export class Tuning {
  readonly root = el('aside', { class: 'panel tuning', hidden: true });
  private readonly refreshers: (() => void)[] = [];
  private readonly say = el('div', { class: 'say' });
  private readonly list = el('select');
  private readonly name = el('input', { type: 'text', placeholder: 'Name of this preset', maxLength: 40 });
  private readonly text = el('textarea', { placeholder: 'Paste a preset here, then press Load text' });
  private readonly device = new Map<Device, HTMLDetailsElement>();
  private readonly s: Settings;
  private readonly changed: () => void;

  constructor(parent: HTMLElement, s: Settings, changed: () => void, close: () => void) {
    this.s = s;
    this.changed = changed;
    this.root.setAttribute('aria-label', 'Tuning');
    this.say.setAttribute('role', 'status');
    this.name.setAttribute('aria-label', 'Name of this preset');
    this.text.setAttribute('aria-label', 'Preset as text');
    this.list.setAttribute('aria-label', 'Saved presets');
    const button = (label: string, act: () => void): HTMLButtonElement => el('button', { type: 'button', onclick: act }, label);
    this.root.append(el('h1', {}, 'Tuning'), el('p', {}, 'Changes work at once, while you drive. T or the View button closes this.'), button('Close', close));

    const file = el('input', { type: 'file', accept: '.json,application/json', hidden: true, onchange: () => {
      const f = file.files?.[0];
      file.value = '';
      if (f) void f.text().then((t) => this.take(t));
    } });
    this.root.append(el('h2', {}, 'Presets'), this.list,
      el('div', { class: 'buttons' }, button('Use', () => this.use()), button('Delete', () => this.remove()), button('Back to default', () => this.reset())),
      this.name, el('div', { class: 'buttons' }, button('Save', () => this.save()), button('Copy text', () => void this.copy()), button('Save file', () => this.download()), button('Open file', () => file.click())),
      this.text, el('div', { class: 'buttons' }, button('Load text', () => this.take(this.text.value))), file, this.say);

    // The controls first: they are what a player changes most.
    const feel = s.feel as unknown as Record<Device, Record<string, number>>;
    for (const d of ['pad', 'keys', 'mouse', 'wheel'] as const) {
      const box = this.group(DEVICE_NAMES[d], FEEL_SPECS[d].map(([key, label, min, max, step, help]) => ({
        label, min, max, step, help, base: (FEEL[d] as Record<string, number>)[key], get: () => feel[d][key], set: (v) => void (feel[d][key] = v),
      })));
      this.device.set(d, box);
    }
    const groups = [...new Set(PARAM_SPECS.map((p) => p[1]))];
    for (const g of groups) {
      this.group(`Car: ${g.toLowerCase()}`, PARAM_SPECS.filter((p) => p[1] === g).map(([key, , label, min, max, step, help]) => ({
        label, min, max, step, help, base: DEFAULTS[key], get: () => s.car[key] ?? DEFAULTS[key],
        set: (v) => {
          if (Math.abs(v - DEFAULTS[key]) < step / 2) delete s.car[key];
          else s.car[key] = v;
        },
      })));
    }
    const base = defaults().view;
    this.group('Camera', VIEW_SPECS.map(([key, label, min, max, step, help]) => ({ label, min, max, step, help, base: base[key], get: () => s.view[key], set: (v) => void (s.view[key] = v) })));
    // After a drag the arrow keys belong to the car again.
    this.root.addEventListener('pointerup', (e) => e.target instanceof HTMLInputElement && e.target.type === 'range' && e.target.blur());
    parent.append(this.root);
    this.fill();
  }

  /** Opens the sliders of the device in use. */
  show(d: Device): void {
    this.root.hidden = false;
    for (const [k, box] of this.device) box.open = k === d;
    const first = this.device.get(d)?.querySelector('input');
    first?.focus({ preventScroll: true });
    first?.closest('details')?.scrollIntoView({ block: 'start' });
  }

  private group(title: string, rows: Row[]): HTMLDetailsElement {
    const box = el('details', {}, el('summary', {}, title));
    for (const r of rows) {
      const digits = r.step >= 1 ? 0 : r.step >= 0.1 ? 1 : r.step >= 0.01 ? 2 : 3;
      const out = el('output');
      const input = el('input', { type: 'range', min: String(r.min), max: String(r.max), step: String(r.step) });
      input.setAttribute('aria-label', `${title}: ${r.label}`);
      const row = el('div', { class: 'slide' });
      const fresh = (): void => {
        const v = r.get();
        input.value = String(v);
        out.textContent = v.toFixed(digits);
        row.classList.toggle('changed', Math.abs(v - r.base) > r.step / 2);
      };
      const set = (v: number): void => {
        r.set(v);
        fresh();
        this.changed();
      };
      input.oninput = () => set(Number(input.value));
      const undo = el('button', { type: 'button', title: `Back to ${r.base}`, onclick: () => set(r.base) }, 'reset');
      row.append(el('span', {}, r.label), el('span', { class: 'val' }, undo, out), input, ...(r.help ? [el('small', {}, r.help)] : []));
      box.append(row);
      this.refreshers.push(fresh);
      fresh();
    }
    this.root.append(box);
    return box;
  }

  private now(): Preset {
    return structuredClone({ app: 'box-box', v: 1, name: this.name.value.trim() || 'My setup', car: this.s.car, feel: this.s.feel, view: this.s.view });
  }

  private apply(p: Preset): void {
    for (const k of Object.keys(this.s.car) as (keyof CarParams)[]) delete this.s.car[k];
    Object.assign(this.s.car, p.car);
    for (const d of Object.keys(p.feel) as Device[]) Object.assign(this.s.feel[d], p.feel[d]);
    Object.assign(this.s.view, p.view);
    for (const f of this.refreshers) f();
    this.changed();
  }

  private take(text: string): void {
    try {
      const p = parsePreset(text);
      this.apply(p);
      this.keep(p);
      this.say.textContent = `Loaded ${p.name}`;
    } catch (e) {
      this.say.textContent = e instanceof Error ? e.message : 'That did not work';
    }
  }

  private keep(p: Preset): void {
    const i = this.s.presets.findIndex((x) => x.name === p.name);
    if (i >= 0) this.s.presets[i] = p;
    else this.s.presets.push(p);
    this.changed();
    this.fill(p.name);
  }

  private save(): void {
    const p = this.now();
    this.keep(p);
    this.say.textContent = `Saved ${p.name}`;
  }

  private use(): void {
    const p = this.s.presets[Number(this.list.value)];
    if (!p) return;
    this.apply(p);
    this.name.value = p.name;
    this.say.textContent = `Using ${p.name}`;
  }

  private remove(): void {
    const i = Number(this.list.value);
    if (this.list.value === '' || !this.s.presets[i]) return;
    this.say.textContent = `Deleted ${this.s.presets[i].name}`;
    this.s.presets.splice(i, 1);
    this.changed();
    this.fill();
  }

  private reset(): void {
    this.apply({ app: 'box-box', v: 1, name: '', car: {}, feel: newFeel(), view: defaults().view });
    this.say.textContent = 'Everything is back to default';
  }

  private async copy(): Promise<void> {
    this.text.value = JSON.stringify(this.now());
    try {
      await navigator.clipboard.writeText(this.text.value);
      this.say.textContent = 'Copied';
    } catch {
      this.text.select();
      this.say.textContent = 'Copy the text in the box by hand';
    }
  }

  private download(): void {
    const p = this.now();
    const url = URL.createObjectURL(new Blob([JSON.stringify(p, null, 2)], { type: 'application/json' }));
    el('a', { href: url, download: `boxbox-${p.name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.json` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    this.say.textContent = 'File saved to your downloads';
  }

  private fill(pick?: string): void {
    this.list.replaceChildren(...(this.s.presets.length ? this.s.presets.map((p, i) => el('option', { value: String(i), selected: p.name === pick }, p.name)) : [el('option', { value: '' }, 'No saved presets')]));
  }
}
