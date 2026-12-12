# Changelog

## v1.0.0

首次公開版本。

### 架構
- 後端重寫為正規化關聯式架構：PostgreSQL、版本化 SQL migration、Routes → Controllers → Services → Repositories 分層，無 ORM。
- Docker Compose 部署（postgres、api、web），對外只經 Cloudflare Tunnel；容器非 root、唯讀檔案系統、移除全部 capability。
- 每日加密備份與還原腳本、部署腳本。

### 功能
- 真實語音轉文字（Gemini）：YouTube 連結與上傳的 MP4 / MOV。
- 語意檢索問答：Gemini 向量、引用與時間點、FAQ 快取、無依據時拒答。
- 管理後台：AI 供應商與模型切換（問答、腳本、轉錄、向量）、向量索引重建、使用者、影片、問題回報、稽核紀錄。
- 學生與使用者新增「學校」「科系」，名單匯入、課程名單、後台皆可使用與搜尋。
- 短影音腳本與成品審核、LINE 綁定提問、三種儀表板。

### 安全
- 全站與登入端點限流、安全標頭（CSP、HSTS 等）、JWT 固定演算法、登入失敗鎖定。
- 機密只放環境變數與 Docker secrets；正式環境缺少必要金鑰時拒絕啟動。

### 已知限制
- 語音轉文字不支援 MKV。
- 限流為單一實例記憶體計數。
- 內建示範資料僅供開發使用。
