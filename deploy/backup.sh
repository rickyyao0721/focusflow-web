#!/bin/bash
# 每日加密備份：pg_dump → gzip → AES-256 加密（密語在 .env 的 BACKUP_PASSPHRASE），保留 14 份。
set -euo pipefail
cd "$(dirname "$0")"
umask 077
set -a; . ./.env; set +a
OUT="../backups/focusflow-$(date +%Y%m%d-%H%M%S).sql.gz.enc"
docker compose exec -T postgres pg_dump -U postgres -d focusflow --no-owner | gzip -9 \
  | openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE -out "$OUT"
ls -1t ../backups/focusflow-*.enc | tail -n +15 | xargs -r rm -f
echo "backup ok: $OUT"
