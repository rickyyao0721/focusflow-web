// Mock 回答生成：不使用任何 LLM，只從實際檢索到的片段做抽取式回答，因此不可能虛構課程內容。
// 介面與真實 provider 相同（answer(question, segments, history) → { answer, usedIndexes }）。
export const REFUSAL = '資料不足以回答這個問題，請試著換個問法，或直接詢問授課教師。';

export const answerProvider = {
  name: 'mock-extractive',
  async answer(_question, segments) {
    if (!segments.length) return { answer: REFUSAL, usedIndexes: [], refused: true };
    // 手冊：回答生成須回報「實際採用」的片段。mock 採用最相關的前 3 段（依影片時間排序）。
    const top = segments.slice(0, 3).sort((a, b) => a.startSec - b.startSec);
    const body = top.map((s) => s.text.trim()).join(' ');
    return { answer: `根據課程影片內容：${body}`, usedIndexes: top.map((t) => segments.indexOf(t)), refused: false };
  },
};
