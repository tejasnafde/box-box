// Prints the circuit's corners, and an SVG plan to the file named as argument.
import { writeFileSync } from 'node:fs';
import { getTrack } from '../src/track/index.ts';
const t = getTrack('grey');
console.log(`length ${t.length.toFixed(0)} m, ${t.n} samples`);
for (const c of t.corners) console.log(c.def.name.padEnd(12), c.side > 0 ? 'R' : 'L', c.from.toFixed(0), c.apex.toFixed(0), c.to.toFixed(0), `r ${c.def.radius}`);
let ymin = 9, ymax = -9, dy = 0;
for (let i = 0; i < t.n; i++) { ymin = Math.min(ymin, t.y[i]); ymax = Math.max(ymax, t.y[i]); dy = Math.max(dy, Math.abs(t.slope[i])); }
console.log(`height ${ymin.toFixed(1)} to ${ymax.toFixed(1)} m, steepest ${(dy * 100).toFixed(1)}%, end ${t.y[t.n - 1].toFixed(3)}`);
if (process.argv[2]) {
  let p = '';
  for (let i = 0; i < t.n; i += 4) p += `${p ? 'L' : 'M'}${t.x[i].toFixed(0)},${t.z[i].toFixed(0)}`;
  writeFileSync(process.argv[2], `<svg xmlns="http://www.w3.org/2000/svg" viewBox="-420 -60 1720 1080"><rect x="-420" y="-60" width="1720" height="1080" fill="#fff"/><path d="${p}Z" fill="none" stroke="#333" stroke-width="13"/></svg>`);
}
