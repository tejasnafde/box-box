import type { Tier } from '../settings.ts';

export interface Quality {
  /** Most picture lines drawn. The window is filled whatever this is. */
  lines: number;
  msaa: number;
  shadow: number;
  /** Car paint reflects the sky. */
  shiny: boolean;
  blur: boolean;
  smoke: number;
  trees: number;
  /** Metres to the far end of the view. */
  far: number;
  /** How far the resolution may drop to hold the frame rate. */
  least: number;
}

/** Light is its own picture for Intel UHD laptops: no shadow map, no blur, no reflections. */
export const QUALITY: Record<Tier, Quality> = {
  light: { lines: 720, msaa: 0, shadow: 0, shiny: false, blur: false, smoke: 40, trees: 350, far: 1100, least: 0.6 },
  balanced: { lines: 1080, msaa: 4, shadow: 1024, shiny: true, blur: true, smoke: 110, trees: 1100, far: 2000, least: 0.6 },
  full: { lines: 1800, msaa: 4, shadow: 2048, shiny: true, blur: true, smoke: 180, trees: 2000, far: 2600, least: 0.7 },
};

export function pickTier(gpu: string): Tier {
  if (/swiftshader|llvmpipe|basic render|intel.*(uhd|hd graphics|iris)/i.test(gpu)) return 'light';
  return 'balanced';
}
