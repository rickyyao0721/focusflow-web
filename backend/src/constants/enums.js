export const ROLES = Object.freeze({ ADMIN: 'admin', TEACHER: 'teacher', STUDENT: 'student' });
export const ROLE_LIST = Object.values(ROLES);

export const AVATAR_MIME = Object.freeze(['image/jpeg', 'image/png', 'image/webp']);

export const NOTIFICATION_SOURCES = Object.freeze([
  'video_completed',
  'system_maintenance',
  'short_asset_rejected',
]);

export const USAGE_EVENTS = Object.freeze([
  'login',
  'watch',
  'video_open',
  'ask',
  'clip_view',
  'short_script_generate',
]);

export const COURSE_STATUS = Object.freeze({ DRAFT: 'draft', PUBLISHED: 'published', ARCHIVED: 'archived' });
export const COURSE_STATUS_LIST = Object.values(COURSE_STATUS);

export const ENROLLMENT_STATUS = Object.freeze({ ACTIVE: 'active', REVOKED: 'revoked' });
export const ENROLLMENT_STATUS_LIST = Object.values(ENROLLMENT_STATUS);

// FR-06：名單匯入單次上限
export const IMPORT_MAX_ROWS = 200;

export const VIDEO_SOURCE = Object.freeze({ UPLOAD: 'upload', EXTERNAL_URL: 'external_url', YOUTUBE: 'youtube' });
export const VIDEO_SOURCE_LIST = Object.values(VIDEO_SOURCE);
export const PROCESSING = Object.freeze({ QUEUED: 'queued', PROCESSING: 'processing', COMPLETED: 'completed', FAILED: 'failed' });
export const PROCESSING_LIST = Object.values(PROCESSING);
export const BATCH_STATUS_LIST = ['creating', 'processing', 'completed', 'partial', 'failed'];
export const ITEM_UPLOAD_STATUS = ['uploaded', 'duplicate', 'failed'];
export const YT_UPLOAD_STATUS = ['uploading', 'uploaded', 'failed'];
export const VIDEO_EXTENSIONS = Object.freeze(['.mp4', '.mov', '.mkv']);

export const QUESTION_STATUS_LIST = ['answered', 'no_match', 'failed'];
export const QUESTION_SOURCE_LIST = ['api', 'line', 'debug'];
export const MESSAGE_ROLES = ['user', 'assistant'];
export const MESSAGE_STATUS = ['pending', 'completed', 'failed'];

export const FEEDBACK_CATEGORIES = Object.freeze(['login_account', 'course_video', 'ai_qa', 'line_bot', 'shorts', 'ui_operation', 'other']);
export const FEEDBACK_SEVERITIES = Object.freeze(['blocking', 'partial', 'minor']);
export const FEEDBACK_STATUSES = Object.freeze(['open', 'in_progress', 'resolved', 'closed']);

export const SCRIPT_STATUS = Object.freeze({ EVIDENCE_READY: 'evidence_ready', GENERATED: 'generated', CHANGES_REQUESTED: 'changes_requested', APPROVED: 'approved', DISMISSED: 'dismissed' });
export const SCRIPT_STATUS_LIST = Object.values(SCRIPT_STATUS);
export const ASSET_STATUS_LIST = ['draft', 'ready', 'published', 'archived'];
export const REVIEW_STATUS_LIST = ['pending', 'approved', 'rejected'];
export const REJECT_REASONS = Object.freeze(['content_error', 'ai_disclosure', 'quality', 'inappropriate', 'other']);
