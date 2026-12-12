import { useEffect, useMemo, useRef, useState } from 'react';
import { get } from '../api/client.js';
import { fmtTime } from '../utils-format.js';

// 逐字稿：顯示在影片下方，每段有時間標記，點擊即跳轉到該時間。
// 本機影片播放時會標示目前段落並自動捲動；YouTube 為跨站 iframe，無法取得播放時間，只提供點擊跳轉。
export default function Transcript({ video, courseId, time, cited, isYoutube, onSeek }) {
  const [items, setItems] = useState(null);
  const [error, setError] = useState(false);
  const [auto, setAuto] = useState(true);
  const box = useRef(null);

  useEffect(() => {
    let alive = true;
    setItems(null); setError(false);
    get(`/api/videos/${video.id}/transcript?courseId=${encodeURIComponent(courseId)}`)
      .then((r) => { if (alive) setItems(r.items); })
      .catch(() => { if (alive) setError(true); });
    return () => { alive = false; };
  }, [video.id, courseId]);

  // 目前段落 = 開始時間 <= 播放時間 的最後一段（段落依時間排序）。
  const active = useMemo(() => {
    if (!items || isYoutube) return -1;
    let idx = -1;
    for (let i = 0; i < items.length; i += 1) { if (items[i].startSec <= time) idx = i; else break; }
    return idx;
  }, [items, time, isYoutube]);

  const scrollToIndex = (i) => {
    const c = box.current;
    const el = c?.querySelector(`[data-i="${i}"]`);
    if (el) c.scrollTop = el.offsetTop - c.offsetTop - c.clientHeight / 2 + el.clientHeight / 2;
  };

  // 從問答引用跳過來：把被引用的段落捲到視野中央（YouTube 也適用）。
  const citedSet = useMemo(() => new Set(cited?.ids ?? []), [cited]);
  useEffect(() => {
    if (!cited || !items) return;
    const i = items.findIndex((x) => x.id === cited.focus);
    if (i >= 0) scrollToIndex(i);
  }, [cited, items]);

  // 只捲動逐字稿容器本身，不帶動整個頁面。
  useEffect(() => {
    if (!auto || active < 0 || !box.current) return;
    scrollToIndex(active);
  }, [active, auto]);

  return (
    <section className="transcript card" aria-label="逐字稿">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h2 className="tr-title">逐字稿</h2>
        {!isYoutube && <label className="small"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> 自動跟隨播放</label>}
      </div>
      {error && <p className="muted small">逐字稿載入失敗，請稍後再試。</p>}
      {!error && !items && <p className="muted small">載入中…</p>}
      {items && items.length === 0 && <p className="muted small">這支影片目前沒有逐字稿。</p>}
      {items && items.length > 0 && (
        <>
          {cited && <p className="small tr-note">已標出問答引用的 {citedSet.size} 段（橘色底），點選任一段可跳到該時間。</p>}
          {isYoutube && <p className="muted small">點選任一段可跳到該時間（YouTube 無法自動標示播放位置）。</p>}
          <ol className="tr-list" ref={box}>
            {items.map((s, i) => (
              <li key={s.id ?? i} data-i={i}>
                <button type="button" className={`tr-seg${i === active ? ' on' : ''}${citedSet.has(s.id) ? ' cited' : ''}`} aria-current={i === active ? 'true' : undefined} onClick={() => onSeek(s.startSec)}>
                  <span className="tr-time">{fmtTime(s.startSec)}</span>
                  <span className="tr-text">{s.text}{citedSet.has(s.id) && <span className="tr-badge">問答引用</span>}</span>
                </button>
              </li>
            ))}
          </ol>
        </>
      )}
    </section>
  );
}
