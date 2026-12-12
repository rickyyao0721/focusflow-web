-- 使用者所屬學校與科系（學生必要的名冊資訊；皆為選填，上限 100 字）。
ALTER TABLE users
  ADD COLUMN school     text CHECK (school     IS NULL OR length(btrim(school))     BETWEEN 1 AND 100),
  ADD COLUMN department text CHECK (department IS NULL OR length(btrim(department)) BETWEEN 1 AND 100);
CREATE INDEX users_school_idx ON users (school) WHERE school IS NOT NULL;
