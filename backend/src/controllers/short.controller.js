import fs from 'node:fs';
import { ok } from '../utils/http.js';
import * as scripts from '../services/shortScript.service.js';
import * as assets from '../services/shortAsset.service.js';

export const candidates = async (req, res) => ok(res, { items: await scripts.listCandidates(req.user, req.params.courseId) });
export const createScript = async (req, res) => ok(res, { script: await scripts.createScript(req.user, req.params.courseId, req.body ?? {}) }, 201);
export const listScripts = async (req, res) => ok(res, { items: await scripts.listScripts(req.user, req.params.courseId) });
export const getScript = async (req, res) => ok(res, { script: await scripts.getScript(req.user, req.params.scriptId) });
export const generate = async (req, res) => ok(res, { script: await scripts.generateScript(req.user, req.params.scriptId) });
export const reviewScript = async (req, res) => ok(res, { script: await scripts.reviewScript(req.user, req.params.scriptId, req.body ?? {}) });

export const uploadAsset = async (req, res) => ok(res, { asset: await assets.uploadAsset(req.user, req.params.scriptId, req.file, req.body ?? {}) }, 201);
export const listAssets = async (req, res) => ok(res, { items: await assets.listAssets(req.user, req.params.courseId) });
export const getAsset = async (req, res) => ok(res, { asset: await assets.getAsset(req.user, req.params.assetId) });
export const reviewAsset = async (req, res) => ok(res, { asset: await assets.reviewAsset(req.user, req.params.assetId, req.body ?? {}) });
export const retryUpload = async (req, res) => ok(res, { asset: await assets.retryUpload(req.user, req.params.assetId) });
export const wall = async (req, res) => ok(res, await assets.listStudentShorts(req.user, req.query));
export const view = async (req, res) => ok(res, await assets.recordView(req.user, req.params.assetId));
export const file = async (req, res) => {
  const f = await assets.openFile(req.user, req.params.assetId);
  const range = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range || '');
  res.set({ 'Content-Type': f.type, 'Accept-Ranges': 'bytes', 'Cache-Control': 'private, no-store' });
  if (range) {
    const start = range[1] === '' ? f.size - Number(range[2]) : Number(range[1]);
    const end = Math.min(range[1] !== '' && range[2] !== '' ? Number(range[2]) : f.size - 1, f.size - 1);
    if (!(start >= 0) || start > end) { res.status(416).set('Content-Range', `bytes */${f.size}`).end(); return; }
    res.status(206).set({ 'Content-Range': `bytes ${start}-${end}/${f.size}`, 'Content-Length': end - start + 1 });
    fs.createReadStream(f.path, { start, end }).pipe(res);
    return;
  }
  res.set('Content-Length', f.size);
  fs.createReadStream(f.path).pipe(res);
};
