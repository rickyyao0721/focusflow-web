import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { startTestEnv } from './helpers.js';
import { providers } from '../src/providers/index.js';

let env, admin, teacher;
before(async () => { env = await startTestEnv(); admin = await env.loginAs('admin@test.com', 'admin'); teacher = await env.loginAs('teacher@test.com', 'teacher'); });
after(async () => { await env.stop(); });

test('後台 AI 設定：只有管理員可讀寫；預設為 mock；不回傳金鑰', async () => {
  assert.equal((await env.api('GET', '/api/admin/ai-settings', { token: teacher })).status, 403);
  const r = await env.api('GET', '/api/admin/ai-settings', { token: admin });
  assert.equal(r.status, 200);
  assert.equal(r.body.data.settings.provider, 'mock');
  assert.equal(JSON.stringify(r.body).includes('AQ.'), false);
  assert.match(providers.answer.name, /^mock/);
});

test('後台 AI 設定：驗證輸入、無金鑰不可啟用 Gemini、可儲存模型並寫入稽核', async () => {
  const had = process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_API_KEY;
  try {
    const put = (body) => env.api('PUT', '/api/admin/ai-settings', { token: admin, body });
    assert.equal((await put({ provider: 'evil' })).status, 400);
    assert.equal((await put({ answerModel: '../x' })).status, 400);
    assert.equal((await put({ provider: 'gemini' })).body.error.code, 'AI_KEY_MISSING');
    const ok = await put({ answerModel: 'gemini-test-a', scriptModel: 'gemini-test-b' });
    assert.equal(ok.status, 200);
    assert.equal(ok.body.data.settings.answerModel, 'gemini-test-a');
    assert.equal((await env.api('GET', '/api/admin/ai-settings', { token: admin })).body.data.settings.scriptModel, 'gemini-test-b');
    const { count } = await import('./db.js');
    assert.equal(await count('audit_log', { action: 'ai_settings.update' }), 1);
  } finally { if (had) process.env.GEMINI_API_KEY = had; }
});
