import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import swaggerUi from 'swagger-ui-express';
import * as yaml from 'js-yaml';
import { dbPing } from './db.js';
import { config } from './config.js';
import { mountRoutes } from './routes/index.js';
import { rateLimit } from './middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './middleware/error.js';

const here = path.dirname(fileURLToPath(import.meta.url));
export const openapiPath = path.resolve(here, '../openapi.yaml');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // 位於反向代理（TLS 終止）之後時，設定 TRUST_PROXY（例如 1）才能正確判讀 X-Forwarded-Proto。
  if (config.trustProxy) app.set('trust proxy', /^\d+$/.test(config.trustProxy) ? Number(config.trustProxy) : config.trustProxy);
  // NFR-12：正式環境只以 HTTPS 提供服務；/health 例外，供負載平衡器探測。每次請求才讀設定，方便測試切換。
  app.use((req, res, next) => {
    if (!config.forceHttps || req.secure || req.path === '/health') return next();
    if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(308, `https://${req.headers.host}${req.originalUrl}`);
    return res.status(426).json({ success: false, error: { code: 'HTTPS_REQUIRED', message: '請改用 HTTPS 連線' } });
  });
  app.use(cors({ origin: config.corsOrigins }));
  app.use((_req, res, next) => {
    res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'no-referrer', 'Cross-Origin-Resource-Policy': 'same-site', 'Permissions-Policy': 'camera=(), microphone=(), geolocation=()' });
    if (config.forceHttps) res.set('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  });
  // 限流：全站 API 與登入／重設密碼端點（防暴力破解）；LINE Webhook 由 LINE 伺服器呼叫，不限。
  const on = () => config.rateLimit.enabled;
  app.use('/api/auth', rateLimit({ name: 'auth', windowMs: 10 * 60_000, max: config.rateLimit.authPer10Min, enabled: on }));
  app.use('/api', (req, res, next) => (req.path.startsWith('/line/webhook') ? next() : rateLimit({ name: 'api', windowMs: 60_000, max: config.rateLimit.apiPerMinute, enabled: on })(req, res, next)));
  // 保留原始 body：LINE Webhook 須以原始位元組驗簽（NFR-02）。
  app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { req.rawBody = buf; } }));

  app.get('/health', async (_req, res) => {
    const up = await dbPing();
    res.status(up ? 200 : 503).json({ success: up, data: { status: up ? 'ok' : 'degraded', db: up ? 'up' : 'down' } });
  });
  if (fs.existsSync(openapiPath)) {
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(yaml.load(fs.readFileSync(openapiPath, 'utf8'))));
  }
  mountRoutes(app);
  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
