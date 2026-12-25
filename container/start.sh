#!/bin/sh
# Starts SENTINEL in its container as an ordinary user.
# A disk that the hosting company attaches belongs to root, so it is handed over to that user first.
set -e
export DATA_DIR="${DATA_DIR:-${RAILWAY_VOLUME_MOUNT_PATH:-/data}}"
export UPLOAD_DIR="${UPLOAD_DIR:-/tmp/sentinel}"
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$DATA_DIR" "$UPLOAD_DIR"
  chown -R node:node "$DATA_DIR" "$UPLOAD_DIR"
  export HOME=/home/node
  exec setpriv --reuid=node --regid=node --init-groups --inh-caps=-all --no-new-privs "$@"
fi
exec "$@"
