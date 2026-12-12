# FocusFlow Web

AI 課程問答平台：教師上傳課程影片或貼 YouTube 連結，系統自動轉出逐字稿並建立語意索引；學生針對課程提問，得到**附影片出處與時間點**的回答，找不到依據時會拒答，不會亂編。

- 後端：Node.js / Express、PostgreSQL（版本化 SQL migration，無 ORM）
- 前端：React + Vite
- AI：Google Gemini（回答、語音轉文字、語意向量），供應商與模型可在管理後台切換
- 部署：Docker Compose + Cloudflare Tunnel，安全預設

架構圖與資料模型見 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，部署與維運見 [docs/DEPLOY.md](docs/DEPLOY.md)，專案決策與開發紀錄見 [docs/PROJECT-LOG.md](docs/PROJECT-LOG.md)。

## 功能
| 範圍 | 說明 |
|---|---|
| 帳號 | 學生自助註冊（含學校、科系）、教師與管理員由管理員建立；個人資料、忘記密碼、登入失敗鎖定 |
| 課程與名單 | 課程管理、以 Email 或名單匯入（姓名、Email、學號、學校、科系）指派學生、撤銷修課 |
| 影片 | 本機上傳（批次，最多 10 支）、YouTube 連結、處理狀態機、一支影片可掛載到多門課程 |
| 逐字稿 | 真實語音轉文字（Gemini）；教師也可自行提供；影片下方可點擊時間跳轉 |
| 問答 | 語意檢索 + 引用跳轉、多輪追問、FAQ 快取、拒答、每日 / 每月用量上限 |
| 學習 | 觀看進度（看到 80% 計一次）、三種儀表板（學生 / 教師 / 管理員）、通知與公告 |
| 短影音 | 由常見問題產生腳本、成品上傳與審核、學生短影音牆 |
| LINE | 綁定帳號後可在 LINE 內提問（需設定 LINE 憑證） |
| 管理後台 | 使用者、影片、問題回報、**AI 模型切換與向量索引重建**、系統狀態、稽核紀錄 |

## 快速開始（開發）
需要 Node.js 24 以上。
```bash
npm --prefix backend install && npm --prefix frontend install
npm run dev     # 後端 :4000（程序內 PostgreSQL，免安裝）+ 前端 :5173
npm test        # 後端測試（node:test）
```
- 開發模式使用 PGlite（程序內 PostgreSQL）與種子資料，重啟即重置；示範帳號只存在於開發模式（見 `backend/src/seed.js`），**正式環境不會建立**。
- 預設使用 mock AI（不呼叫外部服務）。要用真實 AI：在 `backend/.env` 設定 `GEMINI_API_KEY` 與 `AI_PROVIDER=gemini`。
- API 文件：`http://localhost:4000/api/docs`

## 設定
複製 `backend/.env.example` 為 `backend/.env`。正式環境必填：`DATABASE_URL`、`JWT_SECRET`（至少 32 字元）、`PROCESSING_SECRET`，缺少時拒絕啟動。金鑰一律只放環境變數，不進版控。

| 變數 | 用途 |
|---|---|
| `DATABASE_URL` | PostgreSQL 連線字串（正式環境） |
| `GEMINI_API_KEY` / `AI_PROVIDER` | Gemini 金鑰與預設供應商（`mock` 或 `gemini`） |
| `LINE_CHANNEL_SECRET` / `LINE_CHANNEL_ACCESS_TOKEN` | LINE Bot（選用） |
| `SMTP_*` | 寄信（選用，未設定時只記錄不寄出） |
| `YOUTUBE_UPLOAD_ENABLED` | 成品自動上傳 YouTube（選用） |

## 部署
```bash
HOST=user@server DOMAIN=app.example.com deploy/deploy.sh
```
流程、Cloudflare 設定、備份與還原見 [docs/DEPLOY.md](docs/DEPLOY.md)。

## 專案結構
```
backend/    API（routes / controllers / services / repositories / providers）、migrations、tests
frontend/   React 前端
deploy/     docker-compose、備份 / 還原 / 部署腳本、PostgreSQL 初始化
docs/       架構與部署文件
```

## 已知限制
- 語音轉文字支援 MP4 與 MOV；MKV 請先轉檔。
- Gemini 免費額度有每分鐘上限；使用者多時建議開通付費方案。
- 限流為單一實例的記憶體計數；多實例部署需改用共享儲存。
