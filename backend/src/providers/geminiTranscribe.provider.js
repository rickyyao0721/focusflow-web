import { generateJson, uploadFile, deleteFile } from './gemini.client.js';

const MIME = { '.mp4': 'video/mp4', '.mov': 'video/quicktime' };

const mmss = (v) => {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  const m = /^(?:(\d+):)?(\d{1,3}):(\d{2})(?:\.\d+)?$/.exec(String(v ?? '').trim());
  return m ? Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
};

// 把模型輸出整理成合法片段：時間遞增、end>start、文字非空。
export function normalizeSegments(raw, maxSec = Infinity) {
  const list = (Array.isArray(raw) ? raw : []).map((x) => ({ start: mmss(x?.start ?? x?.startSec), end: mmss(x?.end ?? x?.endSec), text: String(x?.text ?? '').trim() }))
    .filter((x) => x.text && x.start !== null && x.start >= 0 && x.start <= maxSec)
    .sort((a, b) => a.start - b.start);
  return list.map((x, i) => {
    const next = list[i + 1]?.start;
    let end = x.end !== null && x.end > x.start ? x.end : (next ?? x.start + 20);
    if (next !== undefined && end > next) end = Math.max(next, x.start + 1);
    return { startSec: Math.floor(x.start), endSec: Math.max(Math.ceil(end), Math.floor(x.start) + 1), text: x.text.slice(0, 1000) };
  });
}

const SYSTEM = '你是專業的課程逐字稿員。依影片中的語音逐字轉錄，保留原語言（中文一律用繁體中文）；不要摘要、不要加入影片沒有說的內容、不要翻譯。每段約 10 到 30 秒、以完整句子為單位。時間必須是影片實際播放時間，格式 "MM:SS"（超過一小時用 "H:MM:SS"）。只輸出 JSON：{"durationSec": number, "segments": [{"start": "MM:SS", "end": "MM:SS", "text": string}]}。聽不清楚的地方略過，不要猜測。';

export function geminiTranscribe(getModel) {
  return {
    name: 'gemini-transcribe',
    // video：{ title, sourceType, youtubeVideoId, filePath, fileName }。回傳 { segments, durationSec }。
    async transcribeVideo(video) {
      const model = getModel();
      let media; let remote = null;
      if (video.sourceType === 'youtube') {
        media = { file_data: { file_uri: `https://www.youtube.com/watch?v=${video.youtubeVideoId}` } };
      } else {
        const ext = (String(video.fileName || video.filePath).match(/\.[A-Za-z0-9]+$/)?.[0] ?? '').toLowerCase();
        if (!MIME[ext]) throw Object.assign(new Error('語音轉文字目前支援 MP4、MOV；MKV 請先轉成 MP4 再上傳'), { code: 'UNSUPPORTED_FORMAT' });
        remote = await uploadFile(video.filePath, MIME[ext], video.title);
        media = { file_data: { mime_type: remote.mimeType, file_uri: remote.uri } };
      }
      try {
        const r = await generateJson({ model, system: SYSTEM, prompt: `影片標題：${video.title}\n請輸出完整逐字稿。`, temperature: 0, mediaParts: [media], timeoutMs: 15 * 60_000 });
        const durationSec = Number(r.durationSec) > 0 ? Math.round(Number(r.durationSec)) : null;
        const segments = normalizeSegments(r.segments, durationSec ? durationSec + 5 : Infinity);
        if (!segments.length) throw Object.assign(new Error('模型沒有辨識出任何語音內容'), { code: 'EMPTY_TRANSCRIPT' });
        return { segments, durationSec: durationSec ?? segments.at(-1).endSec };
      } finally {
        if (remote) await deleteFile(remote.name);
      }
    },
  };
}
