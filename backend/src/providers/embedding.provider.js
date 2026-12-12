// Mock 向量與關鍵詞比對：不呼叫任何外部服務。以「字元二元組雜湊」產生固定維度向量，
// 並提供關鍵詞覆蓋率作為檢索相關度。正式環境應換成真實 embedding 供應商（同一介面）。
export const DIM = 128;
const STOP = ['告訴我', '想知道', '到底', '意思', '一些', '幫我', '知道', '為什麼', '請問', '什麼', '怎麼', '如何', '可以', '是否', '哪些', '哪個', '一下', '說明', '解釋', '告訴', '嗎', '呢', '吧', '啊', '的', '了', '是', '在', '和', '與', '有', '我', '你', '它', '請', '要', '會', '能', '呀', '這', '那', '個'];

export function normalizeText(text) {
  return String(text ?? '').toLowerCase().replace(/[\s\p{P}\p{S}]+/gu, ' ').trim();
}

const EN_STOP = new Set(['what', 'whats', 'is', 'are', 'was', 'were', 'the', 'a', 'an', 'how', 'do', 'does', 'did', 'to', 'of', 'in', 'on', 'at', 'and', 'or', 'for', 'can', 'could', 'you', 'me', 'my', 'please', 'tell', 'explain', 'about', 'why', 'when', 'which', 'who', 'it', 'its', 'this', 'that', 'these', 'those', 'i', 'we', 'with', 'be', 'by', 'from', 'as', 'there', 'any', 'some', 'should', 'would', 'will']);

export function keywords(text) {
  let t = normalizeText(text);
  for (const w of STOP) t = t.split(w).join(' ');
  const out = new Set();
  // 英數字與中文交界處分開（例如「SQL是什麼」「JOIN的用途」）
  for (const part of t.replace(/([a-z0-9]+)/g, ' $1 ').split(/\s+/).filter(Boolean)) {
    if (/^[a-z0-9]+$/.test(part)) { if (!EN_STOP.has(part) && (part.length > 1 || /\d/.test(part))) out.add(part); continue; }
    const chars = [...part];
    if (chars.length === 1) out.add(chars[0]);
    for (let i = 0; i < chars.length - 1; i += 1) out.add(chars[i] + chars[i + 1]);
  }
  return out;
}

function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % DIM;
}

export function embedText(text) {
  const v = new Array(DIM).fill(0);
  const t = normalizeText(text).replace(/ /g, '');
  const chars = [...t];
  for (let i = 0; i < chars.length - 1; i += 1) v[hash(chars[i] + chars[i + 1])] += 1;
  if (chars.length === 1) v[hash(chars[0])] += 1;
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0)) || 1;
  return v.map((x) => x / norm);
}

export const cosine = (a, b) => {
  if (!a?.length || a.length !== b?.length) return 0;
  let s = 0;
  for (let i = 0; i < a.length; i += 1) s += a[i] * b[i];
  return s;
};

// 檢索評分（mock）：只拿「課程內容裡真的出現過的詞」來衡量問題，因此客套話、語助詞不會稀釋分數；
// 問題裡完全沒有任何詞出現在課程內容中（例如問天氣）就視為無關。分數 = 命中的詞 ÷ 已知詞。
export function scoreSegments(query, qVec, segments) {
  if (qVec.length !== DIM) return scoreSemantic(query, qVec, segments);
  const qk = keywords(query);
  const segKs = segments.map((s) => keywords(s.text));
  const corpus = new Set();
  for (const k of segKs) for (const x of k) corpus.add(x);
  let known = [...qk].filter((k) => corpus.has(k));
  const strong = known.filter((k) => [...k].length >= 2);
  if (strong.length) known = strong; // 有多字詞時，忽略單字（避免「用」「做」這類字造成誤命中）
  return segments.map((s, i) => {
    const hit = known.filter((k) => segKs[i].has(k)).length;
    const coverage = known.length ? hit / known.length : 0;
    return { segment: s, score: Math.max(coverage, known.length ? cosine(qVec, s.embedding) * 0.8 : 0) };
  });
}

// 語意檢索評分（真實向量）：以餘弦相似度為主，關鍵詞命中只做小幅加分。
// 向量維度與問題不同（舊模型留下的資料）的片段只看關鍵詞，分數會很低，不會被誤判為相關；請在後台重建索引。
export function scoreSemantic(query, qVec, segments) {
  const qk = [...keywords(query)].filter((k) => [...k].length >= 2);
  return segments.map((s) => {
    const sim = s.embedding?.length === qVec.length ? cosine(qVec, s.embedding) : 0;
    const kw = qk.length ? qk.filter((k) => normalizeText(s.text).replace(/ /g, '').includes(k)).length / qk.length : 0;
    return { segment: s, score: Math.min(1, sim + 0.1 * kw) };
  });
}

export const embeddingProvider = {
  name: 'mock-embedding',
  model: 'char-bigram-hash-128',
  async embed(text, _kind) { return embedText(text); },
  async embedMany(texts) { return texts.map((t) => embedText(t)); },
};
