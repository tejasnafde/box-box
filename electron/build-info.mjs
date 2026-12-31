// Runs before every packaging: writes which commit this is, and where the application looks for new
// versions. A check names a server and a key of its own in UPDATES_CONFIG; the finished application
// takes no such orders.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const beside = (name) => new URL(name, import.meta.url);
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
// The updater takes the shell's version for that of the game packed in it.
const [game, shell] = [beside('../package.json'), beside('package.json')].map((file) => json(file).version);
if (game !== shell) {
  console.error(`package.json has the version ${game} and electron/package.json has ${shell}. They have to be the same.`);
  process.exit(1);
}
const { app, releases, publicKey } = json(process.env.UPDATES_CONFIG || beside('updates.json'));
const commit = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { encoding: 'utf8' }).trim();
writeFileSync(beside('build-info.json'), JSON.stringify({ commit, updates: { app, releases, publicKey } }));
