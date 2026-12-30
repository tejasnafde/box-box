// Drives the built game in a real browser, takes pictures and measures frames. One browser, closed at the end.
//   npx vite build && node dev/screen.mjs <out folder> [light|balanced|full] [cap]
// "cap" keeps the display's own frame limit. Needs a Chromium: set CHROMIUM if it is not in /Applications.
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';

const [out = '/tmp/bb-shots', tier = 'balanced', cap = ''] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
const server = await preview({ logLevel: 'error', preview: { port: 5397, strictPort: true, host: '127.0.0.1' } });
const args = ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio', '--autoplay-policy=no-user-gesture-required'];
if (!cap) args.push('--disable-gpu-vsync', '--disable-frame-rate-limit');
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/Applications/Chromium.app/Contents/MacOS/Chromium', args });
const size = (process.env.SIZE ?? '1920x1080').split('x').map(Number);
let bad = 0;
try {
  const page = await browser.newPage({ viewport: { width: size[0], height: size[1] }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => { bad++; console.log('PAGE ERROR', e.message.slice(0, 400)); });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') { bad++; console.log(m.type(), m.text().slice(0, 500)); } });
  await page.addInitScript((t) => localStorage.setItem('boxbox.settings', JSON.stringify({ tier: t })), tier);
  const t0 = Date.now();
  await page.goto('http://127.0.0.1:5397/' + (process.env.MENU ? '' : '?demo'));
  await page.waitForFunction(() => window.__bb, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  console.log('ready after', Date.now() - t0 - 1500, 'ms;', await page.evaluate(() => window.__bb.renderer.gpu));
  await page.evaluate(() => { window.__bb.renderer.govern = false; });
  if (process.env.MENU) await page.screenshot({ path: `${out}/menu.png` });
  else {
    const probe = (ms) => page.evaluate((ms) => new Promise((done) => {
      const t = [];
      const s = performance.now();
      const f = (n) => { t.push(n); if (n - s < ms) requestAnimationFrame(f); else {
        const d = t.slice(1).map((x, i) => x - t[i]).sort((a, b) => a - b);
        const q = (p) => +d[Math.min(d.length - 1, Math.floor(d.length * p))].toFixed(2);
        const i = window.__bb.renderer.gl.info;
        done({ fps: +(1000 * d.length / (t.at(-1) - t[0])).toFixed(0), median: q(0.5), p95: q(0.95), p99: q(0.99), worst: q(1), draws: i.render.calls, triangles: i.render.triangles, size: window.__bb.renderer.size });
      } };
      requestAnimationFrame(f);
    }), ms);
    const places = (process.env.AT ?? '4,14,22,33,45,60').split(',').map(Number);
    let was = 0;
    for (const [i, at] of places.entries()) {
      await page.waitForTimeout(Math.max(0, (at - was) * 1000 - (i ? 1500 : 0)));
      was = at;
      await page.evaluate((c) => { window.__bb.settings.camera = c; }, process.env.CAM ? Number(process.env.CAM) : i % 3);
      await page.waitForTimeout(300);
      await page.screenshot({ path: `${out}/${tier}-${at}.png` });
      console.log(at, 's', JSON.stringify(await probe(1200)));
    }
  }
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(bad ? 1 : 0);
