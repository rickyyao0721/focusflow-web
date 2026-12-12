import nodemailer from 'nodemailer';
import { config } from '../config.js';

// 寄信 adapter：未設定 SMTP_HOST 時為 mock（寫入 console 與記憶體信箱，方便開發與測試）。
export const mailOutbox = [];

let transport = null;

export async function sendMail({ to, subject, text }) {
  if (!config.smtp.host) {
    mailOutbox.push({ to, subject, text, at: new Date() });
    if (process.env.NODE_ENV !== 'test') console.log(`[mail:mock] to=${to} subject="${subject}"\n${text}`);
    return { mocked: true };
  }
  transport ??= nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
  });
  await transport.sendMail({ from: config.smtp.from, to, subject, text });
  return { mocked: false };
}

export const isMailMock = () => !config.smtp.host;
