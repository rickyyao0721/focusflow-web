-- FocusFlow 初始資料表（PostgreSQL 16+）
-- 慣例：snake_case；主鍵為應用程式產生的 UUIDv7（時間排序，可直接做 keyset 分頁）；
--       列舉以 text + CHECK 表示（比 ENUM 型別容易遷移）；所有時間為 timestamptz。

CREATE TABLE users (
  id                       uuid PRIMARY KEY,
  name                     text        NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 50),
  email                    text        NOT NULL CHECK (email = lower(email)),
  password_hash            text        NOT NULL,
  role                     text        NOT NULL DEFAULT 'student' CHECK (role IN ('admin','teacher','student')),
  is_active                boolean     NOT NULL DEFAULT true,
  avatar_mime              text        CHECK (avatar_mime IN ('image/jpeg','image/png','image/webp')),
  avatar_updated_at        timestamptz,
  line_user_id             text,
  line_bind_at             timestamptz,
  active_course_id         uuid,                                  -- FK 於 courses 建立後補上
  line_conversation_state  text        NOT NULL DEFAULT 'idle',
  reset_code_hash          text,
  reset_expires_at         timestamptz,
  reset_attempts           integer     NOT NULL DEFAULT 0,
  reset_requested_at       timestamptz,
  created_at               timestamptz NOT NULL DEFAULT now(),
  updated_at               timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_uq ON users (email);
CREATE UNIQUE INDEX users_line_user_uq ON users (line_user_id) WHERE line_user_id IS NOT NULL;
CREATE INDEX users_role_idx ON users (role);

CREATE TABLE user_line_history (
  user_id  uuid    NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  seq      integer NOT NULL,
  role     text    NOT NULL CHECK (role IN ('user','model')),
  content  text    NOT NULL,
  PRIMARY KEY (user_id, seq)
);

