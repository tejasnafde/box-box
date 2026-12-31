# The desktop application

Windows (installer and zip), macOS (Apple silicon and Intel) and Linux (AppImage, tar.gz), made with
Electron on GitHub Actions. The shell in `electron/` shows the same built game as the browser, from
`app://game/`, with no access to the network for the page.

## How it updates itself
`electron/updater.mjs` is taken from Voidstrike as it stands.
1. In the menu, never while somebody drives, the shell asks GitHub for `update.json` of the latest
   published release. A draft is not seen.
2. The file is signed with Ed25519. The application carries the public half (`electron/updates.json`) and
   refuses anything else: a wrong signature, a wrong hash, another game, an older version.
3. The game itself is one file of a few hundred kB (`.bundle`). It is fetched, checked, and offered in the
   menu: "A new version is ready. Restart to play it." This works the same on all three systems.
4. If the new game does not draw its first picture, throws or hangs, the one before comes back by itself.
5. Only when the shell has to change (`minShell` in `electron/updates.json` raised) is more needed: the
   Windows installer fetches and runs the next installer; the Mac, the zip and Linux open the download page.

The game writes `[bb] drawn` to the console after its first picture and calls `window.shell.driving(true or
false)`. A game without these two lines counts as broken and is taken back.

## Checks
`npm test` runs the updater against a small server. Every push to a branch `desktop/*` packages on all three
systems, starts the packages, drives, and lets a packaged game update itself from a test server with a
throwaway key, with tampered files among them (`electron/check.mjs`, `electron/check-update.mjs`).

## The update signing key
- Private half: login keychain of the owner's Mac, item `box-box-update-key`, account `box-box`. It is not on
  GitHub and does not need to be.
- Made once with `node electron/release.mjs key`. If it is lost, no installed copy takes an update again.

## A release
Nothing has been released. The first public one waits for the owner's word on the look and the names.
1. Raise the version in `package.json` and `electron/package.json`, both the same. Merge.
2. Run "Desktop packages" by hand with "draft" ticked. The packages land on a draft release.
3. On the owner's Mac, at the same commit:
   `gh release download v<version> -D files -p '*.bundle' -p '*-setup.exe'`, then
   `node electron/release.mjs sign files`, then `gh release upload v<version> files/update.json`.
4. The owner tries the packages and publishes the draft.

## Not signed yet
Windows warns about an unknown publisher and macOS blocks the first start (`electron/README.txt` says what to
click). Signing and notarizing the Mac app needs an Apple certificate and an API key as GitHub secrets.
There is no Windows certificate.
