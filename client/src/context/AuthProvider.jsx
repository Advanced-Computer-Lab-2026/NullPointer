import { useCallback, useEffect, useMemo, useState } from 'react';
import { AuthContext } from './AuthContext';
import { fetchMe, loginRequest, logoutRequest } from '../api/auth';
import { TOKEN_KEY } from '../api/http';

export default function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  // true while we check a saved token with the server on page load
  const [loading, setLoading] = useState(() => !!localStorage.getItem(TOKEN_KEY));

  // Local only: forget the token and the user in this browser. Never calls the server.
  const clearSession = useCallback(() => {
    localStorage.removeItem(TOKEN_KEY);
    setUser(null);
  }, []);

  // The user clicked "Log out" (REQ-003): ask the server to revoke the token, then clear the browser either way.
  const logout = useCallback(async () => {
    try {
      await logoutRequest();
    } catch {
      // the token was already invalid or the server is unreachable: still log out locally
    }
    clearSession();
  }, [clearSession]);

  // Restore the session after a page refresh.
  useEffect(() => {
    if (!localStorage.getItem(TOKEN_KEY)) return;
    fetchMe()
      .then(setUser)
      .catch(clearSession)
      .finally(() => setLoading(false));
  }, [clearSession]);

  // http.js fires this event when the server rejects the token. It must only clear locally:
  // calling the server here would be rejected again and loop forever.
  useEffect(() => {
    window.addEventListener('auth:expired', clearSession);
    return () => window.removeEventListener('auth:expired', clearSession);
  }, [clearSession]);

  const login = useCallback(async (email, password) => {
    const { token, user: loggedInUser } = await loginRequest(email, password);
    localStorage.setItem(TOKEN_KEY, token);
    setUser(loggedInUser);
    return loggedInUser;
  }, []);

  const value = useMemo(
    () => ({ user, loading, login, logout, isAuthenticated: !!user }),
    [user, loading, login, logout],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