CREATE TABLE avatars (
  user_id    uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data       bytea       NOT NULL,
  mime_type  text        NOT NULL CHECK (mime_type IN ('image/jpeg','image/png','image/webp')),
  size       integer     NOT NULL CHECK (size > 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE courses (
  id          uuid PRIMARY KEY,
  title       text        NOT NULL CHECK (length(btrim(title)) > 0),
  description text        NOT NULL DEFAULT '',
  teacher_id  uuid        NOT NULL REFERENCES users(id),
  status      text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','published','archived')),
  deleted_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX courses_teacher_idx ON courses (teacher_id);
ALTER TABLE users ADD CONSTRAINT users_active_course_fk FOREIGN KEY (active_course_id) REFERENCES courses(id) ON DELETE SET NULL;

CREATE TABLE videos (
  id                  uuid PRIMARY KEY,
  course_id           uuid        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,  -- 主課程（擁有者）
  title               text        NOT NULL CHECK (length(btrim(title)) > 0),
  source_type         text        NOT NULL DEFAULT 'upload' CHECK (source_type IN ('upload','external_url','youtube')),
  source_url          text,
  file_name           text,
  file_path           text,
  file_size           bigint      CHECK (file_size >= 0),
  duration_sec        integer     CHECK (duration_sec >= 0),
  start_sec           integer     NOT NULL DEFAULT 0 CHECK (start_sec >= 0),
  video_url           text,
  youtube_video_id    text,
  file_hash           text,
  uploaded_by         uuid        NOT NULL REFERENCES users(id),
  transcript_text     text,
  processing_status   text        NOT NULL DEFAULT 'queued' CHECK (processing_status IN ('queued','processing','completed','failed')),
  processing_error_message text,
  processing_error_code    text,
  queued_at           timestamptz,
  started_at          timestamptz,
  completed_at        timestamptz,
  failed_at           timestamptz,
  attempt_count       integer     NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  yt_status           text        CHECK (yt_status IN ('uploading','uploaded','failed')),
  yt_error            text,
  yt_uploaded_at      timestamptz,
  yt_attempt_count    integer     NOT NULL DEFAULT 0,
  yt_last_attempt_at  timestamptz,
  yt_failed_at        timestamptz,
  yt_retry_safe       boolean     NOT NULL DEFAULT false,
  yt_next_retry_at    timestamptz,
  deleted_at          timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX videos_course_idx ON videos (course_id);
CREATE INDEX videos_course_hash_idx ON videos (course_id, file_hash);

-- 課程與影片是多對多（影片可掛載到多門課）；position 保留掛載順序。
CREATE TABLE course_videos (
  course_id uuid        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  video_id  uuid        NOT NULL REFERENCES videos(id)  ON DELETE CASCADE,
  position  bigserial,
  added_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (course_id, video_id)
);
CREATE INDEX course_videos_video_idx ON course_videos (video_id);

CREATE TABLE video_batches (
  id               uuid PRIMARY KEY,
  batch_id         text        NOT NULL UNIQUE,
  course_id        uuid        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  created_by       uuid        NOT NULL REFERENCES users(id),
  status           text        NOT NULL DEFAULT 'creating' CHECK (status IN ('creating','processing','completed','partial','failed')),
  processing_mode  text        NOT NULL DEFAULT 'single_adapter' CHECK (processing_mode IN ('single_adapter','pipeline_batch')),
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX video_batches_course_idx ON video_batches (course_id, created_at DESC);
CREATE INDEX video_batches_creator_idx ON video_batches (created_by, created_at DESC);

CREATE TABLE video_batch_items (
  batch_pk       uuid    NOT NULL REFERENCES video_batches(id) ON DELETE CASCADE,
  position       integer NOT NULL,
  item_id        text    NOT NULL,
  original_name  text    NOT NULL,
  title          text    NOT NULL,
  video_id       uuid    REFERENCES videos(id) ON DELETE SET NULL,
  upload_status  text    NOT NULL CHECK (upload_status IN ('uploaded','duplicate','failed')),
  error_code     text,
  error_message  text,
  PRIMARY KEY (batch_pk, position)
);

CREATE TABLE enrollments (
  id           uuid PRIMARY KEY,
  student_id   uuid        NOT NULL REFERENCES users(id),
  course_id    uuid        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  enrolled_at  timestamptz NOT NULL DEFAULT now(),
  status       text        NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  assigned_by  uuid        REFERENCES users(id),
  revoked_at   timestamptz,
  revoked_by   uuid        REFERENCES users(id),
  progress     integer     NOT NULL DEFAULT 0 CHECK (progress BETWEEN 0 AND 100),
  line_notify  boolean     NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (student_id, course_id)
);
CREATE INDEX enrollments_course_status_idx ON enrollments (course_id, status);

CREATE TABLE enrollment_watched_videos (
  enrollment_id uuid        NOT NULL REFERENCES enrollments(id) ON DELETE CASCADE,
  video_id      uuid        NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  watched_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (enrollment_id, video_id)
);

-- 逐字稿 Leaf 片段：問答檢索的權威來源。
CREATE TABLE video_segments (
  id                   uuid PRIMARY KEY,
  course_id            uuid        REFERENCES courses(id) ON DELETE CASCADE,
  chunk_id             text        NOT NULL UNIQUE,
  video_id             uuid        NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  start_sec            integer     CHECK (start_sec >= 0),
  end_sec              integer     CHECK (end_sec >= 0),
  text                 text,
  embedding            real[]      NOT NULL DEFAULT '{}',
  embedding_provider   text,
  embedding_model      text,
  embedding_dimension  integer,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX video_segments_video_idx ON video_segments (video_id, start_sec, chunk_id);

CREATE TABLE video_segments_parent (
  id                 uuid PRIMARY KEY,
  course_id          uuid        REFERENCES courses(id) ON DELETE CASCADE,
  parent_id          text        NOT NULL UNIQUE,
  video_id           uuid        NOT NULL REFERENCES videos(id) ON DELETE CASCADE,
  child_chunk_ids    text[]      NOT NULL CHECK (cardinality(child_chunk_ids) > 0),
  start_sec          integer     CHECK (start_sec >= 0),
  end_sec            integer     CHECK (end_sec >= 0),
  text               text        NOT NULL DEFAULT '',
  embedding          real[]      NOT NULL DEFAULT '{}',
  generation_version integer     NOT NULL DEFAULT 1,
  is_active          boolean     NOT NULL DEFAULT true,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX video_segments_parent_video_idx ON video_segments_parent (video_id, is_active);

CREATE TABLE conversations (
  id         uuid PRIMARY KEY,
  user_id    uuid        NOT NULL REFERENCES users(id),
  course_id  uuid        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  title      text        NOT NULL DEFAULT '新對話' CHECK (length(title) <= 120),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX conversations_user_course_idx ON conversations (user_id, course_id, updated_at DESC);

CREATE TABLE messages (
  id                    uuid PRIMARY KEY,
  conversation_id       uuid        NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role                  text        NOT NULL CHECK (role IN ('user','assistant')),
  content               text        NOT NULL DEFAULT '',
  status                text        NOT NULL DEFAULT 'completed' CHECK (status IN ('pending','completed','failed')),
  reply_to_message_id   uuid        REFERENCES messages(id) ON DELETE SET NULL,
  error_code            text,
  answer_status         text,
  from_cache            boolean     NOT NULL DEFAULT false,
  sources               jsonb       NOT NULL DEFAULT '[]',   -- 回答當下的引用快照（影片標題、時間點、片段文字）
  standalone_question   text,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_conversation_idx ON messages (conversation_id, id);

-- 一次提問一筆最終結果；每日上限與月配額都以此表計數。
CREATE TABLE questions (
  id                  uuid PRIMARY KEY,
  user_id             uuid        NOT NULL REFERENCES users(id),
  course_id           uuid        REFERENCES courses(id) ON DELETE SET NULL,   -- 課程刪除後保留提問紀錄（月配額以此計數）
  question            text        NOT NULL,
  answer              text        NOT NULL DEFAULT '',
  status              text        NOT NULL DEFAULT 'answered' CHECK (status IN ('answered','no_match','failed')),
  source              text        NOT NULL DEFAULT 'api' CHECK (source IN ('api','line','debug')),
  from_cache          boolean     NOT NULL DEFAULT false,
  ai_called           boolean     NOT NULL DEFAULT false,
  match_count         integer     NOT NULL DEFAULT 0 CHECK (match_count >= 0),
  top_segment_id      text,
  matches             jsonb       NOT NULL DEFAULT '[]',
  error_code          text,
  question_embedding  real[]      NOT NULL DEFAULT '{}',
  asked_at            timestamptz NOT NULL DEFAULT now(),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX questions_user_asked_idx ON questions (user_id, asked_at DESC);
CREATE INDEX questions_course_asked_idx ON questions (course_id, asked_at DESC);
CREATE INDEX questions_top_segment_idx ON questions (top_segment_id);

CREATE TABLE faqs (
  id                  uuid PRIMARY KEY,
  course_id           uuid        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  question            text        NOT NULL,
  normalized          text        NOT NULL,
  answer              text        NOT NULL,
  matches             jsonb       NOT NULL DEFAULT '[]',
  question_embedding  real[]      NOT NULL DEFAULT '{}',
  hit_count           integer     NOT NULL DEFAULT 0 CHECK (hit_count >= 0),
  last_hit_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, normalized)
);

CREATE TABLE notifications (
  id            uuid PRIMARY KEY,
  recipient_id  uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  source        text        NOT NULL CHECK (source IN ('video_completed','system_maintenance','short_asset_rejected')),
  title         text        NOT NULL CHECK (length(title) BETWEEN 1 AND 120),
  content       text        NOT NULL CHECK (length(content) BETWEEN 1 AND 2000),
  urgent        boolean     NOT NULL DEFAULT false,
  read_at       timestamptz,
  created_by    uuid        REFERENCES users(id) ON DELETE SET NULL,
  course_ids    uuid[]      NOT NULL DEFAULT '{}',
  video_id      uuid,
  script_id     uuid,
  dedupe_key    text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX notifications_recipient_idx ON notifications (recipient_id, created_at DESC, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (recipient_id) WHERE read_at IS NULL;
-- 同一事件對同一收件者只通知一次；系統公告不帶去重鍵。
CREATE UNIQUE INDEX notifications_dedupe_uq ON notifications (recipient_id, dedupe_key) WHERE dedupe_key IS NOT NULL;

CREATE TABLE feedback (
  id                 uuid PRIMARY KEY,
  user_id            uuid        NOT NULL REFERENCES users(id),
  role               text        NOT NULL CHECK (role IN ('admin','teacher','student')),
  category           text        NOT NULL CHECK (category IN ('login_account','course_video','ai_qa','line_bot','shorts','ui_operation','other')),
  severity           text        NOT NULL CHECK (severity IN ('blocking','partial','minor')),
  description        text        NOT NULL CHECK (length(description) BETWEEN 1 AND 2000),
  page_context       text,
  course_video_name  text        CHECK (length(course_video_name) <= 200),
  status             text        NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved','closed')),
  admin_note         text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_status_idx ON feedback (status, created_at DESC);
CREATE INDEX feedback_user_idx ON feedback (user_id);

CREATE TABLE feedback_attachments (
  id            uuid PRIMARY KEY,
  feedback_id   uuid        REFERENCES feedback(id) ON DELETE CASCADE,
  mime_type     text        NOT NULL,
  size          integer     NOT NULL,
  original_name text        NOT NULL DEFAULT '',
  data          bytea       NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX feedback_attachments_feedback_idx ON feedback_attachments (feedback_id);

-- 以 Email 為鍵（不存在的 Email 也一視同仁，避免洩漏帳號是否存在）。
CREATE TABLE login_attempts (
  email                 text PRIMARY KEY,
  failures              timestamptz[] NOT NULL DEFAULT '{}',
  locked_until          timestamptz,
  last_reset_request_at timestamptz,
  expire_at             timestamptz NOT NULL DEFAULT (now() + interval '24 hours')
);
CREATE INDEX login_attempts_expire_idx ON login_attempts (expire_at);

-- 使用紀錄屬稽核歷史，不設自動清除。
CREATE TABLE usage_logs (
  id           uuid PRIMARY KEY,
  user_id      uuid        NOT NULL REFERENCES users(id),
  course_id    uuid        REFERENCES courses(id) ON DELETE SET NULL,
  event        text        NOT NULL CHECK (event IN ('login','watch','video_open','ask','clip_view','short_script_generate')),
  duration_sec integer     CHECK (duration_sec >= 0),
  metadata     jsonb       NOT NULL DEFAULT '{}',
  occurred_at  timestamptz NOT NULL DEFAULT now(),
  created_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX usage_logs_user_idx ON usage_logs (user_id, occurred_at DESC);
CREATE INDEX usage_logs_course_idx ON usage_logs (course_id);
CREATE INDEX usage_logs_event_idx ON usage_logs (event);

CREATE TABLE line_bind_tokens (
  token       text PRIMARY KEY,
  user_id     uuid        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  course_id   uuid        REFERENCES courses(id) ON DELETE CASCADE,
  expires_at  timestamptz NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX line_bind_tokens_expires_idx ON line_bind_tokens (expires_at);

CREATE TABLE short_scripts (
  id                  uuid PRIMARY KEY,
  course_id           uuid        NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  topic               text        NOT NULL,
  topic_key           text        NOT NULL,
  source_questions    jsonb       NOT NULL DEFAULT '[]',
  selection_reason    jsonb,
  evidence            jsonb       NOT NULL DEFAULT '[]',     -- 凍結當下的證據快照
  evidence_frozen_at  timestamptz,
  status              text        NOT NULL DEFAULT 'evidence_ready' CHECK (status IN ('evidence_ready','generated','changes_requested','approved','dismissed')),
  dismiss_reason      text,
  created_by          uuid        REFERENCES users(id) ON DELETE SET NULL,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  UNIQUE (course_id, topic_key)
);

CREATE TABLE short_script_versions (
  script_id      uuid        NOT NULL REFERENCES short_scripts(id) ON DELETE CASCADE,
  version        integer     NOT NULL CHECK (version >= 1),
  payload        jsonb,                                       -- 模型產出的腳本本體（結構由生成器定義）
  generated_at   timestamptz,
  feedback       text,
  feedback_type  text        CHECK (feedback_type IN ('retrieval','narrative')),
  reviewed_by    uuid        REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at    timestamptz,
  PRIMARY KEY (script_id, version)
);

CREATE TABLE short_assets (
  id                           uuid PRIMARY KEY,
  course_id                    uuid        REFERENCES courses(id) ON DELETE SET NULL,       -- 課程刪除時成品封存保留
  source_script_id             uuid        REFERENCES short_scripts(id) ON DELETE SET NULL, -- 腳本刪除不連帶刪成品
  source_version               integer     NOT NULL DEFAULT 1 CHECK (source_version >= 1),
  file_path                    text,
  file_size                    bigint,
  file_hash                    text,
  title                        text        NOT NULL CHECK (length(btrim(title)) > 0),
  description                  text        NOT NULL DEFAULT '',
  disclosure_ai_generated      boolean     NOT NULL DEFAULT false,
  disclosure_consent           boolean     NOT NULL DEFAULT false,
  disclosure_confirmed_by      uuid        REFERENCES users(id) ON DELETE SET NULL,
  disclosure_confirmed_at      timestamptz,
  yt_status                    text        CHECK (yt_status IN ('uploading','uploaded','failed')),
  yt_error                     text,
  yt_attempt_count             integer     NOT NULL DEFAULT 0,
  yt_retry_safe                boolean     NOT NULL DEFAULT false,
  yt_uploaded_at               timestamptz,
  status                       text        NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','ready','published','archived')),
  review_status                text        NOT NULL DEFAULT 'pending' CHECK (review_status IN ('pending','approved','rejected')),
  reviewed_by                  uuid        REFERENCES users(id) ON DELETE SET NULL,
  reviewed_at                  timestamptz,
  review_reasons               jsonb       NOT NULL DEFAULT '[]',
  generation_version           integer     NOT NULL DEFAULT 1 CHECK (generation_version >= 1),
  reviewed_generation_version  integer     CHECK (reviewed_generation_version >= 1),
  review_history               jsonb       NOT NULL DEFAULT '[]',
  youtube_video_id             text,
  youtube_url                  text,
  youtube_privacy              text        NOT NULL DEFAULT 'unknown' CHECK (youtube_privacy IN ('unknown','public','unlisted','private')),
  youtube_availability         text        NOT NULL DEFAULT 'pending' CHECK (youtube_availability IN ('pending','available','unavailable')),
  published_at                 timestamptz,
  archived_at                  timestamptz,
  archive_reason               text,
  status_before_archive        text,
  uploaded_by                  uuid        NOT NULL REFERENCES users(id),
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX short_assets_wall_idx ON short_assets (course_id, status, published_at DESC, id DESC);
CREATE INDEX short_assets_script_idx ON short_assets (source_script_id);
CREATE UNIQUE INDEX short_assets_youtube_uq ON short_assets (youtube_video_id) WHERE youtube_video_id IS NOT NULL;

-- 管理操作稽核紀錄（資安：誰、何時、對誰、做了什麼）。只新增，不修改、不刪除。
CREATE TABLE audit_log (
  id          uuid PRIMARY KEY,
  actor_id    uuid        REFERENCES users(id) ON DELETE SET NULL,
  actor_email text,
  action      text        NOT NULL,
  target_type text,
  target_id   text,
  detail      jsonb       NOT NULL DEFAULT '{}',
  ip          text,
  occurred_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_log_time_idx ON audit_log (occurred_at DESC);
CREATE INDEX audit_log_actor_idx ON audit_log (actor_id, occurred_at DESC);
