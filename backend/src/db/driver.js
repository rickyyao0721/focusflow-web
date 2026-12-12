// PostgreSQL 連線層。
//   postgres://… 或 postgresql://… → 以 `pg` 連線池連到真實的 PostgreSQL（正式環境）
//   pglite://memory 或 pglite://<目錄> → 程序內的 PostgreSQL（PGlite，僅供開發與測試）
// 對上層只暴露 query / tx / close，ODM 不需要知道底層是哪一種。
import pg from 'pg';

let driver = null;

const toResult = (r) => ({ rows: r.rows ?? [], rowCount: r.rowCount ?? r.affectedRows ?? (r.rows?.length ?? 0) });

async function openPg(url, opts = {}) {
  // 型別 20（bigint）轉數字，避免 count 變字串。
  pg.types.setTypeParser(20, (v) => Number(v));
  const pool = new pg.Pool({
    connectionString: url,
    max: opts.poolMax ?? 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 8_000,
    ssl: opts.ssl ? { rejectUnauthorized: true } : undefined,
    application_name: 'focusflow-api',
  });
  pool.on('error', (e) => console.error('[pg] idle client error', e.message));
  await pool.query('SELECT 1');
  return {
    kind: 'pg',
    query: async (sql, params = []) => toResult(await pool.query(sql, params)),
    tx: async (fn) => {
      const c = await pool.connect();
      try {
        await c.query('BEGIN');
        const out = await fn({ query: async (sql, params = []) => toResult(await c.query(sql, params)) });
        await c.query('COMMIT');
        return out;
      } catch (e) {
        await c.query('ROLLBACK').catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    },
    close: () => pool.end(),
  };
}

async function openPglite(url) {
  const { PGlite } = await import('@electric-sql/pglite');
  const target = url.replace(/^pglite:\/\//, '');
  const db = target === 'memory' || target === '' ? new PGlite() : new PGlite(target);
  await db.waitReady;
  // 無參數時用 exec（simple protocol）以支援一次多條語句（migration）；有參數走 extended protocol。
  const run = async (c, sql, params = []) => {
    if (params.length) return toResult(await c.query(sql, params));
    const res = await c.exec(sql);
    return toResult(res.at(-1) ?? {});
  };
  return {
    kind: 'pglite',
    query: (sql, params) => run(db, sql, params),
    tx: (fn) => db.transaction(async (t) => fn({ query: (sql, params) => run(t, sql, params) })),
    close: () => db.close(),
  };
}

export async function openDriver(url, opts) {
  if (driver) await driver.close().catch(() => {});
  if (/^pglite:\/\//.test(url)) driver = await openPglite(url);
  else if (/^postgres(ql)?:\/\//.test(url)) driver = await openPg(url, opts);
  else throw new Error('DATABASE_URL 必須以 postgres:// 或 pglite:// 開頭');
  return driver;
}

export const getDriver = () => {
  if (!driver) throw new Error('資料庫尚未連線');
  return driver;
};
export const isConnected = () => driver !== null;
export async function closeDriver() {
  if (driver) await driver.close();
  driver = null;
}
