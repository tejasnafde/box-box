import type { CarState } from '../shared/types.ts';
import { el, lapTime } from './dom.ts';

export const LIGHTS = 15;

export class Hud {
  private readonly speed = el('span', { class: 'speed' });
  private readonly gear = el('span', { class: 'gear' });
  private readonly revs = Array.from({ length: LIGHTS }, () => el('i'));
  private readonly time = el('dd', { class: 'big' });
  private readonly delta = el('dd');
  private readonly last = el('dd');
  private readonly best = el('dd');
  private readonly lapNo = el('dd');
  private readonly gas = el('i', { class: 'gas' });
  private readonly brake = el('i', { class: 'brk' });
  private readonly wheel = el('i', { class: 'st' });
  private readonly tyres = [0, 1, 2, 3].map(() => el('b'));
  private readonly stats = el('div', { class: 'hud stats' });
  private readonly note = el('div', { class: 'hud note' });
  private noteLeft = 0;
  private slowT = 0;
  private readonly shown = new Map<Node, string>();

  constructor(root: HTMLElement) {
    const rows: [string, Node][] = [['Time', this.time], ['To best', this.delta], ['Last', this.last], ['Best', this.best], ['Lap', this.lapNo]];
    this.note.setAttribute('role', 'status');
    root.append(
      el('dl', { class: 'hud laps' }, ...rows.flatMap(([k, v]) => [el('dt', {}, k), v])),
      el('div', { class: 'hud dash' }, el('div', { class: 'revs' }, ...this.revs), el('div', { class: 'row' }, this.gear, el('div', {}, this.speed, el('span', { class: 'unit' }, 'km/h')))),
      el('div', { class: 'hud pedals' }, el('div', { class: 'tyres' }, ...this.tyres), 'Steering', el('div', { class: 'bar' }, this.wheel), 'Throttle', el('div', { class: 'bar' }, this.gas), 'Brake', el('div', { class: 'bar' }, this.brake)),
      this.stats, this.note,
    );
  }

  private put(e: HTMLElement, text: string): void {
    if (this.shown.get(e) === text) return;
    this.shown.set(e, text);
    e.textContent = text;
  }

  say(text: string, seconds = 2.2): void {
    this.put(this.note, text);
    this.note.classList.add('on');
    this.noteLeft = seconds;
  }

  update(c: CarState, lights: number, delta: number | null, steer: number, gas: number, brake: number, dt: number): void {
    this.gear.textContent !== gearName(c.gear) && this.put(this.gear, gearName(c.gear));
    this.put(this.speed, String(Math.round(Math.hypot(c.vel[0], c.vel[2]) * 3.6)));
    this.revs.forEach((e, i) => { if (e.classList.contains('on') !== i < lights) e.classList.toggle('on', i < lights); });
    this.put(this.time, c.lap.count < 0 ? '-' : lapTime(c.lap.time).slice(0, -2));
    this.gas.style.transform = `scaleX(${gas.toFixed(3)})`;
    this.brake.style.transform = `scaleX(${brake.toFixed(3)})`;
    this.wheel.style.transform = `translateX(${(steer * 93).toFixed(1)}px)`;
    if (this.noteLeft > 0 && (this.noteLeft -= dt) <= 0) this.note.classList.remove('on');
    if ((this.slowT += dt) < 0.1) return;
    this.slowT = 0;
    this.put(this.delta, delta === null ? '-' : signed(delta));
    this.delta.className = delta === null ? '' : delta < 0 ? 'good' : 'bad';
    this.put(this.last, lapTime(c.lap.last) + (c.lap.last > 0 && !c.lap.lastValid ? ' off track' : ''));
    this.put(this.best, lapTime(c.lap.best));
    this.put(this.lapNo, c.lap.count < 0 ? 'Out lap' : String(c.lap.count + 1) + (c.lap.valid ? '' : ' (off track)'));
    this.tyres.forEach((e, i) => {
      const t = Math.round(c.wheels[i].surfaceTemp);
      this.put(e, String(t));
      e.style.background = t < 65 ? '#8fc3f5' : t < 120 ? '#8fdc9f' : t < 145 ? '#f3c74d' : '#ff8470';
    });
  }

  frames(text: string[] | null): void {
    this.stats.hidden = !text;
    if (!text) return;
    const key = text.join('\n');
    if (this.shown.get(this.stats) === key) return;
    this.shown.set(this.stats, key);
    this.stats.replaceChildren(el('strong', {}, text[0]), ...text.slice(1).flatMap((t) => [el('br'), t]));
  }
}

export const gearName = (g: number): string => (g < 0 ? 'R' : g === 0 ? 'N' : String(g));
export const signed = (v: number): string => `${v < 0 ? '-' : '+'}${Math.abs(v).toFixed(2)}`;
