import { config } from '../config.js';

// LINE 回覆：未設定 Channel Access Token 時只寫入記憶體 outbox（供展示與測試），設定後才呼叫 LINE Messaging API。
export const outbox = [];
export const lineProvider = {
  name: 'line',
  async reply(replyToken, messages) {
    outbox.push({ replyToken, messages, at: new Date() });
    if (outbox.length > 200) outbox.shift();
    if (!config.line.channelAccessToken) return { mock: true };
    const res = await fetch('https://api.line.me/v2/bot/message/reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.line.channelAccessToken}` },
      body: JSON.stringify({ replyToken, messages }),
    });
    if (!res.ok) throw new Error(`LINE reply failed: ${res.status}`);
    return { mock: false };
  },
};
