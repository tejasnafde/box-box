// The desktop shell: one window that shows the built game from the packaged files, or from a newer
// signed bundle that the updater fetched (updater.mjs).
import { app, BrowserWindow, ipcMain, Menu, powerSaveBlocker, protocol, screen, session, shell } from 'electron';
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createUpdater } from './updater.mjs';

const here = import.meta.dirname;
const dist = app.isPackaged ? path.join(here, 'dist') : path.join(here, '..', 'dist');
const ORIGIN = 'app://game';
// For check.mjs: a small window out of reach of the real mouse and keyboard.
const checking = app.commandLine.hasSwitch('check');
if (checking && process.platform === 'darwin') app.setActivationPolicy('accessory');

// Sound must start for a player who only holds a controller.
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
// Laptops with two graphics cards: use the fast one.
app.commandLine.appendSwitch('force_high_performance_gpu');
// A covered window keeps its frames, or the game would take the pause for a slow card.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');
app.commandLine.appendSwitch('disable-pinch');

// A file:// page may not fetch its own files. This scheme acts like a web origin, and keeps the saves.
protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, codeCache: true } }]);

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.wasm': 'application/wasm',
  '.glb': 'model/gltf-binary', '.ktx2': 'image/ktx2', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.avif': 'image/avif', '.svg': 'image/svg+xml',
  '.woff2': 'font/woff2', '.ogg': 'audio/ogg', '.mp3': 'audio/mpeg',
};
// A newer game may run in this shell. blob: and wasm are for three's loaders of packed models. Nothing may reach the network.
const CSP = [
  "default-src 'self'", "script-src 'self' blob: 'wasm-unsafe-eval'", "worker-src 'self' blob:", "style-src 'self' 'unsafe-inline'", "img-src 'self' blob: data:",
  "font-src 'self' data:", "media-src 'self' blob: data:", "connect-src 'self' blob: data:", "object-src 'none'", "base-uri 'none'", "frame-src 'none'",
].join('; ');

