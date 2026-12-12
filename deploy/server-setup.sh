#!/bin/bash
# 在伺服器上執行：產生機密檔（只在不存在時），建立備份目錄。冪等。
set -euo pipefail
cd "$(dirname "$0")"
umask 077
mkdir -p secrets
[ -s secrets/pg_superuser ] || head -c 32 /dev/urandom | base64 | tr -d '/+=\n' > secrets/pg_superuser
[ -s secrets/app_db ] || head -c 32 /dev/urandom | base64 | tr -d '/+=\n' > secrets/app_db
if [ ! -s .env ]; then
  {
    echo "PUBLIC_BASE_URL=https://${DOMAIN:?DOMAIN 未設定}"
    echo "APP_DB_PASSWORD=$(cat secrets/app_db)"
    echo "JWT_SECRET=$(head -c 48 /dev/urandom | base64 | tr -d '/+=\n')"
    echo "PROCESSING_SECRET=$(head -c 32 /dev/urandom | base64 | tr -d '/+=\n')"
    echo "BACKUP_PASSPHRASE=$(head -c 32 /dev/urandom | base64 | tr -d '/+=\n')"
  } > .env
fi
chmod 600 .env
chmod 700 secrets
chmod 444 secrets/*   # 容器內的非 root 使用者需讀取；目錄為 700，其他主機使用者無法進入
[ -d ../backups ] || { mkdir -p ../backups && chmod 700 ../backups; }
echo "setup ok"
