#!/bin/sh
# Puts the current production build on the owner's private Tailscale network, for driving on another
# machine. Controllers need HTTPS there. Never uses Funnel, which would be public.
#   sh dev/share.sh          build and serve
#   sh dev/share.sh stop     take it down again, and only this one entry
set -e
cd "$(dirname "$0")/.."
PORT=8445
LOCAL=5211
DIR="$HOME/.box-box-play"
stop() { [ -f "$DIR/pid" ] && kill "$(cat "$DIR/pid")" 2>/dev/null; rm -f "$DIR/pid"; true; }
if [ "$1" = stop ]; then stop; tailscale serve --https=$PORT off; exit; fi
npx vite build >/dev/null
mkdir -p "$DIR/dist"
rsync -a --delete dist/ "$DIR/dist/"
stop
nohup node node_modules/vite/bin/vite.js preview --port $LOCAL --strictPort --outDir "$DIR/dist" >"$DIR/log" 2>&1 &
echo $! >"$DIR/pid"
tailscale serve --bg --https=$PORT http://127.0.0.1:$LOCAL >/dev/null
tailscale serve status
