// NFR-07：核心頁面一致呈現「載入中／無資料／錯誤＋重試」。
export function Loading({ label = '載入中…' }) {
  return <div className="state" role="status" aria-live="polite"><span className="spinner" aria-hidden="true" />{label}</div>;
}
export function Empty({ title = '目前沒有資料', hint }) {
  return <div className="state"><strong>{title}</strong>{hint && <span className="muted">{hint}</span>}</div>;
}
export function ErrorState({ error, onRetry }) {
  return (
    <div className="state error" role="alert">
      <strong>{error?.message ?? '發生錯誤'}</strong>
      {onRetry && <button className="btn" onClick={onRetry}>重試</button>}
    </div>
  );
}
