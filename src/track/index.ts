import type { Track } from '../shared/types.ts';
import { buildTrack } from './build.ts';
import { GREY } from './grey.ts';

export { ease, KERB_WIDTH, newHit, wrapAngle } from './build.ts';
export { racingLine } from './line.ts';
export { GREY };

const DEFS = { grey: GREY };
const built = new Map<string, Track>();

export function getTrack(id: string): Track {
  let t = built.get(id);
  if (!t) {
    const def = DEFS[id as keyof typeof DEFS];
    if (!def) throw new Error(`No track called ${id}`);
    built.set(id, (t = buildTrack(def)));
  }
  return t;
}
