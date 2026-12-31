// Starts the packaged app, drives it for a few seconds and fails if anything is off.
//   node check.mjs <path to the executable> [folder for the pictures and the log] [--no-gl] [-- flags for the app]
// --no-gl: for a machine that cannot draw at all. Only that the app starts, has its page and quits.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const argv = process.argv.slice(2);
const cut = argv.includes('--') ? argv.indexOf('--') : argv.length;
const given = argv.slice(0, cut);
const noGl = given.includes('--no-gl');
const [exe, shots = 'shots'] = given.filter((a) => !a.startsWith('--'));
if (!exe) throw new Error('Give the path to the packaged executable');
mkdirSync(shots, { recursive: true });
const profile = mkdtempSync(path.join(tmpdir(), 'box-box-check-'));
const wait = (ms) => new Promise((done) => setTimeout(done, ms));
const text = () => {
  try {
    return readFileSync(path.join(profile, 'box-box.log'), 'utf8');
  } catch {
    return '';
  }
};
async function until(what, ms) {
  for (const end = Date.now() + ms; Date.now() < end; await wait(250)) if (await what()) return true;
  return false;
}
let failed = 0;
const report = (name, ok, detail = '') => {
  if (!ok) failed++;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail === '' ? '' : `: ${detail}`}`);
};

let child = null;
try {
  // Playwright turns Chromium's sandbox off on Linux unless it is told not to.
  const app = await _electron.launch({ executablePath: path.resolve(exe), args: ['--mute-audio', '--check', `--user-data-dir=${profile}`, ...argv.slice(cut + 1)], chromiumSandbox: true, timeout: 90_000 });
  child = app.process();
  const exited = new Promise((done) => child.once('exit', (code) => done(code ?? 'killed')));
  await app.firstWindow();
  const ask = (code) => app.evaluate(({ BrowserWindow }, c) => BrowserWindow.getAllWindows()[0].webContents.executeJavaScript(c), code);
  const shoot = async (name) => writeFileSync(path.join(shots, `${name}.png`), Buffer.from(await app.evaluate(async ({ BrowserWindow }) => (await BrowserWindow.getAllWindows()[0].webContents.capturePage()).toPNG().toString('base64')), 'base64'));
  report('the page is the packaged one', (await ask('location.href')).startsWith('app://game/') && (await ask('document.title')) === 'Box Box');
  report('the page has no Node', (await ask('typeof require + typeof process')) === 'undefinedundefined');
  if (!noGl) {
    report('the first picture is drawn', await until(() => text().includes('First picture drawn'), 180_000));
    await wait(2000);
    await shoot('menu');
    const press = (type, code) => ask(`void dispatchEvent(new KeyboardEvent('${type}', { code: '${code}', bubbles: true, cancelable: true }))`);
    // The first button of the menu, whatever the menu looks like.
    await ask(`document.querySelector('.menu button').click()`);
    await press('keydown', 'KeyW');
    const speed = () => ask('Math.hypot(...__bb.sim.cars[0].vel) * 3.6');
    report('the car drives', await until(async () => (await speed()) > 60, 120_000), `${Math.round(await speed())} km/h`);
    await shoot('driving');
    await press('keyup', 'KeyW');
    await ask(`localStorage.setItem('probe', '1')`);
    report('saves have a place', (await ask(`localStorage.getItem('probe')`)) === '1');
    // Readback warnings come from taking the picture.
    const wrong = text().split('\n').filter((l) => /page (warning|error):|process gone|missing file/.test(l) && !/GPU stall due to ReadPixels/.test(l));
    report('no warning and no error in the log', wrong.length === 0, wrong.slice(0, 5).join('\n'));
  }
  void app.evaluate(({ app: a }) => a.quit()).catch(() => {});
  const code = await Promise.race([exited, wait(20_000).then(() => 'still running')]);
  report('it quits', code === 0, String(code));
} catch (error) {
  report('the check ran to its end', false, error.stack);
} finally {
  if (child && child.exitCode === null) child.kill('SIGKILL');
  console.log(`\n${text()}`);
  writeFileSync(path.join(shots, 'box-box.log'), text());
  rmSync(profile, { recursive: true, force: true, maxRetries: 20, retryDelay: 500 });
}
console.log(failed ? `${failed} failed` : 'all passed');
process.exit(failed ? 1 : 0);
