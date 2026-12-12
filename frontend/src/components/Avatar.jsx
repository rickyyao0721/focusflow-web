import { useEffect, useState } from 'react';
import { api } from '../api/client.js';

// 頭像僅本人登入後可讀，需帶 token 取回再轉成 blob URL。
export default function Avatar({ user, size = 36 }) {
  const [src, setSrc] = useState(null);
  useEffect(() => {
    let url;
    let alive = true;
    if (user?.hasAvatar) {
      api('GET', '/api/me/avatar', { raw: true })
        .then((r) => r.blob())
        .then((b) => { url = URL.createObjectURL(b); if (alive) setSrc(url); })
        .catch(() => {});
    } else setSrc(null);
    return () => { alive = false; if (url) URL.revokeObjectURL(url); };
  }, [user?.hasAvatar, user?.avatarUpdatedAt]);
  const style = { width: size, height: size };
  return src
    ? <img className="avatar" style={style} src={src} alt="" />
    : <span className="avatar fallback" style={style} aria-hidden="true">{user?.name?.[0] ?? '?'}</span>;
}
