#!/bin/sh
# Starts SENTINEL in its container as an ordinary user.
# A disk that the hosting company attaches belongs to root, so it is handed over to that user first.
set -e
export DATA_DIR="${DATA_DIR:-/data}"
export UPLOAD_DIR="${UPLOAD_DIR:-/tmp/sentinel}"
if [ -z "$DATABASE_URL$TRIAL_DATABASE_URL" ] && [ "$(stat -c %d "$DATA_DIR" 2>/dev/null || stat -c %d /)" = "$(stat -c %d /)" ]; then
  if [ -n "$RENDER" ]; then
    echo "DATABASE_URL is missing. This server forgets its files whenever it sleeps, so accounts and reports need a database. The README explains it under \"Put it online\"." >&2
    exit 1
  fi
  echo "Warning: no disk is attached at $DATA_DIR, so all accounts and reports are gone when this container is replaced. Attach one there, or set DATABASE_URL." >&2
fi
# Node keeps compiled code apart for each model of processor, although it is the same for all of them.
# Hosting companies often build a container on another model than it runs on, so this one gets a name for what is there.
name_cache_for() {
  own="$NODE_COMPILE_CACHE/$(env -u NODE_COMPILE_CACHE node -p 'process.version + "-" + process.arch + "-" + v8.cachedDataVersionTag().toString(16)')-$1"
  if [ -d "$NODE_COMPILE_CACHE" ] && [ ! -e "$own" ]; then
    ln -s "$(ls "$NODE_COMPILE_CACHE" | head -n 1)" "$own" || true
  fi
}

if [ "$(id -u)" = 0 ]; then
  as_node="setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --no-new-privs"
  mkdir -p "$DATA_DIR" "$UPLOAD_DIR"
  if chown -R node:node "$DATA_DIR" "$UPLOAD_DIR" && $as_node true; then
    name_cache_for "$(id -u node)"
    export HOME=/home/node
    exec $as_node "$@"
  fi
  echo "Warning: this server does not let SENTINEL change to an ordinary user, so it goes on as root of its container." >&2
  name_cache_for 0
fi
exec "$@"
