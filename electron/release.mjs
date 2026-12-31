// What a release needs besides the packager. Node alone.
//   node release.mjs key                    makes the key pair, once, on the owner's Mac
//   node release.mjs bundle <dist> <file>   packs the built game into one file
//   node release.mjs sign <folder>          signs what lies in the folder: the bundle and the Windows installer
// sign takes the private key from the login keychain, or from UPDATE_SIGNING_KEY.
import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { compare, isVersion, MANIFEST, openBundle, packBundle, publicOf, readManifest, signManifest } from './updater.mjs';

const json = (name) => JSON.parse(readFileSync(new URL(name, import.meta.url), 'utf8'));
const config = json('updates.json');
const { version } = json('package.json');
const [command, ...given] = process.argv.slice(2);
const stop = (text) => {
  console.error(text);
  process.exit(1);
};
const item = `${config.app}-update-key`;
const find = ['find-generic-password', '-a', config.app, '-s', item];

/** The private key, once it is there and belongs to the public one that the applications carry. */
function signingKey() {
  let key = (process.env.UPDATE_SIGNING_KEY ?? '').trim();
  try {
    key ||= execFileSync('security', [...find, '-w'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    stop(`There is no signing key: neither ${item} in the login keychain nor UPDATE_SIGNING_KEY. See docs/DESKTOP.md.`);
  }
  let own = '';
  try {
    own = publicOf(key);
  } catch {
    stop('The signing key is not one that "node electron/release.mjs key" made.');
  }
  if (own !== config.publicKey) stop('The signing key is not the other half of publicKey in electron/updates.json. Every player would refuse this release.');
  return key;
}

const commands = {
  key() {
    let there = true;
    try {
      execFileSync('security', find, { stdio: 'ignore' });
    } catch {
      there = false;
    }
    if (config.publicKey || there) stop(`There is a key already (publicKey in updates.json, or ${item} in the keychain). With a new one, no application out there would take an update again.`);
    const pair = generateKeyPairSync('ed25519', { publicKeyEncoding: { format: 'der', type: 'spki' }, privateKeyEncoding: { format: 'der', type: 'pkcs8' } });
    // Through its input, so that the key stands neither in the list of processes nor on the screen.
    execFileSync('security', ['-i'], { input: `add-generic-password -a ${config.app} -s ${item} -w ${pair.privateKey.toString('base64')}\n`, stdio: ['pipe', 'ignore', 'inherit'] });
    const kept = execFileSync('security', [...find, '-w'], { encoding: 'utf8' }).trim();
    if (publicOf(kept) !== pair.publicKey.toString('base64')) stop('The keychain did not keep the key as it was. Delete the item and try again.');
    writeFileSync(new URL('updates.json', import.meta.url), `${JSON.stringify({ ...config, publicKey: pair.publicKey.toString('base64') }, null, 2)}\n`);
    console.log(`The private half is in the login keychain as ${item}. The public half is in electron/updates.json.`);
  },

  bundle(dist, out) {
    if (!dist || !out) stop('Give the folder of the built game and the file to write.');
    const files = readdirSync(dist, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile() && !e.name.endsWith('.map'))
      .map((e) => path.join(e.parentPath, e.name))
      .map((file) => ({ name: path.relative(dist, file).split(path.sep).join('/'), data: readFileSync(file) }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
    const packed = packBundle(files);
    openBundle(packed);
    writeFileSync(out, packed);
    console.log(`${path.basename(out)}: ${files.length} files, ${(packed.length / 2 ** 20).toFixed(1)} MB`);
  },

  sign(folder) {
    if (!folder) stop('Give the folder with the files of the release.');
    if (!isVersion(config.minShell) || compare(config.minShell, version) > 0) stop(`minShell in electron/updates.json is ${config.minShell}. It cannot be above ${version}.`);
    const key = signingKey();
    const one = (ending) => {
      const found = readdirSync(folder).filter((f) => f.endsWith(ending));
      if (found.length !== 1) stop(`The folder has to hold one file that ends in ${ending}, and it holds ${found.length}.`);
      if (!found[0].includes(version)) stop(`${found[0]} is not from version ${version}.`);
      const data = readFileSync(path.join(folder, found[0]));
      return { name: found[0], size: data.length, sha256: createHash('sha256').update(data).digest('hex') };
    };
    const commit = execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd: import.meta.dirname, encoding: 'utf8' }).trim();
    const manifest = { app: config.app, version, minShell: config.minShell, build: commit, bundle: one('.bundle'), installer: one('-setup.exe') };
    openBundle(readFileSync(path.join(folder, manifest.bundle.name)));
    const text = signManifest(manifest, key);
    readManifest(text, config.publicKey, config.app);
    writeFileSync(path.join(folder, MANIFEST), text);
    console.log(`Signed ${version}: ${manifest.bundle.name}, ${manifest.installer.name}`);
  },
};
if (!Object.hasOwn(commands, command ?? '')) stop('Say what to do: key, bundle or sign.');
commands[command](...given);
