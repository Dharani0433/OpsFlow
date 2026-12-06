import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { authApi } from '../services/apiClient';

const AuthContext = createContext(null);

export function AuthProvider({ children, api = authApi }) {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [isLoading, setIsLoading] = useState(true);

  const clearAuth = useCallback(() => {
    setUser(null);
    setSession(null);
  }, []);

  const refreshAuth = useCallback(
    async ({ signal } = {}) => {
      try {
        const res = await api.getMe({ signal });
        const nextUser = res?.data?.user || null;
        const nextSession = res?.data?.session || null;
        setUser(nextUser);
        setSession(nextSession);
        return nextUser;
      } catch (err) {
        if (err?.name === 'AbortError' || signal?.aborted) {
          return null;
        }
        if (err?.status === 401 || err?.status === 403) {
          setUser(null);
          setSession(null);
        }
        return null;
      } finally {
        if (!signal?.aborted) {
          setIsLoading(false);
        }
      }
    },
    [api]
  );

  useEffect(() => {
    const controller = new AbortController();
    refreshAuth({ signal: controller.signal });
    return () => controller.abort();
  }, [refreshAuth]);

  const login = useCallback(
    async ({ email, password, rememberMe = false }) => {
      const res = await api.login({ email, password, rememberMe });
      const nextUser = res?.data?.user || null;
      const nextSession = res?.data?.session || null;
      setUser(nextUser);
      setSession(nextSession);
      return res?.data;
    },
    [api]
  );

  const logout = useCallback(async () => {
    try {
      await api.logout();
    } catch (err) {
      // If the session already expired or was revoked server-side, still clear client auth state cleanly
      if (err?.status !== 401) {
        throw err;
      }
    } finally {
      clearAuth();
    }
  }, [api, clearAuth]);

  const value = useMemo(
    () => ({
      user,
      session,
      isAuthenticated: Boolean(user),
      isLoading,
      login,
      logout,
      refreshAuth,
      clearAuth,
    }),
    [user, session, isLoading, login, logout, refreshAuth, clearAuth]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return ctx;
}
