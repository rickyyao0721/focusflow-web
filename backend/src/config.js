import 'dotenv/config';

const int = (v, d) => (v !== undefined && v !== '' && !Number.isNaN(Number(v)) ? Number(v) : d);

const bool = (v, d) => (v === undefined || v === '' ? d : ['1', 'true', 'yes', 'on'].includes(String(v).toLowerCase()));
const isTest = process.env.NODE_ENV === 'test';

// 預設值皆來自系統手冊 5-1 節，部署時可由環境變數調整。
export const config = {
  isProduction: process.env.NODE_ENV === 'production',
  forceHttps: bool(process.env.FORCE_HTTPS, process.env.NODE_ENV === 'production'),
  trustProxy: process.env.TRUST_PROXY || '',
  port: int(process.env.PORT, 4000),
  databaseUrl: process.env.DATABASE_URL || '',
  dbSsl: bool(process.env.DATABASE_SSL, false),
  rateLimit: { enabled: bool(process.env.RATE_LIMIT_ENABLED, process.env.NODE_ENV === 'production'), apiPerMinute: int(process.env.RATE_LIMIT_API_PER_MIN, 600), authPer10Min: int(process.env.RATE_LIMIT_AUTH_PER_10MIN, 40) },
  jwtSecret: process.env.JWT_SECRET || 'dev-only-change-me',
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '7d',
  corsOrigins: (process.env.CORS_ORIGINS || 'http://localhost:5173').split(',').map((s) => s.trim()).filter(Boolean),
  login: {
    maxFailures: int(process.env.LOGIN_MAX_FAILURES, 5),
    windowMinutes: int(process.env.LOGIN_WINDOW_MINUTES, 15),
    lockMinutes: int(process.env.LOGIN_LOCK_MINUTES, 15),
  },
  passwordReset: {
    ttlMinutes: int(process.env.RESET_CODE_TTL_MINUTES, 10),
    maxAttempts: int(process.env.RESET_MAX_ATTEMPTS, 5),
    resendSeconds: int(process.env.RESET_RESEND_SECONDS, 60),
  },
  avatarMaxBytes: int(process.env.AVATAR_MAX_BYTES, 1024 * 1024),
  passwordMinLength: 8,
  tzOffsetMinutes: int(process.env.TZ_OFFSET_MINUTES, 480), // 每日提問上限以台灣時間（UTC+8）換日
  video: {
    maxBytes: int(process.env.VIDEO_MAX_BYTES, 500 * 1024 * 1024),
    batchMax: int(process.env.VIDEO_BATCH_MAX, 10),
    uploadDir: process.env.UPLOAD_DIR || '', // 空字串＝使用 backend/uploads（測試會改為暫存目錄）
    // auto：後端內建 mock 處理器自動推進狀態；manual：只由 /api/internal 回報推進（真實 Pipeline 或測試）
    processingMode: process.env.VIDEO_PROCESSING_MODE || (isTest ? 'manual' : 'auto'),
    processingDelayMs: int(process.env.VIDEO_PROCESSING_DELAY_MS, 1500),
    processingSecret: process.env.PROCESSING_SECRET || 'dev-processing-secret',
    youtubeUploadEnabled: bool(process.env.YOUTUBE_UPLOAD_ENABLED, false),
    youtubeMaxAttempts: int(process.env.YOUTUBE_UPLOAD_MAX_ATTEMPTS, 3),
  },
  qa: {
    questionMaxLength: int(process.env.QA_QUESTION_MAX_LENGTH, 50),
    dailyLimit: int(process.env.QA_DAILY_LIMIT, 5),
    monthlyGlobalQuota: int(process.env.QA_MONTHLY_GLOBAL_QUOTA, 5000),
    monthlyUserQuota: int(process.env.QA_MONTHLY_USER_QUOTA, 200),
    faqSimilarity: Number(process.env.QA_FAQ_SIMILARITY || 0.95),
    retrievalMinScore: Number(process.env.QA_MIN_SCORE || 0.5),
    // 真實（Gemini）向量的門檻：餘弦相似度與 FAQ 快取命中；實測後調整
    semanticMinScore: Number(process.env.QA_SEMANTIC_MIN_SCORE || 0.55),
    faqSemanticSimilarity: Number(process.env.QA_FAQ_SEMANTIC_SIMILARITY || 0.93),
    topK: int(process.env.QA_TOP_K, 15), // 手冊：檢索 15 段交給回答生成
    maxConversationTurns: int(process.env.MAX_CONVERSATION_TURNS, 4),
    // Parent 階層式檢索：預設關閉，此時只使用 Leaf 片段（手冊 7-2）。
    hierarchicalEnabled: bool(process.env.HIERARCHICAL_RETRIEVAL_ENABLED, false),
    parentSize: int(process.env.HIERARCHY_PARENT_SIZE, 4), // 每個 Parent 聚合的 Leaf 數
    parentTopK: int(process.env.QA_PARENT_TOP_K, 3),
  },
  publicBaseUrl: process.env.PUBLIC_BASE_URL || 'http://localhost:5173',
  line: {
    channelSecret: process.env.LINE_CHANNEL_SECRET || '',
    channelAccessToken: process.env.LINE_CHANNEL_ACCESS_TOKEN || '',
    botBasicId: process.env.LINE_BOT_BASIC_ID || '', // 例如 @123abcde，用於課程頁 QR Code
    bindTtlMinutes: 10,
    maxCourses: 4,
  },
  features: {
    // 手冊 7-4：預設關閉；關閉時相關路由回 404。開發模式（dev.js）預設開啟以便展示。
    shortScript: bool(process.env.SHORT_SCRIPT_AUTOMATION_ENABLED, isTest),
  },
  shorts: { evidenceMax: 8, minAsks: int(process.env.SHORT_MIN_ASKS, 2), evidenceMin: int(process.env.SHORT_EVIDENCE_MIN, 2), maxGenerateAttempts: 2 },
  feedback: { maxAttachments: 3, maxAttachmentBytes: 10 * 1024 * 1024 },
  feedbackFormUrl: process.env.FEEDBACK_FORM_URL || '',
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: int(process.env.SMTP_PORT, 587),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.SMTP_FROM || 'FocusFlow <no-reply@example.com>',
  },
};
