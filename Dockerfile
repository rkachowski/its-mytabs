ARG DENO_VERSION=2.9.5

# Build dist (frontend)
# The output is plain JS/CSS/assets, so build on the native build platform
# instead of under QEMU emulation (that was what made multi-arch builds extremely slow)
FROM --platform=$BUILDPLATFORM denoland/deno:debian-${DENO_VERSION} AS builder
WORKDIR /app

# vite writes ../dist and the bundle visualizer writes ../data/stats.html
RUN mkdir -p /app/data /app/dist && chown -R deno:deno /app

USER deno

# Install dependencies first so this layer is cached unless frontend/package.json changes
COPY --chown=deno:deno ./frontend/package.json ./frontend/deno.jsonc /app/frontend/
WORKDIR /app/frontend
RUN deno install

# vite.config.ts reads ../deno.jsonc (app version), the frontend imports backend/common.ts
COPY --chown=deno:deno ./deno.jsonc /app/deno.jsonc
COPY --chown=deno:deno ./backend/common.ts /app/backend/common.ts
COPY --chown=deno:deno ./frontend /app/frontend
RUN deno run build

# Main image
FROM denoland/deno:debian-${DENO_VERSION} AS release
WORKDIR /app

EXPOSE 47777

RUN mkdir -p /app/data && chown -R deno:deno /app/data

RUN apt update && \
    apt --yes --no-install-recommends install gosu && \
    rm -rf /var/lib/apt/lists/*

USER deno

COPY --chown=deno:deno ./extra /app/extra
COPY --chown=deno:deno ./backend /app/backend
COPY --chown=deno:deno ./deno.jsonc /app/deno.jsonc

COPY --chown=deno:deno --from=builder /app/dist /app/dist

# Install and cache dependencies
RUN deno install && \
    deno cache ./backend/main.ts && \
    timeout 10s deno -A main.ts || exit 0

# Switch back to root, I found that it will cause permission issues if the user does not set permissions correctly
# Use PUID / PGID to switch back to `deno` user instead
USER root

RUN chmod +x /app/extra/docker-entrypoint.sh

ENTRYPOINT ["/app/extra/docker-entrypoint.sh"]
CMD ["deno", "task", "start"]
