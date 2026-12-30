// Plays the built game through its real inputs: key events, then a pretend controller, then back.
//   npx vite build && node dev/hands.mjs [out folder]
import { mkdirSync } from 'node:fs';
import { chromium } from 'playwright-core';
import { preview } from 'vite';
const out = process.argv[2] ?? '/tmp/bb-shots';
mkdirSync(out, { recursive: true });
const server = await preview({ logLevel: 'error', preview: { port: 5397, strictPort: true, host: '127.0.0.1' } });
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM ?? '/Applications/Chromium.app/Contents/MacOS/Chromium', args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--mute-audio'] });
let bad = 0;
const check = (name, ok, more = '') => { console.log(ok ? 'ok  ' : 'FAIL', name, more); if (!ok) bad++; };
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  page.on('pageerror', (e) => check('no page error', false, e.message));
  page.on('console', (m) => m.type() === 'error' && check('no console error', false, m.text().slice(0, 300)));
  await page.addInitScript(() => {
    window.__pad = null;
    window.__rumbles = [];
    navigator.getGamepads = () => (window.__pad ? [window.__pad] : []);
    window.__plug = () => {
      window.__pad = { id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 02fd)', index: 0, connected: true, mapping: 'standard', axes: [0, 0, 0, 0], buttons: Array.from({ length: 17 }, () => ({ pressed: false, value: 0 })), vibrationActuator: { effects: ['dual-rumble', 'trigger-rumble'], playEffect: async (kind, e) => void window.__rumbles.push({ kind, ...e }) } };
    };
    window.__set = (i, v) => { window.__pad.buttons[i] = { pressed: v > 0.12, value: v }; };
  });
  await page.goto('http://127.0.0.1:5397/');
  await page.waitForFunction(() => window.__bb);
  await page.waitForTimeout(800);
  await page.keyboard.press('Enter');
  check('Enter starts', await page.evaluate(() => document.querySelector('.menu').hidden));

  // Fingers on keys: they decide 12 times a second.
  const drive = (kind, seconds) => page.evaluate(({ kind, seconds }) => new Promise((done) => {
    const { __bb: g } = window;
    const down = new Set();
    const key = (code, on) => { if (down.has(code) === on) return; on ? down.add(code) : down.delete(code); dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true, cancelable: true })); };
    const laps = [], hits = [];
    const start = performance.now();
    let top = 0, off = 0, lastLap = g.sim.cars[0].lap.count;
    const timer = setInterval(() => {
      const c = g.sim.cars[0], w = g.wish(), steer = g.input.cmd.steer;
      top = Math.max(top, Math.hypot(...c.vel) * 3.6);
      if (c.offTrack) off++;
      if (Math.abs(c.d) > 16.5) hits.push(Math.round(c.s));
      if (c.lap.count !== lastLap) { if (c.lap.last > 0) laps.push(+c.lap.last.toFixed(2)); lastLap = c.lap.count; }
      if (kind === 'keys') {
        const gap = w.steer - steer;
        const dir = Math.abs(w.steer) < 0.07 ? 0 : gap > 0.1 ? 1 : gap < -0.1 ? -1 : 0;
        key('ArrowRight', dir > 0 && w.steer > -0.2); key('ArrowLeft', dir < 0 && w.steer < 0.2);
        key('ArrowUp', w.throttle > 0.3); key('ArrowDown', w.brake > 0.12);
      } else if (kind === 'mouse') {
        let lo = 0, hi = 1; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; (m * (0.65 + 0.35 * m * m) < Math.abs(w.steer) ? (lo = m) : (hi = m)); }
        const move = Math.round(Math.max(-90, Math.min(90, (Math.sign(w.steer) * lo - g.input.mouseX) * 420)));
        if (move) dispatchEvent(new MouseEvent('mousemove', { movementX: move }));
        const view = document.querySelector('#view');
        for (const [b, on] of [[0, w.throttle > 0.3], [2, w.brake > 0.12]]) (on ? view : window).dispatchEvent(new MouseEvent(on ? 'mousedown' : 'mouseup', { button: b, bubbles: true }));
      } else {
        const p = window.__pad;
        // Turn the wished steering back into a thumb position.
        let lo = 0, hi = 1; for (let i = 0; i < 12; i++) { const m = (lo + hi) / 2; (m * (0.5 + 0.5 * m * m) < Math.abs(w.steer) ? (lo = m) : (hi = m)); }
        p.axes[0] = Math.sign(w.steer) * (0.08 + lo * 0.87);
        window.__set(7, w.throttle); window.__set(6, w.brake);
      }
      if (performance.now() - start > seconds * 1000) { clearInterval(timer); for (const k of [...down]) key(k, false); done({ laps, top: Math.round(top), offTicks: off, walls: hits.slice(0, 5), device: g.input.device, s: Math.round(c.s) }); }
    }, kind === 'keys' ? 80 : 33);
  }), { kind, seconds });

  const k = await drive('keys', Number(process.env.SECONDS ?? 95));
  check('keyboard laps without a wall', k.laps.length >= 1 && k.walls.length === 0, JSON.stringify(k));
  await page.screenshot({ path: `${out}/keys.png` });
  // Mouse: real pointer lock, then movement a hand could make.
  const menuOpen = () => page.waitForFunction(() => !document.querySelector('.menu').hidden, null, { timeout: 3000 });
  await page.keyboard.press('Escape');
  await menuOpen();
  await page.evaluate(() => [...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Mouse steers').click());
  await page.evaluate(() => { window.__bb.sim.place(0, 4300, 30); document.querySelector('.menu button.main').click(); });
  await page.mouse.move(700, 450);
  await page.mouse.down();
  await page.waitForTimeout(500);
  const held = await page.evaluate(() => ({ lock: document.pointerLockElement?.id, device: window.__bb.input.device, gas: window.__bb.input.cmd.throttle }));
  await page.mouse.up();
  check('left button locks the mouse and is the throttle', held.lock === 'view' && held.device === 'mouse' && held.gas > 0.9, JSON.stringify(held));
  const m = await drive('mouse', 95);
  check('mouse laps without a wall', m.device === 'mouse' && m.laps.length >= 1 && m.walls.length === 0, JSON.stringify(m));
  await page.screenshot({ path: `${out}/mouse.png` });
  await page.evaluate(() => document.exitPointerLock());
  check('losing the mouse opens the menu', await menuOpen().then(() => true, () => false));
  await page.waitForTimeout(400);
  await page.evaluate(() => [...document.querySelectorAll('.menu button')].find((b) => b.textContent === 'Keys steer').click());
  await page.evaluate(() => { window.__bb.sim.place(0, 4300, 30); document.querySelector('.menu button.main').click(); });

  await page.evaluate(() => window.__plug());
  const p = await drive('pad', Number(process.env.SECONDS ?? 95));
  check('controller takes over and laps without a wall', p.device === 'pad' && p.laps.length >= 1 && p.walls.length === 0, JSON.stringify(p));
  // Controller only: menu and back with the A button, which must not shift as well.
  const tap = async (i) => { await page.evaluate((i) => window.__set(i, 1), i); await page.waitForTimeout(90); await page.evaluate((i) => window.__set(i, 0), i); await page.waitForTimeout(90); };
  await page.evaluate(() => { window.__set(7, 0); window.__pad.axes[0] = 0; window.__bb.sim.place(0, 100, 0); });
  await tap(9);
  await tap(0);
  check('A on Drive starts without a gear change', await page.evaluate(() => document.querySelector('.menu').hidden && window.__bb.sim.cars[0].gear === 1));
  const half = await page.evaluate(async () => { window.__pad.axes[0] = 0; window.__set(6, 0); window.__set(7, 0.5); await new Promise((r) => setTimeout(r, 200)); return window.__bb.input.cmd.throttle; });
  check('half trigger is part throttle', half > 0.25 && half < 0.6, half.toFixed(2));
  const r = await page.evaluate(() => ({ n: window.__rumbles.length, kinds: [...new Set(window.__rumbles.map((x) => x.kind))], strong: Math.max(...window.__rumbles.map((x) => x.strongMagnitude)), quiet: window.__rumbles.filter((x) => x.strongMagnitude + x.weakMagnitude === 0).length }));
  check('rumble on kerbs, still elsewhere', r.strong > 0.1 && r.quiet > 0, JSON.stringify(r));

  // The tuning panel with the controller alone.
  await tap(8);
  check('View opens tuning', await page.evaluate(() => !document.querySelector('.tuning').hidden && [...document.querySelectorAll('.tuning details')].find((d) => d.open)?.querySelector('summary').textContent === 'Controller'));
  await page.evaluate(() => document.querySelector('.tuning details[open] input').focus());
  const before = await page.evaluate(() => window.__bb.settings.feel.pad.inner);
  await tap(15);
  check('d-pad moves a slider', await page.evaluate((b) => Math.abs(window.__bb.settings.feel.pad.inner - b - 0.01) < 1e-9, before));
  check('keyboard numbers did not move', await page.evaluate(() => window.__bb.settings.feel.keys.turn === 0.3));
  await page.screenshot({ path: `${out}/tuning.png` });
  await page.evaluate(() => { const t = document.querySelector('.tuning textarea'); t.value = JSON.stringify({ app: 'box-box', v: 1, name: 'From the PC', car: { gripRear: 2.2 }, feel: { pad: { centre: 0.7 } }, view: {} }); [...document.querySelectorAll('.tuning button')].find((b) => b.textContent === 'Load text').click(); });
  check('a pasted preset reaches the car', await page.evaluate(() => window.__bb.sim.params(0).gripRear === 2.2 && window.__bb.settings.feel.pad.centre === 0.7 && window.__bb.settings.presets[0].name === 'From the PC'));
  await page.evaluate(() => { window.__set(7, 0); document.querySelector('.tuning details[open] input').focus(); });
  await page.keyboard.down('w');
  await page.waitForTimeout(350);
  check('W still drives while a slider has the focus', await page.evaluate(() => window.__bb.input.device === 'keys' && window.__bb.input.cmd.throttle > 0.5));
  await page.keyboard.up('w');
  await tap(1);
  await page.waitForTimeout(100);
  await page.keyboard.press('ArrowUp');
  check('a key brings the keyboard back', await page.evaluate(() => window.__bb.input.device === 'keys'));
  await page.waitForTimeout(700);
  await page.reload();
  await page.waitForFunction(() => window.__bb);
  check('choices survive a reload', await page.evaluate(() => window.__bb.sim.params(0).gripRear === 2.2));
} finally {
  await browser.close();
  await new Promise((r) => server.httpServer.close(r));
}
process.exit(bad ? 1 : 0);
