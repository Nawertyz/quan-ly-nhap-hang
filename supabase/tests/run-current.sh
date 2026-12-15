#!/usr/bin/env bash
# A fresh local database avoids resetting an existing developer or production database.
set -euo pipefail
cd "$(dirname "$0")/../.."
case "${PGHOST:-}" in
  localhost|127.0.0.1|/*) ;;
  *) echo "Set PGHOST to a local test server." >&2; exit 2 ;;
esac
unset PGHOSTADDR PGSERVICE
db="naw_qa_${RANDOM}_$$"
createdb "$db"
trap 'dropdb "$db"' EXIT
for file in supabase/tests/00_stubs.sql supabase/migrations/0*.sql supabase/tests/21_reservations.sql; do
  printf '%s\n' "$file"
  psql -Xq -v ON_ERROR_STOP=1 -d "$db" -f "$file"
done
