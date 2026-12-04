#!/bin/sh
# Teste das telas no navegador. Uso: PGHOST=... PGPORT=... NODE_PATH=<pasta com pg> tests/e2e/run.sh
set -e
P="psql -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists obs_e2e" -c "create database obs_e2e"
for f in tests/sql/00_stub_supabase.sql supabase/migrations/*.sql tests/e2e/seed.sql; do $P -d obs_e2e -f "$f"; done
export PGDATABASE=obs_e2e
node tests/e2e/server.mjs 8787 & SRV=$!
trap 'kill $SRV' EXIT
sleep 1
node tests/e2e/fluxo.mjs
