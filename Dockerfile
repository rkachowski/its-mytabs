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

# PowerTab (.ptb) converter, built from Power Tab Editor's format library (GPL-3.0)
# See tools/ptb2gp/ptb2gp.cpp. Trixie matches the release image, so the runtime libs below line up.
FROM debian:trixie-slim AS ptb2gp
ARG PTE_COMMIT=b049d161853ac023881da16af8c9fb77de1b21c0
RUN apt-get update && \
    DEBIAN_FRONTEND=noninteractive apt-get install --yes --no-install-recommends \
        git ca-certificates cmake ninja-build g++ python3 \
        qt6-base-dev qt6-tools-dev qt6-tools-dev-tools qt6-l10n-tools libgl-dev \
        libboost-dev libboost-date-time-dev libboost-iostreams-dev nlohmann-json3-dev \
        libasound2-dev librtmidi-dev libpugixml-dev libminizip-dev && \
    rm -rf /var/lib/apt/lists/*
RUN git init -q /src && cd /src && \
    git fetch -q --depth 1 https://github.com/powertab/powertabeditor "$PTE_COMMIT" && \
    git checkout -q FETCH_HEAD
# Build Power Tab Editor's libraries first (slow, rarely changes), then the small tool
COPY ./tools/ptb2gp/fix-staff-index.py /tmp/fix-staff-index.py
RUN python3 /tmp/fix-staff-index.py /src/source/formats/gp7/from_pt2.cpp && \
    echo 'add_subdirectory( ptb2gp )' >> /src/source/CMakeLists.txt && \
    mkdir /src/source/ptb2gp && touch /src/source/ptb2gp/CMakeLists.txt && \
    cmake -S /src -B /build -G Ninja -DBUILD_TESTING=OFF -DCMAKE_BUILD_TYPE=Release && \
    ninja -C /build pteformats
COPY ./tools/ptb2gp /src/source/ptb2gp
RUN cmake /build && ninja -C /build ptb2gp && \
    install -m 755 "$(find /build -name ptb2gp -type f -perm -u+x | head -1)" /usr/local/bin/ptb2gp

# Main image
FROM denoland/deno:debian-${DENO_VERSION} AS release
WORKDIR /app

EXPOSE 47777

RUN mkdir -p /app/data && chown -R deno:deno /app/data

RUN apt update && \
    apt --yes --no-install-recommends install gosu libminizip1t64 libpugixml1v5 && \
    rm -rf /var/lib/apt/lists/*

USER deno

COPY --chown=deno:deno ./extra /app/extra
COPY --chown=deno:deno ./backend /app/backend
COPY --chown=deno:deno ./deno.jsonc /app/deno.jsonc

COPY --chown=deno:deno --from=builder /app/dist /app/dist
COPY --from=ptb2gp /usr/local/bin/ptb2gp /usr/local/bin/ptb2gp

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