/** Answers app://game/<path> with that file from the updater's bundle, or from dist/ in the package. */
async function serve(request) {
  const url = new URL(request.url);
  let name, file;
  try {
    name = decodeURIComponent(url.pathname);
    file = path.join(dist, name);
  } catch {
    return new Response('Bad path', { status: 400 });
  }
  if (url.host !== 'game' || !file.startsWith(dist + path.sep)) return new Response('Not found', { status: 404 });
  try {
    const body = game.files ? game.files.get(name.slice(1)) : await readFile(file);
    if (!body) throw new Error('not in the bundle');
    return new Response(body, {
      headers: {
        'Content-Type': TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': !game.files && url.pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
        'Content-Security-Policy': CSP,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    log(`missing file ${url.pathname}`);
    return new Response('Not found', { status: 404 });
  }
}

function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return {};
  }
}
const info = readJson(path.join(here, 'build-info.json'));

// One small text file a tester can send back. The run before is kept as box-box.prev.log.
let logFile = null;
let room = 1024 * 1024;
function openLog() {
  try {
    const dir = app.getPath('userData');
    mkdirSync(dir, { recursive: true });
    logFile = path.join(dir, 'box-box.log');
    if (existsSync(logFile)) renameSync(logFile, path.join(dir, 'box-box.prev.log'));
    writeFileSync(logFile, '');
  } catch {
    logFile = null; // The game matters more than its log.
  }
  log(`Electron ${process.versions.electron}, ${os.version()} ${os.release()} ${process.arch}`);
  log(`${os.cpus()[0]?.model}, ${Math.round(os.totalmem() / 2 ** 30)} GB RAM`);
}
function log(line) {
  const text = `${new Date().toISOString()} ${line}\n`;
  if (!logFile || (room -= text.length) < 0) return;
  try {
    appendFileSync(logFile, text);
  } catch {
    logFile = null;
  }
}

let win = null;
/** The updater, and the game it chose: { version, build, files }. */
let updater = null;
let game = { version: app.getVersion(), build: null, files: null };
/** Whether the first picture was drawn, or nothing better than this is to be had. */
let up = false;
/** Whether the page there is that of this game. Until then, what is heard comes from the one before. */
let there = false;
let driving = false;
let slow;
// Long enough for the slowest machine that can play. A bundle that hangs gets no more.
const HANGS = 180_000;
const LOOK_AGAIN = 15 * 60_000;
// What src/main.ts writes to the console once the first picture is drawn. A newer game in this shell has
// to go on writing it: without it the game counts as hung. To change it, raise minShell in updates.json.
const DRAWN = '[bb] drawn';

function startUpdater() {
  updater = createUpdater({
    folder: path.join(app.getPath('userData'), 'updates'),
    app: info.updates?.app,
    releases: info.updates?.releases,
    publicKey: app.isPackaged ? info.updates?.publicKey : '',
    shell: app.getVersion(),
    // The installer leaves its way out beside the game. An unpacked zip has none.
    installed: process.platform === 'win32' && existsSync(path.join(path.dirname(app.getPath('exe')), `Uninstall ${app.getName()}.exe`)),
    log,
    onWaiting: tellUpdate,
  });
  // The updater itself says no when it has asked a short while ago.
  setInterval(() => up && void updater.check(), LOOK_AGAIN);
}
const tellUpdate = () => up && win?.webContents.send('bb:update', updater.waiting?.how ?? null);
const say = (text) => win?.webContents.send('bb:say', text);

/** Shows a game from its beginning. */
function open(chosen) {
  game = chosen;
  up = there = driving = false;
  updater.pause(false);
  log(`Box Box ${game.version} (${game.build ?? info.commit ?? 'unknown'}), in the application ${app.getVersion()}`);
  clearTimeout(slow);
  slow = setTimeout(() => {
    if (!game.files) return notDrawn('it took too long');
    log('The page is ended: it took too long');
    // A page stuck in a loop would never let go of the window. Its end is heard in createWindow.
    win?.webContents.forcefullyCrashRenderer();
  }, HANGS);
  void win?.loadURL(`${ORIGIN}/index.html`);
}

/** The first picture is there: this game works. */
function drawn() {
  if (up || !there) return;
  up = true;
  clearTimeout(slow);
  log('First picture drawn');
  const instead = updater.good();
  if (instead) say(`Version ${instead} did not start. This is ${game.version}, the last one that worked.`);
  tellUpdate();
  void updater.check();
}

/** The game did not get to its first picture. False when there is no other to go back to. */
function goBack(why) {
  if (up) return false;
  log(`The game ${game.version} did not start: ${why}`);
  clearTimeout(slow);
  const other = updater.failed();
  if (other) open(other);
  return other !== null;
}
function notDrawn(why) {
  if (up || goBack(why)) return;
  // The game from the package, on a computer that cannot draw it. A newer version may be the cure.
  up = true;
  say('The game could not start its 3D picture. A newer graphics driver may help.');
  void updater.check();
}

/** The player pressed the line about the new version. It only shows in the menu. */
async function restart() {
  if (!up || driving) return;
  const how = updater.waiting?.how;
  if (how === 'reload') open(updater.choose());
  else if (how === 'page') void shell.openExternal(updater.page);
  else if (how === 'install') {
    if (await updater.install()) return app.quit();
    say('The new version could not be installed. The game will fetch it again.');
    tellUpdate();
  }
}

// Full screen or a window, kept for the next start.
const displayFile = () => path.join(app.getPath('userData'), 'display.json');
const startsFullScreen = () => !checking && app.isPackaged && readJson(displayFile()).fullscreen !== false;
const toggleFullScreen = () => win?.setFullScreen(!win.isFullScreen());

function createWindow() {
  const { size, workAreaSize, displayFrequency, scaleFactor } = screen.getPrimaryDisplay();
  log(`Display ${size.width}x${size.height} at ${displayFrequency || 'unknown'} Hz, scale ${scaleFactor}`);
  win = new BrowserWindow({
    width: Math.min(1600, Math.round(workAreaSize.width * 0.9)),
    height: Math.min(900, Math.round(workAreaSize.height * 0.9)),
    minWidth: 960, minHeight: 540, useContentSize: true, show: false, backgroundColor: '#000000',
    title: checking ? 'Box Box: automatic check, closes by itself' : 'Box Box',
    focusable: !checking,
    webPreferences: {
      preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, sandbox: true,
      webviewTag: false, spellcheck: false, backgroundThrottling: false, devTools: !app.isPackaged,
    },
  });
  const page = win.webContents;
  page.setWindowOpenHandler(() => ({ action: 'deny' }));
  for (const type of ['will-navigate', 'will-redirect', 'will-frame-navigate']) page.on(type, (event) => !event.url.startsWith(`${ORIGIN}/`) && event.preventDefault());
  page.on('will-attach-webview', (event) => event.preventDefault());
  page.on('did-navigate', () => (there = true));
  if (checking) {
    win.setIgnoreMouseEvents(true);
    win.on('page-title-updated', (event) => event.preventDefault());
  }
  page.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown' || (key.key !== 'F11' && !(key.key === 'Enter' && key.alt))) return;
    event.preventDefault();
    if (!key.isAutoRepeat) toggleFullScreen();
  });
  page.on('console-message', (event) => {
    if (event.level === 'warning' || event.level === 'error') {
      log(`page ${event.level}: ${event.message}`);
      if (event.level === 'error' && there && !up && event.message.startsWith('Uncaught')) notDrawn('it threw an error');
    } else if (event.message === DRAWN) drawn();
  });
  page.on('render-process-gone', (_event, details) => {
    log(`page process gone: ${details.reason} (${details.exitCode})`);
    if (details.reason !== 'clean-exit' && !goBack('the page stopped')) app.quit();
  });
  page.on('unresponsive', () => log('page unresponsive'));

  // A controller does not count as activity, so the display would sleep on a long run.
  let awake = null;
  const release = () => {
    if (awake !== null) powerSaveBlocker.stop(awake);
    awake = null;
  };
  win.on('focus', () => (awake ??= powerSaveBlocker.start('prevent-display-sleep')));
  win.on('blur', release);
  // macOS leaves full screen on the way out. That is not the player's choice.
  let closing = false;
  const keep = (fullscreen) => {
    if (closing || checking) return;
    try {
      writeFileSync(displayFile(), JSON.stringify({ fullscreen }));
    } catch (e) {
      log(`display choice not saved: ${e}`);
    }
  };
  app.on('before-quit', () => (closing = true));
  win.on('close', () => (closing = true));
  win.on('enter-full-screen', () => keep(true));
  win.on('leave-full-screen', () => keep(false));
  win.on('closed', () => {
    release();
    clearTimeout(slow);
    win = null;
  });
  win.once('ready-to-show', () => {
    if (checking) return win?.showInactive();
    if (startsFullScreen()) win?.setFullScreen(true);
    win?.show();
  });
  open(updater.choose());
}

