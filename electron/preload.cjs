// The shell's side of the page: the line about a new version, in the menu only, and what the shell has
// to say. Drawn here and not by the game, so that every version of the game can be updated.
const { contextBridge, ipcRenderer } = require('electron');

let how = null;
let driving = false;
let offer = null;
let line = null;
const TEXT = {
  reload: 'A new version is ready. Restart to play it.',
  install: 'A new version is ready. Restart to install it.',
  page: 'A new version is out. Open the page to download it.',
};
const LOOK = 'position:fixed;z-index:9999;padding:10px 16px;border:0;background:#f5f5f0;color:#111;font:600 15px/1.4 system-ui,sans-serif;';

function show() {
  offer?.remove();
  offer = null;
  if (!how || driving) return;
  offer = document.createElement('button');
  offer.id = 'shell-update';
  offer.type = 'button';
  offer.textContent = TEXT[how];
  offer.style.cssText = `${LOOK}right:24px;top:24px;cursor:pointer`;
  offer.addEventListener('click', () => ipcRenderer.send('bb:restart'));
  document.body.append(offer);
}

contextBridge.exposeInMainWorld('shell', {
  /** The game says when somebody starts and stops driving. */
  driving: (on) => {
    driving = on === true;
    ipcRenderer.send('bb:driving', driving);
    show();
  },
});
ipcRenderer.on('bb:update', (_event, to) => {
  how = to;
  show();
});
ipcRenderer.on('bb:say', (_event, text) => {
  line?.remove();
  const mine = (line = document.createElement('div'));
  mine.id = 'shell-say';
  mine.setAttribute('role', 'status');
  mine.textContent = text;
  mine.style.cssText = `${LOOK}left:50%;bottom:72px;transform:translateX(-50%);pointer-events:none`;
  document.body.append(mine);
  setTimeout(() => mine.remove(), 10_000);
});

// A script that cannot be fetched. What a script throws, the shell reads off the console.
window.addEventListener('error', (event) => event.target?.tagName === 'SCRIPT' && ipcRenderer.send('bb:broken'), true);
window.addEventListener('DOMContentLoaded', () => !document.getElementById('view') && ipcRenderer.send('bb:broken'));
