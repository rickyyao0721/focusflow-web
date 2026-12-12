import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { api, authedUrl, get, post } from '../api/client.js';
import { Empty, ErrorState, Loading } from '../components/States.jsx';
import { fmtTime } from '../utils-format.js';

const STATUS = { evidence_ready: '證據已凍結', generated: '已生成', changes_requested: '待修改', approved: '已核准（成品上架）', dismissed: '已放棄' };
const REASONS = { content_error: '內容有誤', ai_disclosure: 'AI 揭露不足', quality: '品質不佳', inappropriate: '內容不適當', other: '其他' };

function AssetBox({ script, asset, onChange }) {
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [reject, setReject] = useState(false);
  const [picked, setPicked] = useState({});
  const [note, setNote] = useState('');
  const file = useRef(null);
  const [f, setF] = useState({ title: script.topic, aiDisclosure: false, consent: false });
  const run = async (fn) => { setBusy(true); setErr(null); try { await fn(); onChange(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const upload = (e) => {
    e.preventDefault();
    run(async () => {
      const form = new FormData();
      form.append('file', file.current.files[0]);
      form.append('title', f.title); form.append('aiDisclosure', String(f.aiDisclosure)); form.append('consent', String(f.consent));
      await api('POST', `/api/short-scripts/${script.id}/assets`, { form });
      file.current.value = '';
    });
  };
  const review = (decision) => run(async () => {
    const reasons = Object.keys(picked).filter((k) => picked[k]).map((code) => ({ code, note }));
    await post(`/api/short-assets/${asset.id}/review`, { decision, generationVersion: asset.generationVersion, reasons });
    setReject(false); setPicked({}); setNote('');
  });
  const canUpload = ['generated', 'changes_requested', 'approved'].includes(script.status) && asset?.status !== 'published';
  return (
    <div className="subcard">
      <h4>成品</h4>
      {asset && (
        <div>
          <p className="small">
            第 {asset.generationVersion} 代　·　審核：{{ pending: '待審核', approved: '已核准', rejected: '已退回' }[asset.reviewStatus]}　·　狀態：{asset.status}　·　YouTube：{asset.youtube.status ?? '未上傳'}（{asset.youtubePrivacy}）
          </p>
          {asset.reviewStatus === 'rejected' && <p className="err-msg">退回原因：{asset.reviewReasons.map((r) => REASONS[r.code] + (r.note ? `（${r.note}）` : '')).join('、')}</p>}
          {asset.playbackUrl && <video className="preview" controls preload="metadata" src={authedUrl(asset.playbackUrl)} />}
          {asset.youtube.status === 'failed' && <p className="err-msg">YouTube 上傳失敗：{asset.youtube.error}　{asset.youtube.retrySafe ? <button className="link" onClick={() => run(() => post(`/api/short-assets/${asset.id}/youtube-retry`))}>重試上傳</button> : '（可能已送出，請先到 YouTube 頻道確認，避免重複影片）'}</p>}
          {asset.reviewStatus === 'pending' && asset.status !== 'published' && (
            <div className="row">
              <button className="btn primary" disabled={busy} onClick={() => review('approve')}>核准上架</button>
              <button className="btn danger" disabled={busy} onClick={() => setReject((r) => !r)}>退回…</button>
            </div>
          )}
          {reject && (
            <fieldset className="subcard"><legend>退回原因（至少一項）</legend>
              {Object.entries(REASONS).map(([k, l]) => <label key={k} className="check"><input type="checkbox" checked={Boolean(picked[k])} onChange={(e) => setPicked({ ...picked, [k]: e.target.checked })} />{l}</label>)}
              <label>補充說明<input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} /></label>
              <button className="btn danger" disabled={busy || !Object.values(picked).some(Boolean)} onClick={() => review('reject')}>確認退回</button>
            </fieldset>
          )}
        </div>
      )}
      {canUpload && (
        <form onSubmit={upload}>
          <p className="muted small">{asset ? '重新上傳會換代並清除審核結果。' : '請在系統外製作完成影片後上傳（系統不提供自動剪輯）。'}</p>
          <input ref={file} type="file" required accept=".mp4,.mov,.mkv,video/*" aria-label="成品影片檔" />
          <label>標題<input value={f.title} maxLength={100} onChange={(e) => setF({ ...f, title: e.target.value })} /></label>
          <label className="check"><input type="checkbox" checked={f.aiDisclosure} onChange={(e) => setF({ ...f, aiDisclosure: e.target.checked })} />我確認成品已依規定揭露 AI 輔助製作</label>
          <label className="check"><input type="checkbox" checked={f.consent} onChange={(e) => setF({ ...f, consent: e.target.checked })} />我已取得素材使用與公開的書面同意</label>
          <button className="btn" disabled={busy || !f.aiDisclosure || !f.consent}>{busy ? '上傳中…' : asset ? '重新上傳' : '上傳成品'}</button>
        </form>
      )}
      {err && <p className="err-msg" role="alert">{err}</p>}
    </div>
  );
}

function ScriptCard({ script, asset, onChange }) {
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [fb, setFb] = useState(null);
  const [text, setText] = useState('');
  const [type, setType] = useState('narrative');
  const [dismiss, setDismiss] = useState(false);
  const run = async (fn) => { setBusy(true); setErr(null); try { await fn(); onChange(); } catch (e) { setErr(e.message); } finally { setBusy(false); } };
  const v = script.latestVersion;
  return (
    <li className="card course wide">
      <div className="row between"><h3>{script.topic}</h3><span className="pill">{STATUS[script.status]}</span></div>
      <p className="muted small">被問 {script.sourceQuestions[0]?.askCount} 次、{script.sourceQuestions[0]?.studentCount} 位學生　·　凍結證據 {script.evidence.length} 段　·　版本 {script.versions.length}</p>
      <details><summary>凍結的證據</summary>
        <ul className="small">{script.evidence.map((e) => <li key={e.code}><strong>{e.code}</strong> 《{e.videoTitle}》{fmtTime(e.startSec)}–{fmtTime(e.endSec)}：{e.text}</li>)}</ul>
      </details>
      {v?.payload?.beats && (
        <table className="tbl"><caption className="muted small">第 {v.version} 版（{v.payload.title}）</caption><thead><tr><th>拍</th><th>字幕</th><th>旁白</th><th>引用</th></tr></thead>
          <tbody>{v.payload.beats.map((b) => <tr key={b.beat}><td>{b.beat}</td><td>{b.caption}</td><td>{b.narration}</td><td>{b.citations.join(', ')}</td></tr>)}</tbody></table>
      )}
      {v?.feedback && script.status === 'changes_requested' && <p className="muted small">回饋（{v.feedbackType}）：{v.feedback}</p>}
      <div className="row">
        {['evidence_ready', 'changes_requested'].includes(script.status) && <button className="btn primary" disabled={busy} onClick={() => run(() => post(`/api/short-scripts/${script.id}/generate`))}>{busy ? '處理中…' : '生成腳本'}</button>}
        {['generated', 'approved'].includes(script.status) && <button className="btn" onClick={() => { setFb((x) => !x); setDismiss(false); }}>要求修改…</button>}
        {script.status !== 'dismissed' && <button className="btn danger" onClick={() => { setDismiss((x) => !x); setFb(false); }}>放棄主題…</button>}
      </div>
      {fb && (
        <div className="subcard">
          <label>類型<select value={type} onChange={(e) => setType(e.target.value)}><option value="narrative">敘事（沿用原證據改寫）</option><option value="retrieval">檢索（重新凍結證據）</option></select></label>
          <label>回饋<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} /></label>
          <button className="btn" disabled={!text.trim() || busy} onClick={() => run(async () => { await post(`/api/short-scripts/${script.id}/review`, { decision: 'request_changes', feedbackType: type, feedback: text }); setFb(false); setText(''); })}>送出</button>
        </div>
      )}
      {dismiss && (
        <div className="subcard">
          <label>放棄理由<input value={text} onChange={(e) => setText(e.target.value)} /></label>
          <button className="btn danger" disabled={!text.trim() || busy} onClick={() => run(async () => { await post(`/api/short-scripts/${script.id}/review`, { decision: 'dismiss', reason: text }); setDismiss(false); setText(''); })}>確認放棄</button>
        </div>
      )}
      {err && <p className="err-msg" role="alert">{err}</p>}
      {script.versions.length > 0 && script.status !== 'dismissed' && <AssetBox script={script} asset={asset} onChange={onChange} />}
    </li>
  );
}

export default function ShortStudio() {
  const { courseId } = useParams();
  const [cands, setCands] = useState(null);
  const [scripts, setScripts] = useState(null);
  const [assets, setAssets] = useState([]);
  const [error, setError] = useState(null);
  const [msg, setMsg] = useState(null);

  const load = useCallback(async () => {
    try {
      const [c, s, a] = await Promise.all([get(`/api/courses/${courseId}/short-scripts/candidates`), get(`/api/courses/${courseId}/short-scripts`), get(`/api/courses/${courseId}/short-assets`)]);
      setCands(c.items); setScripts(s.items); setAssets(a.items); setError(null);
    } catch (e) { setError(e); }
  }, [courseId]);
  useEffect(() => { load(); }, [load]);

  const create = async (topicKey) => {
    setMsg(null);
    try { await post(`/api/courses/${courseId}/short-scripts`, { topicKey }); await load(); } catch (e) { setMsg(e.message); }
  };
  if (error) return error.status === 404 ? <><p><Link to="/app/courses">← 課程管理</Link></p><Empty title="短影音腳本功能未啟用" hint="此功能預設關閉，需由系統管理員啟用。" /></> : <ErrorState error={error} onRetry={load} />;
  if (!cands || !scripts) return <Loading />;
  return (
    <>
      <p><Link to={`/app/courses/${courseId}/manage`}>← 影片管理</Link></p>
      <h1>短影音工作室</h1>
      <p className="muted">由學生的課程提問彙整候選主題 → 凍結證據 → 生成只引用證據的腳本 → 在系統外製作並上傳成品 → 審核上架。</p>
      <section className="card wide">
        <h2>候選主題</h2>
        {cands.length === 0 ? <Empty title="目前沒有候選主題" hint="需要同一個問題被問過至少 2 次，且已有回答。" /> : (
          <table className="tbl"><thead><tr><th>主題</th><th>提問次數</th><th>學生數</th><th /></tr></thead><tbody>
            {cands.map((c) => <tr key={c.topicKey}><td>{c.topic}</td><td>{c.askCount}</td><td>{c.studentCount}</td><td><button className="btn" onClick={() => create(c.topicKey)}>建立腳本</button></td></tr>)}
          </tbody></table>
        )}
        {msg && <p className="err-msg" role="alert">{msg}</p>}
      </section>
      <h2>腳本</h2>
      {scripts.length === 0 ? <Empty title="尚未建立腳本" /> : <ul className="course-list">{scripts.map((s) => <ScriptCard key={s.id} script={s} asset={assets.find((a) => a.sourceScriptId === s.id)} onChange={load} />)}</ul>}
    </>
  );
}
