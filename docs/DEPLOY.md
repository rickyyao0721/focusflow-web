# 部署與維運

## 架構
Cloudflare（TLS、WAF）→ Cloudflare Tunnel（主機 systemd `cloudflared`，只出站）→ `127.0.0.1:8080` nginx（web）→ api（Node，非 root、唯讀檔案系統）→ postgres（僅內部網路）。
主機防火牆 ufw 預設拒絕入站，只開區網 SSH。

## 部署
本機執行 `HOST=user@server DOMAIN=app.example.com deploy/deploy.sh`（會打包原始碼、首次產生隨機機密、`docker compose up -d --build`）。機密位置：伺服器 `~/focusflow/deploy/.env`（600）與 `deploy/secrets/`（700）。**不在版控內。**

## Cloudflare 設定（一次性）
Zero Trust → Networks → Tunnels → 選此 tunnel → Published application routes → 新增：Hostname `app.example.com`（你的網域），Service `HTTP` `localhost:8080`。
建議再建一個 Access 應用保護 `/app/admin*` 與 `/api/admin*`。

## 管理員
`sudo docker compose exec api node src/create-admin.js <email> [姓名]`：產生一次性隨機密碼，登入後立即修改。

## 備份／還原
`deploy/backup.sh`：加密 pg_dump（AES-256，密語在 `.env` 的 `BACKUP_PASSPHRASE`），保留 14 份於 `~/focusflow/backups`。`deploy/restore.sh <檔>` 還原。

## 後台可管理
管理員登入後：總覽（系統狀態）、使用者、影片、AI 模型（切換供應商與模型）、問題回報；所有設定變更寫入 `audit_log`。
