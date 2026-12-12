# 專案紀錄（對話、決策、操作）

> 此檔記錄與使用者的需求對話、決策與實際操作，每個階段更新並 commit。
> **不放任何密碼、金鑰、token**；只記錄它們存放的位置。

## 1. 需求（依時間）
| # | 使用者需求 | 備註 |
|---|---|---|
| 1 | 把本資料夾專案部署到 `user@server`；**架構全部重來**，因為原本沒有實體資料庫；對外連線用 **Cloudflare**；**資安優先**；需要**後台更新的網頁可管理** | |
| 2 | 部署前先把**系統與全部套件更新到最新版**，用不到的套件移除；之後安裝的套件也都用最新版 | |
| 3 | 資料庫要用**企業會用的主流資料庫** | 決定改用 **PostgreSQL**（取代 MongoDB） |
| 4 | 網址：`app.example.com` | |
| 5 | 磁碟已擴為 30 GB | 實測系統仍只看到 15 GB，待確認 |
| 7 | 後端「原本的架構全部重寫，依正常企業寫法」 | 放棄過渡的 JSONB 文件層，改為正規化關聯式結構 |
| 8 | 網頁上全部功能都要真實能用 | AI 改接 Google Gemini；仍為 mock 的項目見 §6 |
| 9 | AI 模型要在後台能選擇 | 已完成：管理員「AI 模型」頁 |
| 6 | **保留所有 md 檔案、git 與 commit**；對話、細節、紀錄也要保留 | 本檔即為此需求；已建立 git 儲存庫 |

## 2. 決策
- **資料庫：PostgreSQL**（原 MongoDB 7）。原因：使用者要求企業常用的主流資料庫；使用者曾詢問 MySQL，比較後（部分唯一索引、JSONB、pgvector、RLS）確認用 PostgreSQL。影響：約 18 個 Mongoose model、約 180 處查詢、81 項測試需移植。
- **對外連線：Cloudflare Tunnel（cloudflared）**，伺服器不開放入站埠，只出站連 Cloudflare。`/admin` 另加 Cloudflare Access。
- **部署形式：docker compose**（cloudflared、web/nginx、api、postgres），postgres 不對外發布埠。
- **SSH**：使用專案專用金鑰 `~/.ssh/<專案專用金鑰>`（本機，未入版控）；部署完成後關閉密碼登入。
- **sudo**：部署期間暫時授權 `/etc/sudoers.d/90-ffpkg-deploy`（NOPASSWD）。**部署完成後必須刪除**。

- **後端架構（企業慣例）**：版本化 SQL migration（checksum、advisory lock）、正規化 schema（UUIDv7 主鍵、外鍵、CHECK、timestamptz）、Routes → Controllers → Services → Repositories 分層，SQL 全參數化且只存在 repository；純 `pg`、無 ORM；開發／測試用 PGlite（程序內 PostgreSQL），正式用真實 PostgreSQL 18。jsonb 只用於快照（引用、LLM 腳本內容、審核歷程）。
- **AI**：Google Gemini（AI Studio）。金鑰只存在伺服器 `.env`（600）與本機被忽略的 `backend/.env`。供應商與問答／腳本模型由後台選擇，存於 `app_settings`，每次變更寫入稽核紀錄。向量檢索暫仍用內建演算法。
- **Tunnel**：採主機 systemd 的 cloudflared（apt 安裝、隨系統更新），來源為 `127.0.0.1:8080`；token 由 cloudflared 存於系統設定，不入版控。
- **資料庫權限**：應用使用 `focusflow_app`（非超級使用者、只擁有 focusflow 資料庫）；超級使用者密碼與應用密碼分開，皆為隨機產生的機密檔（`deploy/secrets/`，目錄 700）。

## 3. 伺服器現況與已執行操作
- 主機 `<伺服器 IP>`，Ubuntu 26.04 LTS，1 vCPU、1.6 GB RAM。
- 主機金鑰指紋（ED25519）：`<主機指紋，已核對>`，使用者已親自核對並加入 known_hosts。
- 已做：`apt update` + `full-upgrade` + `autoremove --purge`（清除舊核心 7.0.0-14 與相關套件）。
- 已重開機，核心 7.0.0-48。
- 磁碟擴為 30 GB（growpart + pvresize + lvextend -r），根目錄 28 GB，可用約 22 GB。
- 已移除：modemmanager、multipath-tools、open-iscsi、snapd、lxd-installer、landscape-common、apport、packagekit、udisks2、bolt、fwupd、usb-modeswitch、telnet、ftp、mdadm、btrfs-progs、screen、tmux（含 ubuntu-server 元套件）。保留 unattended-upgrades、ufw、apparmor。
- 已安裝（官方 apt 庫，最新版）：Docker 29.10.2、Compose v5.8.1、cloudflared 2026.12.0。
- 防火牆 ufw：預設拒絕入站，只允許 `<LAN 網段>` 連 22/tcp（limit 限速）。
- 2026-12-11 已部署：`~/focusflow/deploy` 下 docker compose（postgres 18 / api / web），web 只綁 `127.0.0.1:8080`；cloudflared systemd 服務已連上 Cloudflare（4 條連線）。
- 2026-12-11 已完成：Cloudflare Published application route（`app.example.com` → `http://localhost:8080`，注意是 http）；外網驗證首頁與 `/health` 200、管理員登入與後台 AI 設定可用；第一位管理員已建立（一次性密碼已交付使用者，需自行修改）。
- 2026-12-11 已完成：每日 03:15 加密備份（`/etc/cron.d/focusflow-backup`，保留 14 份，已實測）；SSH 加固（`/etc/ssh/sshd_config.d/00-ffpkg-hardening.conf`：關密碼登入、禁 root、MaxAuthTries 3），金鑰登入已驗證、密碼登入已確認被拒；**已刪除暫時 sudoers `90-ffpkg-deploy`**。之後部署需要輸入 sudo 密碼（`deploy.sh` 以 `ssh -t` 執行）。
- 未完成：伺服器仍有 12 個可更新套件（刪除 NOPASSWD 後需使用者以 sudo 密碼執行 `sudo apt update && sudo apt full-upgrade`；unattended-upgrades 會自動套用安全更新）。完整測試 86/86 通過。
- ufw 注意：22/tcp 為 `limit`（30 秒內 6 次連線即暫時封鎖），自動化腳本須共用單一 SSH 連線（ControlMaster）。

## 6. 尚未真實化的項目（誠實紀錄）
- 影片語音轉文字：目前沒有真實的轉錄管線（需外部 Pipeline 回報，或改接 Gemini 音訊轉錄）。
- YouTube 自動上傳、LINE Bot、SMTP 寄信：需對應憑證，未設定前為 mock／只記錄不送出。
- ~~問答向量檢索~~：已改為 Gemini 語意向量（`gemini-embedding-001`，768 維，批次建立索引；後台可選模型、可重建索引）。實測（真實 Gemini）：換句話說也能命中（「串在一起」→ JOIN），無關問題正確拒答。
- ~~影片語音轉文字~~：已改為 Gemini 真實轉錄（YouTube 以網址、上傳檔以 Files API；支援 MP4/MOV，MKV 會明確失敗並提示轉檔）；教師自行提供逐字稿時優先採用。

## 4. Git 紀錄
- `cb253e3` 基準：匯入 MongoDB 版原始專案。
- 後續 commit：見 `git log`（關聯式重寫、AI 後台設定、部署檔）。
