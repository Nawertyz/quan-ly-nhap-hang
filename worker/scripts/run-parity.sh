#!/usr/bin/env bash
# Runs scripts/parity.mjs: original PostgreSQL backend vs new Worker + local D1, same random operations.
# Needs a PostgreSQL server (PGHOST/PGPORT/PGUSER/PGPASSWORD) and the frontend build (../dist) or a stub.
set -euo pipefail
cd "$(dirname "$0")/.."
STEPS="${STEPS:-400}"; SEED="${SEED:-1}"; PORT="${PORT:-8799}"
STATE="$(mktemp -d /tmp/naw-parity-XXXX)"
if curl -s "http://127.0.0.1:$PORT" >/dev/null 2>&1; then echo "Port $PORT is busy" >&2; exit 1; fi
DB=naw_parity_$SEED
psql -d postgres -q -c "drop database if exists $DB" -c "create database $DB"
for f in ../supabase/tests/00_stubs.sql ../supabase/migrations/0{01..12}_*.sql; do
  psql -d $DB -q -v ON_ERROR_STOP=1 -f "$f" >/dev/null
done
npx wrangler d1 migrations apply naw-store --local --persist-to "$STATE" >/dev/null
node scripts/parity.mjs --print-seed 1 > "$STATE/seed.sql"
npx wrangler d1 execute naw-store --local --persist-to "$STATE" --file "$STATE/seed.sql" >/dev/null
SQLITE=$(ls "$STATE"/v3/d1/miniflare-D1DatabaseObject/*.sqlite | head -1)
npx wrangler dev --local --persist-to "$STATE" --port "$PORT" --var ALLOW_LEGACY_BCRYPT:1 > "$STATE/wrangler.log" 2>&1 &
trap 'pkill -f -- "--persist-to $STATE" 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && break; sleep 1; done
node scripts/parity.mjs --api "http://127.0.0.1:$PORT" --d1-file "$SQLITE" --pg "postgres://$PGUSER:$PGPASSWORD@$PGHOST:$PGPORT/$DB" --steps "$STEPS" --seed "$SEED"
