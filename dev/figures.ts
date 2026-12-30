// Measures the car the way a road test would. node dev/figures.ts [--laps]
import { measure } from '../src/sim/measure.ts';
const m = measure();
for (const [k, v] of Object.entries(m)) console.log(k.padEnd(22), typeof v === 'number' ? v.toFixed(2) : v);
