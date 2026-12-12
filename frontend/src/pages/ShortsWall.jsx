import { useCallback, useEffect, useState } from 'react';
import { authedUrl, get, post } from '../api/client.js';
import { Empty, ErrorState, Loading } from '../components/States.jsx';

function Clip({ item }) {
  const mock = !item.youtubeVideoId || item.youtubeVideoId.startsWith('mock');
  return (
    <li className="clip card">
      {mock && item.playbackUrl
        ? <video controls preload="metadata" src={authedUrl(item.playbackUrl)} onPlay={() => post(`/api/shorts/${item.id}/view`).catch(() => {})} />
        : <iframe title={item.title} src={`https://www.youtube.com/embed/${item.youtubeVideoId}`} allowFullScreen onLoad={() => post(`/api/shorts/${item.id}/view`).catch(() => {})} />}
      <h3>{item.title}</h3>
      <p className="muted small">{item.courseTitle}</p>
      {item.description && <p className="small">{item.description}</p>}
    </li>
  );
}

export default function ShortsWall() {
  const [items, setItems] = useState(null);
  const [next, setNext] = useState(null);
  const [error, setError] = useState(null);
  const [more, setMore] = useState(false);

  const load = useCallback(async (cursor) => {
    try {
      const d = await get(`/api/shorts?limit=6${cursor ? `&cursor=${cursor}` : ''}`);
      setItems((cur) => (cursor ? [...(cur ?? []), ...d.items] : d.items)); setNext(d.nextToken); setError(null);
    } catch (e) { setError(e); }
  }, []);
  useEffect(() => { load(); }, [load]);

  if (error) return <ErrorState error={error} onRetry={() => load()} />;
  if (!items) return <Loading />;
  return (
    <>
      <h1>短影音牆</h1>
      <p className="muted">這裡只會顯示你有修課、課程已發布、且教師審核通過的短影音（AI 輔助製作，內容皆引用課程影片）。</p>
      {items.length === 0 ? <Empty title="目前沒有短影音" hint="教師審核上架後會出現在這裡。" /> : <ul className="clips">{items.map((i) => <Clip key={i.id} item={i} />)}</ul>}
      {next && <button className="btn" disabled={more} onClick={async () => { setMore(true); await load(next); setMore(false); }}>{more ? '載入中…' : '載入更多'}</button>}
    </>
  );
}
