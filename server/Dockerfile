# Belay server: one image, runs as the unprivileged "node" user, keeps all state in /data.
# Build from this directory: docker build -t belay-server .

# node:24.22.1-alpine (multi-arch: amd64 and arm64)
ARG NODE_IMAGE=node:24.22.1-alpine@sha256:06d7adf3e0ef61a13f1d28682726366f97a15aa1888c934d3ecec86c33918b53

FROM ${NODE_IMAGE} AS build
WORKDIR /app
COPY package.json package-lock.json ./
# No install scripts: better-sqlite3 and the argon2 binding ship prebuilt binaries.
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm run build && npm prune --omit=dev --ignore-scripts

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production \
    BELAY_DATA_DIR=/data \
    BELAY_HOST=0.0.0.0 \
    BELAY_PORT=8080
WORKDIR /app
# su-exec: started as root by a host whose disks come owned by root (Railway), the entrypoint gives
# /data to node and runs the server as node (docker/entrypoint.sh).
RUN apk add --no-cache su-exec
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY docker/entrypoint.sh /usr/local/bin/belay-entrypoint
COPY docker/belay /usr/local/bin/belay
RUN chmod 755 /usr/local/bin/belay-entrypoint /usr/local/bin/belay \
 && mkdir -p /data && chown node:node /data && chmod 700 /data
USER node
# No VOLUME instruction: Railway refuses a Dockerfile with one. Mount /data yourself (Compose's
# belay-data volume, a Railway volume), or what the server keeps goes with the container.
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
ENTRYPOINT ["belay-entrypoint"]
CMD ["node", "dist/index.js"]

# For a host whose disks come owned by root and that can't choose which user the image starts
# as (Fly.io: docs/server.md, "Option 4: Fly.io"): start as root, and the entrypoint gives /data
# to node and runs the server as node. Built only when asked for: --target start-as-root.
FROM runtime AS start-as-root
USER root

# The image everywhere else: the server runs as node from the start.
FROM runtime
