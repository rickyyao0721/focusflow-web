import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { get, getToken, post, setToken, setUnauthorizedHandler } from '../api/client.js';

const AuthCtx = createContext(null);
export const useAuth = () => useContext(AuthCtx);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [feedbackFormUrl, setFeedbackFormUrl] = useState('');
  // NFR-07：重新整理後恢復有效登入狀態
  const [booting, setBooting] = useState(Boolean(getToken()));

  const logout = useCallback(() => {
    setToken(null);
    setUser(null);
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    if (!getToken()) return;
    get('/api/me')
      .then((d) => { setUser(d.user); setFeedbackFormUrl(d.feedbackFormUrl); })
      .catch(() => setToken(null))
      .finally(() => setBooting(false));
  }, [logout]);

  const authenticate = useCallback(async (path, body) => {
    const d = await post(path, body);
    setToken(d.token);
    setUser(d.user);
    return d.user;
  }, []);

  const value = useMemo(
    () => ({ user, setUser, booting, logout, feedbackFormUrl, authenticate }),
    [user, booting, logout, feedbackFormUrl, authenticate],
  );
  return <AuthCtx.Provider value={value}>{children}</AuthCtx.Provider>;
}
