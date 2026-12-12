-- 系統設定（後台可調整，例如 AI 供應商與模型）。金鑰不放這裡，只放環境變數。
CREATE TABLE app_settings (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9_.]{0,63}$'),
  value       jsonb       NOT NULL,
  updated_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  updated_at  timestamptz NOT NULL DEFAULT now()
);
