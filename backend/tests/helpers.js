process.env.NODE_ENV = 'test';
import { createApp } from '../src/app.js';
import { connectDb, disconnectDb } from '../src/db.js';
import { seedBase, SEED_PASSWORD } from '../src/seed.js';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../src/config.js';

export { SEED_PASSWORD };

export async function startTestEnv() {
  config.video.uploadDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-uploads-'));
  config.video.processingMode = 'manual';
  await connectDb('pglite://memory');
  const app = createApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const base = `http://127.0.0.1:${server.address().port}`;

  async function api(method, path, { token, body, form, raw, headers: extra } = {}) {
    const headers = { ...(extra || {}) };
    if (token) headers.Authorization = `Bearer ${token}`;
    let payload;
    if (form) payload = form;
    else if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(base + path, { method, headers, body: payload });
    if (raw) return res;
    const text = await res.text();
    let json = null;
    try {
      json = JSON.parse(text);
    } catch { /* non-json */ }
    return { status: res.status, body: json };
  }

  const seeded = await seedBase();
  async function loginAs(email, role) {
    const r = await api('POST', role === 'admin' ? '/api/auth/admin/login' : '/api/auth/login', {
      body: { email, password: SEED_PASSWORD, role },
    });
    return r.body.data.token;
  }

  async function stop() {
    await new Promise((r) => server.close(r));
    await disconnectDb();
    fs.rmSync(config.video.uploadDir, { recursive: true, force: true });
  }
  return { api, seeded, loginAs, stop, app };
}

// 測試用的最小「影片」位元組：mp4/mov 的 ftyp 標頭或 mkv 的 EBML 標頭。
export const fakeMp4 = (seed = 'a', extra = 0) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.from(String(seed).padEnd(40, '.')), Buffer.alloc(extra, 7)]);
export const fakeMkv = (seed = 'a') => Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(String(seed).padEnd(40, '.'))]);
export function videoForm(entries, extra = {}) {
  const form = new FormData();
  for (const e of entries) form.append('files', new Blob([e.data], { type: 'video/mp4' }), e.name);
  for (const [k, v] of Object.entries(extra)) form.append(k, typeof v === 'string' ? v : JSON.stringify(v));
  return form;
}
export const SECRET = { 'x-processing-secret': 'dev-processing-secret' };
