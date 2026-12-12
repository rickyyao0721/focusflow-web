#!/bin/bash
# 還原：./restore.sh <備份檔>。會先清空 focusflow 資料庫的 public schema。
set -euo pipefail
cd "$(dirname "$0")"
set -a; . ./.env; set +a
[ -f "${1:?用法：restore.sh <備份檔>}" ] || { echo "找不到檔案"; exit 1; }
read -r -p "將覆蓋目前資料庫，輸入 YES 繼續：" ok; [ "$ok" = YES ] || exit 1
docker compose stop api
docker compose exec -T postgres psql -U postgres -d focusflow -c 'DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION focusflow_app;'
openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_PASSPHRASE -in "$1" | gunzip | docker compose exec -T postgres psql -U postgres -d focusflow -v ON_ERROR_STOP=1
docker compose up -d api
