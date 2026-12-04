#!/bin/sh
# Roda as migrações e o teste do fluxo num Postgres local descartável. Uso: PGHOST=... PGPORT=... tests/sql/run.sh
set -e
P="psql -U ${PGUSER:-postgres} -v ON_ERROR_STOP=1 -q"
$P -c "drop database if exists obs_teste" -c "create database obs_teste"
for f in tests/sql/00_stub_supabase.sql supabase/migrations/*.sql tests/sql/10_fluxo.sql; do echo "== $f"; $P -d obs_teste -f "$f"; done
