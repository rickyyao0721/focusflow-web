import { useCallback, useEffect, useRef, useState } from 'react';
import { get, post } from '../api/client.js';
import { ErrorState, Loading } from './States.jsx';
import { fmtTime } from '../utils-format.js';

const PREVIEW = 60;

// 手冊 NFR-09：引用卡片可聚焦，Enter 或空白鍵啟動；點整張卡片跳到影片時間點，另可展開查看完整片段。
function CiteCard({ s, onJump }) {
  const [open, setOpen] = useState(false);
  const long = s.text.length > PREVIEW;
  return (
    <li>
      <div className={`cite${open ? ' open' : ''}`} role="button" tabIndex={0} aria-label={`跳到《${s.videoTitle}》${fmtTime(s.startSec)}`}
        onClick={() => onJump(s)} onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onJump(s); } }}>
        <strong>▶ 《{s.videoTitle}》 {fmtTime(s.startSec)}–{fmtTime(s.endSec)}</strong>
        <span>{open || !long ? s.text : `${s.text.slice(0, PREVIEW)}…`}</span>
      </div>
      {long && <button className="link cite-more" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? '收合片段' : '展開片段'}</button>}
    </li>
  );
}

function Citations({ sources, onJump }) {
  if (!sources?.length) return null;
  return (
    <div className="cites">
      <span className="muted small">引用來源（點擊可跳到影片位置）</span>
      <ul className="citations" aria-label="引用來源">{sources.map((s) => <CiteCard key={s.chunkId} s={s} onJump={(x) => onJump(x, sources)} />)}</ul>
    </div>
  );
}

export default function QAChat({ courseId, onJump }) {
  const [convId, setConvId] = useState(null);
  const [convs, setConvs] = useState([]);
  const [messages, setMessages] = useState([]);
  const [usage, setUsage] = useState(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [boot, setBoot] = useState(true);
  const endRef = useRef(null);

  const open = useCallback(async () => {
    setBoot(true); setErr(null);
    try {
      const list = (await get(`/api/courses/${courseId}/conversations`)).items;
      const id = list[0]?.id ?? (await post(`/api/courses/${courseId}/conversations`, {})).conversation.id;
      const d = await get(`/api/conversations/${id}`);
      setConvs(list.length ? list : [d.conversation]); setConvId(id); setMessages(d.messages); setUsage(d.usage);
    } catch (e) { setErr(e); } finally { setBoot(false); }
  }, [courseId]);
  useEffect(() => { open(); }, [open]);
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [messages]);

  const reload = async (id = convId) => { const d = await get(`/api/conversations/${id}`); setMessages(d.messages); setUsage(d.usage); };
  const newConversation = async () => {
    const c = (await post(`/api/courses/${courseId}/conversations`, {})).conversation;
    setConvs((l) => [c, ...l]); setConvId(c.id); setMessages([]); setErr(null);
  };
  const switchTo = async (id) => { setErr(null); setConvId(id); await reload(id).catch((e) => setErr(e)); };
  const send = async (e) => {
    e.preventDefault();
    const content = text.trim();
    if (!content) return;
    setBusy(true); setErr(null);
    try {
      await post(`/api/conversations/${convId}/messages`, { content });
      setText('');
    } catch (e2) { setErr(e2); if (e2.status === 400 || e2.status === 429 && !e2.extra?.assistantMessage) { /* 輸入或上限錯誤，保留輸入 */ } else setText(''); }
    finally {
      await reload().catch(() => {});
      get(`/api/courses/${courseId}/conversations`).then((d) => setConvs(d.items)).catch(() => {});
      setBusy(false);
    }
  };
  const retry = async (m) => {
    setBusy(true); setErr(null);
    try { await post(`/api/conversations/${convId}/messages/${m.id}/retry`); } catch (e2) { setErr(e2); } finally { await reload().catch(() => {}); setBusy(false); }
  };

  if (boot) return <Loading label="載入對話…" />;
  if (!convId) return <ErrorState error={err} onRetry={open} />;
  const lastId = messages.at(-1)?.id;
  return (
    <section className="chat card" aria-label="課程問答">
      <div className="row between">
        <h2>💬 課程問答</h2>
        <div className="row">
          {usage && <span className={`quota${usage.remaining === 0 ? ' out' : ''}`} title="網頁與 LINE 合併計算">今日剩餘 {usage.remaining}/{usage.dailyLimit} 次</span>}
          <button className="link" onClick={newConversation}>＋ 新對話</button>
        </div>
      </div>
      {convs.length > 1 && (
        <label className="inline convpick">歷史對話
          <select value={convId} onChange={(e) => switchTo(e.target.value)} aria-label="切換歷史對話">
            {convs.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
          </select>
        </label>
      )}
      <div className="msgs" role="log" aria-live="polite">
        {messages.length === 0 && (
          <div className="chat-empty">
            <p className="muted">問問這門課的內容吧！回答只會引用本課程影片，找不到時會直接說「資料不足」。</p>
            <p className="muted small">可以直接問關鍵字，也可以用完整的句子，例如：</p>
            <div className="row">{['SQL 是什麼？', 'JOIN 是做什麼的？', '怎麼排序結果？'].map((q) => <button key={q} type="button" className="chip" onClick={() => setText(q)}>{q}</button>)}</div>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={`msg ${m.role}${m.status === 'failed' ? ' failed' : ''}`}>
            <div className="bubble">
              {m.status === 'pending' ? '思考中…' : m.content}
              {m.role === 'assistant' && m.fromCache && <em className="tag ok">常見問題</em>}
              {m.role === 'assistant' && m.answerStatus === 'no_match' && <em className="tag warn">資料不足</em>}
            </div>
            {m.role === 'assistant' && <Citations sources={m.sources} onJump={onJump} />}
            {m.status === 'failed' && m.id === lastId && <button className="link" disabled={busy} onClick={() => retry(m)}>重新產生</button>}
          </div>
        ))}
        <div ref={endRef} />
      </div>
      {usage?.remaining === 0 && <p className="limit-banner" role="status">今天的提問次數已用完（網頁與 LINE 合併計算），明天會重新計算。</p>}
      {err && !err.extra?.assistantMessage && usage?.remaining !== 0 && <p className="err-msg" role="alert">{err.message}</p>}
      <form className="row ask" onSubmit={send}>
        <input aria-label="輸入問題" value={text} onChange={(e) => setText(e.target.value)} maxLength={usage?.questionMaxLength ?? 50} placeholder={usage?.remaining === 0 ? '今日提問次數已用完' : `輸入問題（${usage?.questionMaxLength ?? 50} 字內）`} disabled={busy || usage?.remaining === 0} />
        <button className="btn primary" disabled={busy || !text.trim() || usage?.remaining === 0}>{busy ? '送出中…' : '送出'}</button>
      </form>
    </section>
  );
}
