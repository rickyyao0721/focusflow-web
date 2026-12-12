// 名單文字解析（姓名、Email、學號、學校、科系；後兩欄選填；逗號、Tab 或全形逗號分隔）。第一列若不含 @ 視為標題列略過。
export function parseRoster(text) {
  const lines = String(text ?? '').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = lines.map((l) => {
    const [name = '', email = '', studentNo = '', school = '', department = ''] = l.split(/[,\t，]/).map((c) => c.trim().replace(/^"|"$/g, ''));
    return { name, email, studentNo, school, department };
  });
  if (rows.length && !rows[0].email.includes('@')) rows.shift();
  return rows;
}
