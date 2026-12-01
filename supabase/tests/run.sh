#!/usr/bin/env bash
# Applies the migrations to a scratch local Postgres (with stand-ins for Supabase's auth/storage schemas)
# and runs the RLS + data-layer checks. Needs psql and a server you can create databases on, e.g.
#   PGHOST=/tmp PGPORT=54329 PGUSER=postgres supabase/tests/run.sh
set -euo pipefail
cd "$(dirname "$0")/../.."
DB="${TEST_DB:-tcp_rls_test}"
psql -qX -v ON_ERROR_STOP=1 -d postgres -c "DROP DATABASE IF EXISTS $DB" -c "CREATE DATABASE $DB"
psql -qX -v ON_ERROR_STOP=1 -d "$DB" -f supabase/tests/local-supabase-stub.sql
for file in supabase/migrations/*.sql; do
  psql -qX -v ON_ERROR_STOP=1 -d "$DB" -f "$file"
done
export DATABASE_URL="postgresql://${PGUSER:-postgres}@localhost/${DB}?host=${PGHOST:-/tmp}&port=${PGPORT:-5432}"
export DATABASE_SSL=disable
node --import ./supabase/tests/register.mjs supabase/tests/rls.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/escrow.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/sample-data.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/property-data.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/ai-workflows-rls.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/renter-transparency.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/offmarket.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/costmap.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/demo-rbs.test.mjs
node --import ./supabase/tests/register.mjs supabase/tests/permits.test.mjs

# apps-reviews assumes an empty database (it finds its fixtures by position), so it gets a fresh one.
APPS_DB="${DB}_apps"
psql -qX -v ON_ERROR_STOP=1 -d postgres -c "DROP DATABASE IF EXISTS $APPS_DB" -c "CREATE DATABASE $APPS_DB"
psql -qX -v ON_ERROR_STOP=1 -d "$APPS_DB" -f supabase/tests/local-supabase-stub.sql
for file in supabase/migrations/*.sql; do
  psql -qX -v ON_ERROR_STOP=1 -d "$APPS_DB" -f "$file"
done
DATABASE_URL="postgresql://${PGUSER:-postgres}@localhost/${APPS_DB}?host=${PGHOST:-/tmp}&port=${PGPORT:-5432}" \
  node --import ./supabase/tests/register.mjs supabase/tests/apps-reviews.test.mjs
