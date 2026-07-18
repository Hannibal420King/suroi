#!/bin/sh
set -eu

role="${SUROI_ROLE:-gateway}"

case "$role" in
    gateway)
        bun /app/runtime/write-vortex-config.ts
        exec nginx -e /dev/stderr -c /app/runtime/nginx-gateway.conf -g "daemon off;"
        ;;
    client)
        exec nginx -e /dev/stderr -c /app/runtime/nginx-client.conf -g "daemon off;"
        ;;
    server)
        config_path="${SUROI_CONFIG_PATH:-/app/config/config.json}"
        config_directory="$(dirname "$config_path")"
        mkdir -p "$config_directory"
        cd "$config_directory"
        exec bun /app/server/src/server.ts
        ;;
    *)
        echo "Unsupported SUROI_ROLE: $role" >&2
        exit 64
        ;;
esac
