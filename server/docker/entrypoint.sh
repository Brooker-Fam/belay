#!/bin/sh
# The Belay server image's entrypoint. The image runs as the unprivileged "node" user (uid 1000),
# and then this only starts the server. A host that mounts a new disk owned by root has to start
# the image as root instead (Railway, with RAILWAY_RUN_UID=0: docs/server.md, "Option 3:
# Railway"). Then this gives the data directory to node, and starts the server as node, so
# nothing Belay runs keeps root.
set -eu
if [ "$(id -u)" = 0 ]; then
  data="${BELAY_DATA_DIR:-/data}"
  mkdir -p "$data"
  # -h: a link in the data directory is changed itself, never what it points to.
  chown -R -h node:node "$data"
  chmod 700 "$data"
  exec su-exec node "$@"
fi
exec "$@"
