// Repository 共用的 SQL 輔助：全部參數化，欄位名稱只來自程式內的白名單映射，絕不拼接使用者輸入。
import { getDriver } from './driver.js';

export const query = (sql, params) => getDriver().query(sql, params);
export const tx = (fn) => getDriver().tx(fn);

// snake_case 列 → camelCase 物件
const camelKey = (k) => k.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
export const camelize = (row) => (row ? Object.fromEntries(Object.entries(row).map(([k, v]) => [camelKey(k), v])) : null);

// 依「欄位映射白名單」組出 UPDATE … SET。changes 只接受映射內的鍵，其餘忽略；undefined 不更新。
// map: { camelName: 'snake_column' }。回傳 { set: 'a = $1, b = $2', params: [...] }。
export function buildSet(map, changes, startAt = 1) {
  const parts = [];
  const params = [];
  for (const [k, v] of Object.entries(changes)) {
    if (v === undefined) continue;
    const col = map[k];
    if (!col) throw new Error(`未知的欄位：${k}`);
    params.push(v);
    parts.push(`${col} = $${startAt + params.length - 1}`);
  }
  return { set: parts.join(', '), params };
}

// 以 insert 白名單映射建立 INSERT。
export function buildInsert(table, map, values, returning = '*') {
  const cols = [];
  const params = [];
  for (const [k, col] of Object.entries(map)) {
    if (values[k] === undefined) continue;
    cols.push(col);
    params.push(values[k]);
  }
  return { sql: `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING ${returning}`, params };
}

export const isUniqueViolation = (e) => e?.code === '23505';
export const isFkViolation = (e) => e?.code === '23503';
