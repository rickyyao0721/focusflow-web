export const fmtTime = (s) => {
  const n = Math.max(0, Math.floor(Number(s) || 0));
  return `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
};
export const fmtSize = (b) => (b == null ? '' : b > 1048576 ? `${(b / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
export const fmtDate = (d) => (d ? new Date(d).toLocaleString('zh-TW', { hour12: false }) : '—');
export const PROC_LABEL = { queued: '待處理', processing: '處理中', completed: '完成', failed: '失敗' };
