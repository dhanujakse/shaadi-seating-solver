import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  api,
  type AuthProvidersStatus,
  type AuthUser,
  setStoredAuthToken,
} from '../api';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  providerStatus: AuthProvidersStatus | null;
  setSession: (user: AuthUser, token: string, rememberMe: boolean) => void;
  refreshUser: () => Promise<AuthUser | null>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [providerStatus, setProviderStatus] = useState<AuthProvidersStatus | null>(null);

  const refreshUser = useCallback(async () => {
    try {
      const resp = await api.authMe();
      setUser(resp.user);
      return resp.user;
    } catch {
      setUser(null);
      setStoredAuthToken(null);
      return null;
    }
  }, []);

  useEffect(() => {
    Promise.all([refreshUser(), api.authProviders().then(setProviderStatus).catch(() => {})])
      .finally(() => setLoading(false));
  }, [refreshUser]);

  const setSession = useCallback((nextUser: AuthUser, token: string, rememberMe: boolean) => {
    setStoredAuthToken(token, rememberMe);
    setUser(nextUser);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.authLogout();
    } catch {
      // ignore
    }
    setStoredAuthToken(null);
    setUser(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, providerStatus, setSession, refreshUser, logout }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
