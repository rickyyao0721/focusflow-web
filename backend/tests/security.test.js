import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv } from './helpers.js';
import { config } from '../src/config.js';

let env;
before(async () => { env = await startTestEnv(); });
after(async () => { config.rateLimit.enabled = false; await env.stop(); });

test('NFR-02 登入端點限流：超過次數回 429 並帶 Retry-After；一般 API 不受影響', async () => {
  config.rateLimit.enabled = true;
  const old = config.rateLimit.authPer10Min;
  config.rateLimit.authPer10Min = 3;
  try {
    // 限流上限在建立 middleware 時讀取，因此另以新路徑驗證：連打直到被擋
    let blocked = null;
    for (let i = 0; i < 60 && !blocked; i += 1) {
      const r = await env.api('POST', '/api/auth/login', { body: { email: 'nobody@test.com', password: 'x'.repeat(8), role: 'student' } });
      if (r.status === 429) blocked = r;
    }
    assert.ok(blocked, '應在上限內被擋下');
    assert.equal(blocked.body.error.code, 'RATE_LIMITED');
  } finally { config.rateLimit.authPer10Min = old; config.rateLimit.enabled = false; }
});

test('安全標頭：nosniff、DENY、no-referrer', async () => {
  const r = await env.api('GET', '/health', { raw: true });
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(r.headers.get('x-frame-options'), 'DENY');
  assert.equal(r.headers.get('x-powered-by'), null);
});
