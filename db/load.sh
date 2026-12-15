#!/usr/bin/env bash
# Load data/export/*.csv into a PostgreSQL database built from db/schema.sql.
#   db/load.sh rosterlab            # creates the database if it does not exist
# Every run is a full reload: the public schema is dropped and rebuilt, so rerunning is safe and never
# duplicates rows. Point it only at a database dedicated to this project.
# Tables load in foreign-key order; every column list comes from the CSV header.
set -euo pipefail
DB="${1:?usage: db/load.sh <database>}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
EXPORT="$ROOT/data/export"

createdb "$DB" 2>/dev/null || true
psql -v ON_ERROR_STOP=1 -q -d "$DB" -c "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public;"
psql -v ON_ERROR_STOP=1 -q -d "$DB" -f "$ROOT/db/schema.sql"

TABLES=(franchise franchise_identity team_season championship league_season player player_measurement
        player_college draft_pick player_season player_season_stint stat_line advanced_line award
        derived_attribute style_tag roster_challenge roster_constraint)
for t in "${TABLES[@]}"; do
  f="$EXPORT/$t.csv"
  [ -f "$f" ] || { echo "skip $t (no $f)"; continue; }
  cols="$(head -1 "$f")"
  psql -v ON_ERROR_STOP=1 -q -d "$DB" -c "\\copy $t ($cols) FROM '$f' WITH (FORMAT csv, HEADER true)"
  printf '%-22s %s rows\n' "$t" "$(psql -tA -d "$DB" -c "select count(*) from $t")"
done
