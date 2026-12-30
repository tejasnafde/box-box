// Renders the car's sound over part of a scripted lap to a WAV and prints its level per second.
//   node dev/sound.mjs /tmp/lap.wav [seconds]
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
const [out = '/tmp/bb-lap.wav', secs = '34'] = process.argv.slice(2);
const server = await createServer({ logLevel: 'error', server: { port: 5398, strictPort: true, host: '127.0.0.1', hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/Applications/Chromium.app/Contents/MacOS/Chromium' });
try {
  const page = await browser.newPage();
  page.on('pageerror', (e) => console.log('PAGE ERROR', e.message));
  await page.route('**/blank', (r) => r.fulfill({ contentType: 'text/html', body: '<p>sound</p>' }));
  await page.goto('http://127.0.0.1:5398/blank');
  const pcm = await page.evaluate(async (seconds) => {
    const [{ createAudio }, { createSim, drive }, { racingLine }, { neutralCmd }] = await Promise.all(['/src/audio/index.ts', '/src/sim/index.ts', '/src/track/index.ts', '/src/shared/types.ts'].map((u) => import(u)));
    const ctx = new OfflineAudioContext(1, 32000 * seconds, 32000);
    const audio = createAudio(ctx);
    const sim = createSim({ trackId: 'grey', seed: 1, startAt: 500, cars: [{ id: 0, name: '', team: '', number: 1, control: 'bot' }] });
    const line = racingLine(sim.track, sim.params(0), 0.95);
    const cmd = neutralCmd();
    const step = 1 / 50;
    const log = [];
    const tick = () => {
      for (let i = 0; i < 5; i++) { drive(sim.cars[0], line, sim.track, sim.params(0), cmd); sim.step([cmd]); }
      audio.update(sim.cars[0], sim.drainEvents(), 0.6, false);
    };
    tick();
    for (let t = step; t < seconds; t += step) ctx.suspend(t).then(() => { tick(); if (Math.abs(t % 1) < step) { const c = sim.cars[0]; log.push([Math.round(Math.hypot(...c.vel) * 3.6), c.gear, Math.round(c.rpm), +c.throttle.toFixed(1), +Math.max(...c.wheels.map((w) => w.slide)).toFixed(1)]); } ctx.resume(); });
    const b = await ctx.startRendering();
    return { d: Array.from(b.getChannelData(0), (v) => Math.round(Math.max(-1, Math.min(1, v)) * 32767)), log };
  }, Number(secs));
  const d = Int16Array.from(pcm.d);
  const head = Buffer.alloc(44);
  head.write('RIFF', 0); head.writeUInt32LE(36 + d.byteLength, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22);
  head.writeUInt32LE(32000, 24); head.writeUInt32LE(64000, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(d.byteLength, 40);
  writeFileSync(out, Buffer.concat([head, Buffer.from(d.buffer)]));
  for (let s = 0; s < Number(secs); s++) {
    let e = 0, peak = 0;
    for (let i = s * 32000; i < (s + 1) * 32000; i++) { e += (d[i] / 32768) ** 2; peak = Math.max(peak, Math.abs(d[i]) / 32768); }
    console.log(String(s).padStart(3), `rms ${(10 * Math.log10(e / 32000 + 1e-12)).toFixed(1)} dB`, `peak ${peak.toFixed(2)}`, 'km/h gear rpm throttle slide', JSON.stringify(pcm.log[s]));
  }
} finally {
  await browser.close();
  await server.close();
}
process.exit(0);