// Windows needs no menu, and its shortcuts (Ctrl+W, Ctrl+R, Alt) would hit players. macOS needs one for Cmd+Q.
function setMenu() {
  if (process.platform !== 'darwin') return Menu.setApplicationMenu(null);
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role: 'appMenu' },
    { label: 'View', submenu: [{ label: 'Toggle Full Screen', accelerator: 'Ctrl+Cmd+F', click: toggleFullScreen }] },
    { label: 'Window', submenu: [{ role: 'minimize' }] },
    { label: 'Help', submenu: [{ label: 'Show log file', click: () => logFile && shell.showItemInFolder(logFile) }] },
  ]));
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (win?.isMinimized()) win.restore();
    win?.focus();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('child-process-gone', (_event, details) => log(`${details.type} process gone: ${details.reason} (${details.exitCode})`));
  void app.whenReady().then(() => {
    openLog();
    startUpdater();
    const allowed = new Set(['pointerLock', 'fullscreen', 'clipboard-sanitized-write', 'clipboard-read']);
    session.defaultSession.setPermissionRequestHandler((_page, permission, done) => done(allowed.has(permission)));
    session.defaultSession.setPermissionCheckHandler((_page, permission) => allowed.has(permission));
    protocol.handle('app', serve);
    ipcMain.on('bb:restart', () => void restart());
    // Nothing is looked for or fetched while somebody drives.
    ipcMain.on('bb:driving', (_event, on) => {
      if (!there) return;
      driving = on === true;
      updater.pause(driving);
      if (!driving && up) void updater.check();
    });
    ipcMain.on('bb:broken', () => there && notDrawn('a script is missing'));
    setMenu();
    createWindow();
    app.getGPUInfo('complete').then((gpu) => log(`GPU ${gpu.auxAttributes?.glRenderer ?? JSON.stringify(gpu.gpuDevice)}`), (error) => log(`GPU unknown: ${error}`));
  });
}
