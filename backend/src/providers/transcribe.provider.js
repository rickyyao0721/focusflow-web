// Mock 語音轉錄：不做真實語音辨識。若教師提供逐字稿文字則照其切分；否則產生標示為示範的占位片段，
// 讓處理流程、狀態與檢索資料結構可完整展示。正式環境由 STT Pipeline 取代（透過 /api/internal 回報）。
const SEG = 20;

function parseTime(s) {
  const m = /^\[?(\d{1,3}):(\d{2})\]?\s*/.exec(s);
  return m ? { sec: Number(m[1]) * 60 + Number(m[2]), rest: s.slice(m[0].length) } : null;
}

// 把過長的段落依句讀切細（先依句號／問號等，過長再依逗號），每段約 maxChars 字以內。
// 子段落的時間依字數比例「推估」分配（沒有逐字時間戳時只能如此），所以是近似值，不是真實的語音時間點。
export function splitSegment(seg, maxChars = 36) {
  const text = String(seg.text ?? '').trim();
  const chars = [...text];
  if (chars.length <= maxChars) return [seg];
  const pieces = [];
  for (const sentence of text.split(/(?<=[。！？!?；;\n])/)) {
    if ([...sentence].length <= maxChars) { pieces.push(sentence); continue; }
    let buf = '';
    for (const clause of sentence.split(/(?<=[，,、：:])/)) {
      if (buf && [...buf].length + [...clause].length > maxChars) { pieces.push(buf); buf = ''; }
      buf += clause;
    }
    if (buf) pieces.push(buf);
  }
  // 太短的尾巴併回前一段，避免出現只有幾個字的碎片。
  const merged = [];
  for (const p of pieces.map((x) => x.trim()).filter(Boolean)) {
    if (merged.length && [...p].length < 6) merged[merged.length - 1] += p; else merged.push(p);
  }
  if (merged.length <= 1) return [seg];
  const total = merged.reduce((n, p) => n + [...p].length, 0);
  const start = Number(seg.startSec) || 0;
  const span = Math.max(1, (Number(seg.endSec) || start + SEG) - start);
  let used = 0;
  return merged.map((p, i) => {
    const a = start + Math.round((used / total) * span);
    used += [...p].length;
    const b = i === merged.length - 1 ? start + span : start + Math.round((used / total) * span);
    return { startSec: a, endSec: Math.max(b, a + 1), text: p };
  });
}
export const splitSegments = (segs, maxChars) => segs.flatMap((s) => splitSegment(s, maxChars));

export function parseTranscript(text) {
  const lines = String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out = [];
  let cursor = 0;
  for (const line of lines) {
    const t = parseTime(line);
    const start = t ? t.sec : cursor;
    const body = (t ? t.rest : line).trim();
    if (!body) continue;
    out.push({ startSec: start, text: body });
    cursor = start + SEG;
  }
  return out.map((s, i) => ({ ...s, endSec: out[i + 1] ? Math.max(out[i + 1].startSec, s.startSec + 1) : s.startSec + SEG }));
}

export const transcribeProvider = {
  name: 'mock-transcribe',
  async transcribe({ title, transcriptText, durationSec }) {
    const parsed = splitSegments(parseTranscript(transcriptText));
    if (parsed.length) return parsed;
    const n = Math.max(2, Math.min(6, Math.round((durationSec || 120) / 60)));
    return Array.from({ length: n }, (_, i) => ({
      startSec: i * SEG,
      endSec: (i + 1) * SEG,
      text: `（示範轉錄）《${title}》第 ${i + 1} 段內容。這是模擬的逐字稿占位文字，並非真實語音辨識結果。`,
    }));
  },
};
