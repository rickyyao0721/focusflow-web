import { Link } from 'react-router-dom';

const FEATURES = [
  ['🎬', '影片變成學習資源', '上傳教學影片或貼上 YouTube 連結，自動切成可檢索的片段。'],
  ['💬', '問了就有出處', '用自然語言提問，回答附上影片時間點，一鍵跳回原始片段。'],
  ['📱', 'LINE 也能問', '綁定 LINE 帳號，通勤、下課隨時在手機上詢問課程內容。'],
  ['✨', '短影音複習', '由學生常見提問彙整重點，教師審核後上架成短影音。'],
];

export default function Landing() {
  return (
    <main className="landing">
      <section className="hero">
        <span className="logo">🎯 FocusFlow AI</span>
        <h1>讓每一支教學影片<br />都能被提問、被找到</h1>
        <p className="lead">把長篇教學影片變成可搜尋、可提問、可回到原始時間點的學習資源。</p>
        <div className="cta">
          <Link className="btn primary large" to="/login">立即開始</Link>
          <Link className="btn ghost large" to="/register">學生註冊</Link>
        </div>
      </section>
      <section className="features" aria-label="功能特色">
        {FEATURES.map(([ico, t, d]) => (
          <div key={t} className="feature"><span className="ico" aria-hidden="true">{ico}</span><h3>{t}</h3><p>{d}</p></div>
        ))}
      </section>
      <p className="landing-foot">管理員請由 <Link to="/admin">管理員入口</Link> 登入</p>
    </main>
  );
}
