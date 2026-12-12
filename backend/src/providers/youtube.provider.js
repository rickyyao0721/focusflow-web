import crypto from 'node:crypto';

// Mock YouTube：不連線。真實實作需 OAuth 憑證；錯誤物件的 retrySafe 表示「影片內容尚未送出，可安全重試」。
export const youtubeProvider = {
  name: 'mock-youtube',
  async uploadUnlisted({ title }) {
    const id = `mock${crypto.randomBytes(5).toString('hex')}`;
    return { youtubeVideoId: id, url: `https://www.youtube.com/watch?v=${id}`, title };
  },
  async setPrivacy() { return { ok: true }; },
};
