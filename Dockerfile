FROM oven/bun:1.3.3-alpine AS test

WORKDIR /app

COPY client/src/scripts/vortex.ts client/src/scripts/vortex.test.ts ./client/src/scripts/

RUN bun test client/src/scripts/vortex.test.ts

FROM oven/bun:1.3.3-alpine AS validation-dependencies

WORKDIR /app

COPY package.json bun.lock bunfig.toml .npmrc tsconfig.json ./
COPY client/package.json client/tsconfig.json client/tsconfig.node.json client/svelte.config.js ./client/
COPY common/package.json common/tsconfig.json ./common/
COPY server/package.json server/tsconfig.json ./server/
COPY tests/package.json ./tests/

RUN bun install --frozen-lockfile --ignore-scripts

FROM validation-dependencies AS typecheck

COPY . .

RUN bun run typecheck:vortex

FROM oven/bun:1.3.3 AS bun-binary

FROM ubuntu:24.04 AS dependencies

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates \
    && rm -rf /var/lib/apt/lists/*

COPY --from=bun-binary /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s /usr/local/bin/bun /usr/local/bin/bunx

WORKDIR /app

COPY package.json bun.lock bunfig.toml .npmrc tsconfig.json ./
COPY client/package.json client/tsconfig.json client/tsconfig.node.json client/svelte.config.js ./client/
COPY common/package.json common/tsconfig.json ./common/
COPY server/package.json server/tsconfig.json ./server/
COPY tests/package.json ./tests/

RUN bun install --frozen-lockfile

FROM dependencies AS source

COPY . .

FROM source AS client-build

RUN sed -i 's/\r$//' client/public/img/game/manifests/*.txt \
    && bun run build:client

FROM oven/bun:1.3.3-alpine AS runtime

LABEL org.opencontainers.image.title="Suroi for Vortex" \
      org.opencontainers.image.description="GPL-3.0 Suroi browser client and Bun multiplayer server adapted for Vortex v2" \
      org.opencontainers.image.source="https://github.com/Hannibal420King/suroi/tree/vortex-v2" \
      org.opencontainers.image.url="https://github.com/Hannibal420King/suroi" \
      org.opencontainers.image.licenses="GPL-3.0-only"

RUN apk upgrade --no-cache \
    && apk add --no-cache nginx \
    && addgroup -g 10001 -S app \
    && adduser -u 10001 -S -D -H -G app app \
    && mkdir -p /app/client /app/common /app/config /app/runtime /app/server /usr/share/licenses/suroi \
    && chown -R app:app /app

COPY --chown=app:app --from=dependencies /app/node_modules /app/node_modules
COPY --chown=app:app --from=source /app/package.json /app/tsconfig.json /app/
COPY --chown=app:app --from=source /app/common /app/common
COPY --chown=app:app --from=source /app/server /app/server
COPY --chown=app:app --from=client-build /app/client/dist /app/client
COPY --chown=app:app docker /app/runtime
COPY --chown=app:app LICENSE VORTEX_SOURCE_AND_ATTRIBUTION.md /usr/share/licenses/suroi/

# Esbuild is required only by the discarded client-build stage. Keeping its Go
# binary in the runtime adds no capability and needlessly expands the scanner
# and attack surface of the game-server image.
RUN rm -rf /app/node_modules/@esbuild /app/node_modules/esbuild \
    && chmod 0555 /app/runtime/entrypoint.sh /app/runtime/healthcheck.sh

ENV NODE_ENV=production \
    SUROI_ROLE=gateway \
    SUROI_CONFIG_PATH=/app/config/config.json \
    SUROI_CONFIG_EXAMPLE_PATH=/app/runtime/config.production.json

EXPOSE 3000 8000 8001 8002 8003 8004 8005 8080

USER app
WORKDIR /app

STOPSIGNAL SIGTERM
ENTRYPOINT ["/app/runtime/entrypoint.sh"]
HEALTHCHECK --interval=10s --timeout=3s --start-period=5s --retries=12 CMD ["/app/runtime/healthcheck.sh"]
