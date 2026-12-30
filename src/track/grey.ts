import type { TrackDef } from '../shared/types.ts';

/** The stage 1 test circuit. Clockwise, about 4 km, with one of everything. */
export const GREY: TrackDef = {
  id: 'grey',
  name: 'Grey Test Circuit',
  halfWidth: 6.5,
  verge: 13,
  line: 420,
  corners: [
    { name: 'Anchor', x: 1080, z: 0, radius: 30, easing: 22, runoff: 'tarmac' },
    { name: 'Dogleg', x: 975, z: 330, radius: 72, easing: 30, runoff: 'grass' },
    { name: 'Long Right', x: 1200, z: 650, radius: 128, easing: 70, bank: 2, runoff: 'tarmac' },
    { name: 'Hairpin', x: 420, z: 930, radius: 15, easing: 14, runoff: 'gravel', bank: 2 },
    { name: 'Uphill Left', x: 760, z: 545, radius: 52, easing: 28, runoff: 'gravel' },
    { name: 'Chicane In', x: 330, z: 442, radius: 22, easing: 14, kerbHeight: 0.075, runoff: 'grass' },
    { name: 'Chicane Out', x: 297, z: 366, radius: 24, easing: 14, kerbHeight: 0.075, runoff: 'tarmac' },
    { name: 'Bowl In', x: -230, z: 330, radius: 118, easing: 45, bank: 11, runoff: 'tarmac' },
    { name: 'Bowl Out', x: -260, z: 0, radius: 118, easing: 45, bank: 11, runoff: 'tarmac' },
  ],
  climbs: [
    { from: 960, to: 1180, rise: -4 },
    { from: 1290, to: 1560, rise: -6 },
    { from: 1880, to: 2015, rise: 9.5 }, // up to the crest before the hairpin
    { from: 2015, to: 2145, rise: -7.5 },
    { from: 2370, to: 2680, rise: 12 },
    { from: 2850, to: 3130, rise: -4 },
  ],
};
