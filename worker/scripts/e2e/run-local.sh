#!/usr/bin/env bash
# Build frontend, start Worker + fresh local D1, create owner, seed demo data, run browser E2E.
set -euo pipefail
cd "$(dirname "$0")/../.."
PORT="${PORT:-8787}"; OUT="${OUT:-../docs/screenshots/after}"
export NAW_EMAIL="${NAW_EMAIL:-chu@nawstore.demo}" NAW_PASSWORD="${NAW_PASSWORD:-Chucuahang2026}"
(cd .. && npm run build >/dev/null)
STATE="$(mktemp -d /tmp/naw-e2e-XXXX)"
npx wrangler d1 migrations apply naw-store --local --persist-to "$STATE" >/dev/null
node scripts/create-user.mjs --email "$NAW_EMAIL" --name "Yến Naw" > "$STATE/owner.sql"
npx wrangler d1 execute naw-store --local --persist-to "$STATE" --file "$STATE/owner.sql" >/dev/null
npx wrangler dev --local --persist-to "$STATE" --port "$PORT" > "$STATE/wrangler.log" 2>&1 &
trap 'pkill -f -- "--persist-to $STATE" 2>/dev/null || true' EXIT
for i in $(seq 1 60); do curl -sf "http://127.0.0.1:$PORT/api/health" >/dev/null && break; sleep 1; done
node scripts/seed-demo.mjs --api "http://127.0.0.1:$PORT"
node scripts/e2e/run-e2e.mjs --base "http://127.0.0.1:$PORT" --out "$OUT"
if [ -n "${BENCH:-}" ]; then node scripts/bench.mjs --api "http://127.0.0.1:$PORT" --n 50; fi
