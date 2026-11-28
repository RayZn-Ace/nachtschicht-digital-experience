#!/usr/bin/env bash
set -euo pipefail
# Entirely isolated PostgreSQL; NEVER accepts the application's database URL.
root=$(pwd)
work=$(mktemp -d /tmp/nachtschicht-holds.XXXXXX)
bin=${POSTGRES_BIN:-/usr/bin}
port=55439
runner=()
if [ "$(id -u)" = 0 ]; then chown nobody:nogroup "$work"; runner=(runuser -u nobody --); fi
cleanup() { "${runner[@]}" "$bin/pg_ctl" -D "$work/db" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT
"${runner[@]}" "$bin/initdb" -D "$work/db" -A trust --no-locale >"$work/init.log"
"${runner[@]}" "$bin/pg_ctl" -D "$work/db" -l "$work/server.log" -o "-k $work -p $port -h 127.0.0.1" start
user=$(id -un); if [ "$(id -u)" = 0 ]; then user=nobody; fi
HOLD_TEST_DATABASE_URL="postgres://$user@127.0.0.1:$port/postgres" bunx vitest run "${@:-src/test/ticketHolds.database.test.ts}"
