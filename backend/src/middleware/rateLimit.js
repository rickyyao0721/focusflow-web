// 記憶體內固定視窗限流（單一 API 實例）。以來源 IP 計數；位於 Cloudflare 後方時使用 CF-Connecting-IP。
// 多實例部署時應改用共享儲存（例如資料庫或 Redis）。
const hits = new Map();
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (v.reset <= now) hits.delete(k); }, 60_000).unref();

export const clientIp = (req) => (req.app.get('trust proxy') && req.headers['cf-connecting-ip']) || req.ip || 'unknown';

export function rateLimit({ name, windowMs, max, enabled = () => true }) {
  return (req, res, next) => {
    if (!enabled()) return next();
    const key = `${name}:${clientIp(req)}`;
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset <= now) { h = { count: 0, reset: now + windowMs }; hits.set(key, h); }
    h.count += 1;
    res.set({ 'RateLimit-Limit': String(max), 'RateLimit-Remaining': String(Math.max(0, max - h.count)), 'RateLimit-Reset': String(Math.ceil((h.reset - now) / 1000)) });
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ success: false, error: { code: 'RATE_LIMITED', message: '請求過於頻繁，請稍後再試' } });
    }
    return next();
  };
}
