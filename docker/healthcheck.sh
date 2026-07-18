#!/bin/sh
set -eu

case "${SUROI_ROLE:-gateway}" in
    gateway) port=8080 ;;
    client) port=3000 ;;
    server) port=8000 ;;
    *) exit 1 ;;
esac

wget -q -T 2 -O - "http://127.0.0.1:${port}/healthz" >/dev/null
