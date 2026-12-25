import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, getStoredToken, setStoredToken } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const token = getStoredToken();
    if (!token) {
      setLoading(false);
      return;
    }

    api
      .me()
      .then((res) => {
        if (active) setUser(res.user);
      })
      .catch(() => {
        setStoredToken('');
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const signup = useCallback(async ({ name, email, password }) => {
    setError('');
    const res = await api.signup({ name, email, password });
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const login = useCallback(async ({ email, password, requiredRole }) => {
    setError('');
    const res = await api.login({ email, password });
    if (requiredRole && res.user?.role !== requiredRole) {
      setStoredToken('');
      throw new Error('This account does not have admin privileges.');
    }
    setStoredToken(res.token);
    setUser(res.user);
    return res.user;
  }, []);

  const logout = useCallback(async () => {
    setError('');
    try {
      await api.logout();
    } catch {
      // Clear local session even if token was already expired
    } finally {
      setStoredToken('');
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, error, setError, signup, login, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
