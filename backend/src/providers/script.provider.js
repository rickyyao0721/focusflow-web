// Mock 腳本生成：以凍結證據組出八拍結構（hook→…→cta），每一拍只引用證據編號。真實 provider 換成 LLM 即可。
export const BEATS = ['hook', 'problem', 'concept', 'example', 'detail', 'contrast', 'recap', 'cta'];

export const scriptProvider = {
  name: 'mock-script',
  async generate({ topic, evidence, feedback }) {
    const codes = evidence.map((e) => e.code);
    const pick = (i) => [codes[i % codes.length]];
    return {
      title: `${topic}：60 秒重點`,
      beats: BEATS.map((beat, i) => ({
        beat,
        caption: beat === 'hook' ? `你真的懂「${topic}」嗎？` : beat === 'cta' ? '完整內容請回課程影片觀看' : String(evidence[i % evidence.length].text).slice(0, 24),
        narration: String(evidence[i % evidence.length].text).slice(0, 80),
        citations: pick(i),
      })),
      note: feedback ? `已依回饋調整：${feedback}` : null,
    };
  },
};
