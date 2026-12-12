import { generateJson } from './gemini.client.js';
import { REFUSAL } from './answer.provider.js';
import { BEATS } from './script.provider.js';

// 回答只能依據提供的片段；模型必須回報實際採用的片段編號，沒有依據就拒答。
export function geminiAnswer(getModel) {
  return {
    name: 'gemini',
    async answer(question, segments, history = []) {
      if (!segments.length) return { answer: REFUSAL, usedIndexes: [], refused: true };
      const ctx = segments.map((s, i) => `[${i}] ${String(s.text).trim()}`).join('\n');
      const hist = history.slice(-6).map((h) => `${h.role === 'user' ? '學生' : '助教'}：${h.content}`).join('\n');
      const r = await generateJson({
        model: getModel(),
        system: '你是課程助教。只能根據「課程片段」回答學生問題，使用繁體中文，簡潔準確。片段若不足以回答，必須拒答，不得使用片段以外的知識或自行推測。只輸出 JSON：{"answer": string, "usedIndexes": number[], "refused": boolean}，usedIndexes 是你實際採用的片段編號。',
        prompt: `${hist ? `對話紀錄：\n${hist}\n\n` : ''}課程片段：\n${ctx}\n\n學生問題：${question}`,
      });
      const used = [...new Set((Array.isArray(r.usedIndexes) ? r.usedIndexes : []).filter((i) => Number.isInteger(i) && i >= 0 && i < segments.length))];
      if (r.refused || !used.length || !String(r.answer ?? '').trim()) return { answer: REFUSAL, usedIndexes: [], refused: true };
      return { answer: String(r.answer).trim(), usedIndexes: used, refused: false };
    },
  };
}

export function geminiScript(getModel) {
  return {
    name: 'gemini',
    async generate({ topic, evidence, feedback }) {
      const ev = evidence.map((e) => `${e.code}：${String(e.text).slice(0, 400)}`).join('\n');
      const r = await generateJson({
        model: getModel(),
        temperature: 0.6,
        system: `你是短影音腳本編劇。依「證據」寫一支 60 秒腳本，使用繁體中文，只能使用證據內容，不得捏造。必須輸出恰好 ${BEATS.length} 拍，順序為：${BEATS.join('、')}。每拍的 citations 只能填證據編號。只輸出 JSON：{"title": string, "beats": [{"beat": string, "caption": string, "narration": string, "citations": string[]}], "note": string|null}`,
        prompt: `主題：${topic}\n證據：\n${ev}${feedback ? `\n\n審核回饋（請據此調整）：${feedback}` : ''}`,
      });
      return { title: String(r.title ?? topic), beats: Array.isArray(r.beats) ? r.beats : [], note: feedback ? `已依回饋調整：${feedback}` : (r.note ?? null) };
    },
  };
}
