#!/bin/bash
# 建立最小權限的應用角色：非超級使用者、不可建立角色／資料庫，只擁有 focusflow 資料庫。
set -euo pipefail
APP_PW="$(cat "${APP_DB_PASSWORD_FILE}")"
psql -v ON_ERROR_STOP=1 -U postgres -d postgres --set=app_pw="$APP_PW" <<'SQL'
CREATE ROLE focusflow_app LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION PASSWORD :'app_pw';
CREATE DATABASE focusflow OWNER focusflow_app;
REVOKE ALL ON DATABASE focusflow FROM PUBLIC;
SQL
psql -v ON_ERROR_STOP=1 -U postgres -d focusflow <<'SQL'
REVOKE ALL ON SCHEMA public FROM PUBLIC;
ALTER SCHEMA public OWNER TO focusflow_app;
SQL
