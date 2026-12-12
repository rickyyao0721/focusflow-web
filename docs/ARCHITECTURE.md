# 系統架構

> 圖表使用 [Mermaid](https://mermaid.js.org/)，GitHub 上會直接顯示。

## 1. 部署架構（對外只有 Cloudflare Tunnel）

```mermaid
flowchart LR
  user["使用者瀏覽器"] -->|HTTPS| cf["Cloudflare<br/>TLS / WAF / Access"]
  cf -->|"Tunnel（只出站）"| cfd["cloudflared<br/>主機 systemd 服務"]

  subgraph host["Linux 主機（ufw：預設拒絕入站）"]
    cfd -->|"http 127.0.0.1:8080"| web
    subgraph docker["Docker Compose（非 root、唯讀檔案系統、cap_drop ALL）"]
      web["web<br/>nginx + 前端靜態檔<br/>CSP / HSTS"]
      api["api<br/>Node.js / Express"]
      pg[("postgres 18<br/>scram-sha-256")]
      vol[/"uploads 資料卷"/]
      web -->|"/api"| api
      api -->|"內部網路"| pg
      api --- vol
    end
    bak["每日加密備份<br/>pg_dump + AES-256"] -.-> pg
  end

  api -->|"回答 / 轉錄 / 向量"| gemini["Google Gemini API"]
  api -.->|"選用"| ext["YouTube / LINE / SMTP"]
```

- 主機不開放任何入站埠（SSH 僅限區網且限速、金鑰登入）；網站只經 Cloudflare Tunnel 對外。
- `postgres` 在只有內部的網路，無法連到外網；應用程式使用最小權限角色（非超級使用者，只擁有自己的資料庫）。

## 2. 後端分層

```mermaid
flowchart TB
  req["HTTP 請求"] --> mw["Middleware<br/>安全標頭 / 限流 / JWT 驗證 / 角色 / 上傳"]
  mw --> routes["Routes"]
  routes --> ctrl["Controllers<br/>解析輸入、回傳格式"]
  ctrl --> svc["Services<br/>業務規則、授權、流程"]
  svc --> repo["Repositories<br/>全部 SQL（參數化）"]
  svc --> prov["Providers<br/>Gemini / YouTube / LINE / Mail"]
  repo --> drv["DB driver"]
  drv --> pgreal[("PostgreSQL（正式）")]
  drv --> pglite[("PGlite（開發 / 測試）")]
  mig["SQL migrations<br/>checksum + advisory lock"] --> drv
```

- SQL 只出現在 `repositories/`，全部參數化；沒有 ORM。
- Providers 由後台設定決定使用哪個供應商與模型（Gemini 或 mock），設定存在資料庫，變更會寫入稽核紀錄。

## 3. 問答流程（RAG）

```mermaid
sequenceDiagram
  actor S as 學生
  participant A as API
  participant DB as PostgreSQL
  participant G as Gemini
  S->>A: 提問
  A->>DB: 驗證修課資格、每日 / 每月用量
  A->>DB: FAQ 完全相同？
  alt 命中快取
    A-->>S: 快取答案（附出處）
  else 未命中
    A->>G: 問題向量（RETRIEVAL_QUERY）
    A->>DB: FAQ 向量相似？
    A->>DB: 只在該課程授權的影片範圍內檢索片段（餘弦相似度）
    A->>G: 依片段生成答案（回報實際採用的片段）
    alt 沒有足夠依據
      A-->>S: 拒答（資料不足）
    else 有依據
      A->>DB: 寫入提問、FAQ 快取
      A-->>S: 答案 + 影片出處 + 時間點
    end
  end
```

## 4. 影片處理流程

```mermaid
stateDiagram-v2
  [*] --> queued: 上傳檔案 / 加入 YouTube 連結
  queued --> processing: 開始處理
  processing --> completed: 轉錄 + 建立向量索引完成
  processing --> failed: 失敗（可重試）
  failed --> queued: 重試
  completed --> [*]
```

- 轉錄：YouTube 以網址、上傳檔以 Files API 交給 Gemini；教師提供逐字稿時優先採用。
- 完成後：清除該課程 FAQ 快取、通知修課學生（每位只通知一次）。

## 5. 資料模型（核心）

```mermaid
erDiagram
  users ||--o{ courses : teaches
  users ||--o{ enrollments : enrolls
  courses ||--o{ enrollments : has
  courses ||--o{ course_videos : mounts
  videos ||--o{ course_videos : mounted_in
  videos ||--o{ video_segments : transcript
  courses ||--o{ conversations : has
  users ||--o{ conversations : owns
  conversations ||--o{ messages : contains
  courses ||--o{ questions : asked_in
  courses ||--o{ faqs : caches
  users ||--o{ notifications : receives
  courses ||--o{ short_scripts : has
  short_scripts ||--o{ short_assets : produces
  users ||--o{ feedback : submits
  users ||--o{ audit_log : acts

  users {
    uuid id PK
    text email
    text role
    text school
    text department
  }
  courses {
    uuid id PK
    text title
    text status
  }
  videos {
    uuid id PK
    text source_type
    text processing_status
  }
  video_segments {
    uuid id PK
    int start_sec
    text text
    real_array embedding
  }
  app_settings {
    text key PK
    jsonb value
  }
```

- 主鍵為 UUIDv7；外部鍵、CHECK 約束與 `timestamptz` 一律啟用；jsonb 只用在快照（引用、LLM 腳本內容、審核歷程）。
- 完整結構見 `backend/migrations/`。

## 6. 安全設計摘要

| 面向 | 做法 |
|---|---|
| 對外暴露 | 只有 Cloudflare Tunnel；主機防火牆預設拒絕入站 |
| 傳輸 | Cloudflare TLS；nginx 與 API 皆送 HSTS；正式環境拒絕非 HTTPS 寫入 |
| 認證 | JWT（固定 HS256）、bcrypt、登入失敗鎖定、密碼重設驗證碼次數限制 |
| 授權 | 角色（學生 / 教師 / 管理員）＋課程層級存取檢查；問答只檢索授權影片 |
| 輸入 | SQL 全參數化；上傳驗證副檔名與檔頭；JSON 本文 1 MB 上限 |
| 防濫用 | 全站與登入端點限流（依 `CF-Connecting-IP`）、每日 / 每月提問上限 |
| 資料庫 | scram-sha-256、最小權限角色、不對外開埠、每日加密備份 |
| 容器 | 非 root、唯讀根檔案系統、移除全部 capability、`no-new-privileges` |
| 機密 | 只存在伺服器 `.env`（600）與 Docker secrets；不進版控；金鑰不經瀏覽器 |
| 稽核 | 設定與使用者異動寫入 `audit_log`（只新增，不修改、不刪除） |
