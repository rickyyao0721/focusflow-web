#!/bin/bash
# 從本機部署到伺服器：打包原始碼 → 傳到伺服器 → 產生機密（首次）→ 建置並啟動。
# 用法：HOST=user@server DOMAIN=app.example.com deploy/deploy.sh   （SSH_KEY 可選，預設 ~/.ssh/id_ed25519）
set -euo pipefail
HOST="${HOST:?請設定 HOST，例如 HOST=deploy@server.example}"
SSH_KEY="${SSH_KEY:-$HOME/.ssh/id_ed25519}"
DOMAIN="${DOMAIN:?請設定 DOMAIN，例如 DOMAIN=app.example.com}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SSH=(ssh -i "$SSH_KEY" -o IdentitiesOnly=yes -o ControlMaster=auto -o "ControlPath=$HOME/.ssh/cm-ffpkg-%C" -o ControlPersist=120 "$HOST")
COPYFILE_DISABLE=1 tar --no-xattrs -C "$ROOT" --exclude=node_modules --exclude=dist --exclude='.env*' --exclude=uploads --exclude=.git --exclude=secrets \
  -czf - backend frontend deploy | "${SSH[@]}" 'mkdir -p ~/focusflow && tar -xzf - -C ~/focusflow'
# 本機 backend/.env 若有 GEMINI_API_KEY，經加密的 SSH 通道寫入伺服器 .env（不經由命令列參數）
KEY_LINE="$(grep -E '^GEMINI_API_KEY=' "$ROOT/backend/.env" 2>/dev/null || true)"
"${SSH[@]}" "cd ~/focusflow/deploy && chmod +x *.sh postgres-init/*.sh && DOMAIN='$DOMAIN' ./server-setup.sh"
if [ -n "$KEY_LINE" ]; then
  printf '%s\n' "$KEY_LINE" | "${SSH[@]}" 'cd ~/focusflow/deploy && umask 077 && grep -v "^GEMINI_API_KEY=" .env > .env.new; cat >> .env.new; mv .env.new .env; chmod 600 .env'
fi
if [ "${UPLOAD_ONLY:-0}" = 1 ]; then
  echo "已上傳。請在伺服器執行：cd ~/focusflow/deploy && sudo docker compose up -d --build"
  exit 0
fi
"${SSH[@]}" -t 'cd ~/focusflow/deploy && sudo docker compose up -d --build && sudo docker compose ps'
