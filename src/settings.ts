// What the player chose, kept in the browser, and presets that can move between machines.
import { ASSIST, ASSISTS_ALL, type CarParams } from './shared/types.ts';
import { cleanParams } from './sim/params.ts';
import { cleanFeel, newFeel, type Device, type Feel } from './input/mapping.ts';
import type { WheelMap } from './input/index.ts';

export type Tier = 'light' | 'balanced' | 'full';
export interface View { fov: number; distance: number; shake: number; blur: number }
export const VIEW_SPECS: readonly (readonly [keyof View, string, number, number, number, string])[] = [
  ['fov', 'Field of view', 45, 100, 1, 'Wider feels faster'],
  ['distance', 'Camera distance', 3.5, 9, 0.1, 'Metres, chase view'],
  ['shake', 'Shake', 0, 2, 0.05, ''],
  ['blur', 'Speed blur', 0, 1.5, 0.05, 'Not on the light picture'],
];
const VIEW: View = { fov: 64, distance: 5.4, shake: 1, blur: 0.6 };

export interface Settings {
  tier: 'auto' | Tier;
  camera: number;
  volume: number;
  muted: boolean;
  line: boolean;
  stats: boolean;
  mouse: boolean;
  assists: Record<Device, number>;
  car: Partial<CarParams>;
  feel: Feel;
  view: View;
  wheels: Record<string, WheelMap>;
  presets: Preset[];
}

/** A preset is also the file that is exported. */
export interface Preset { app: 'box-box'; v: 1; name: string; car: Partial<CarParams>; feel: Feel; view: View }

const KEY = 'boxbox.settings';

export const defaults = (): Settings => ({
  tier: 'auto', camera: 0, volume: 0.6, muted: false, line: true, stats: true, mouse: false,
  assists: { pad: ASSISTS_ALL, keys: ASSISTS_ALL, mouse: ASSISTS_ALL, wheel: ASSISTS_ALL & ~ASSIST.steering },
  car: {}, feel: newFeel(), view: { ...VIEW }, wheels: {}, presets: [],
});

export function cleanView(raw: unknown): View {
  const out = { ...VIEW };
  for (const [k, , min, max] of VIEW_SPECS) {
    const v = (raw as Record<string, unknown> | null | undefined)?.[k];
    if (typeof v === 'number' && Number.isFinite(v)) out[k] = Math.min(max, Math.max(min, v));
  }
  return out;
}

export function readPreset(raw: unknown): Preset {
  const r = raw as Record<string, unknown> | null;
  if (!r || typeof r !== 'object' || r.app !== 'box-box') throw new Error('This is not a Box Box preset');
  return { app: 'box-box', v: 1, name: String(r.name ?? 'Imported').slice(0, 40), car: cleanParams(r.car), feel: cleanFeel(r.feel), view: cleanView(r.view) };
}

export function parsePreset(text: string): Preset {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('This text is not a preset');
  }
  return readPreset(raw);
}

export function load(): Settings {
  const s = defaults();
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Settings>;
    for (const k of ['volume', 'camera'] as const) if (typeof raw[k] === 'number' && Number.isFinite(raw[k])) s[k] = raw[k];
    for (const k of ['muted', 'line', 'stats', 'mouse'] as const) if (typeof raw[k] === 'boolean') s[k] = raw[k];
    if (raw.tier === 'light' || raw.tier === 'balanced' || raw.tier === 'full') s.tier = raw.tier;
    for (const d of Object.keys(s.assists) as Device[]) if (typeof raw.assists?.[d] === 'number') s.assists[d] = raw.assists[d] & 31;
    s.car = cleanParams(raw.car);
    s.feel = cleanFeel(raw.feel);
    s.view = cleanView(raw.view);
    if (raw.wheels && typeof raw.wheels === 'object') s.wheels = raw.wheels;
    if (Array.isArray(raw.presets)) s.presets = raw.presets.flatMap((p) => { try { return [readPreset(p)]; } catch { return []; } });
  } catch { /* a damaged save starts fresh */ }
  return s;
}

export function save(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch { /* private windows may refuse: the game still runs */ }
}
