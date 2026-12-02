#!/usr/bin/env bash
# Runs the research platform SQL tests on a disposable PostgreSQL database.
# Needs PGHOST / PGPORT / PGUSER (a superuser) in the environment. Synthetic data only.
set -euo pipefail
cd "$(dirname "$0")/.."
DB="${RESEARCH_TEST_DB:-research_platform_test}"
psql -X -v ON_ERROR_STOP=1 -qc "drop database if exists $DB"
psql -X -v ON_ERROR_STOP=1 -qc "create database $DB"
run(){ psql -X -v ON_ERROR_STOP=1 -q -d "$DB" -f "$1"; }
run research/sql-tests/supabase-shim.sql
run sql/research-platform.sql
# The migration must be safe to apply twice.
run sql/research-platform.sql
run research/sql-tests/research-platform.test.sql
# The rollback removes everything it added and nothing else.
run sql/research-platform-rollback.sql
psql -X -v ON_ERROR_STOP=1 -q -d "$DB" -tAc "select case when exists(select 1 from pg_namespace where nspname in ('stoma_research','stoma_research_bi')) or exists(select 1 from pg_proc where proname like 'research\_%') or not exists(select 1 from pg_class where relname='patients') then 'FAIL rollback' else 'PASS 11 rollback removes the platform and leaves clinical tables' end" | tee /dev/stderr | grep -q '^PASS'
psql -X -qc "drop database if exists $DB"
