// 測試專用的資料庫輔助：以欄位等值條件做計數／查詢／修改／刪除。
// 表名與欄位名只接受 [a-z0-9_]，值一律走參數，避免測試輔助本身成為注入點。
import { query } from '../src/db/sql.js';

const NAME = /^[a-z][a-z0-9_]*$/;
const ident = (s) => {
  if (!NAME.test(s)) throw new Error(`不合法的識別字：${s}`);
  return s;
};
function whereOf(where = {}, start = 1) {
  const keys = Object.keys(where);
  const params = keys.map((k) => where[k]);
  const sql = keys.length ? keys.map((k, i) => (where[k] === null ? `${ident(k)} IS NULL` : `${ident(k)} = $${start + i}`)).join(' AND ') : 'TRUE';
  return { sql, params };
}
export async function count(table, where) {
  const w = whereOf(where);
  return (await query(`SELECT count(*)::int AS n FROM ${ident(table)} WHERE ${w.sql}`, w.params)).rows[0].n;
}
export async function row(table, where, orderBy = 'id') {
  const w = whereOf(where);
  return (await query(`SELECT * FROM ${ident(table)} WHERE ${w.sql} ORDER BY ${ident(orderBy)} LIMIT 1`, w.params)).rows[0] ?? null;
}
export async function rows(table, where, orderBy = 'id') {
  const w = whereOf(where);
  return (await query(`SELECT * FROM ${ident(table)} WHERE ${w.sql} ORDER BY ${ident(orderBy)}`, w.params)).rows;
}
export async function del(table, where) {
  const w = whereOf(where);
  return query(`DELETE FROM ${ident(table)} WHERE ${w.sql}`, w.params);
}
export async function set(table, where, changes) {
  const keys = Object.keys(changes);
  const w = whereOf(where, keys.length + 1);
  return query(
    `UPDATE ${ident(table)} SET ${keys.map((k, i) => `${ident(k)} = $${i + 1}`).join(', ')} WHERE ${w.sql}`,
    [...keys.map((k) => changes[k]), ...w.params],
  );
}
