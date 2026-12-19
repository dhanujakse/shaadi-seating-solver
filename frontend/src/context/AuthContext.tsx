/** What the home page and the sign-in pages need to know about the person using them. */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, getSession, setSession as keepSession } from '../api';
import type { AuthUser, SignInWays } from '../types';

interface Auth {
  user: AuthUser | null;
  providerStatus: SignInWays | null;
  setSession: (user: AuthUser, token: string, rememberMe: boolean) => void;
}
const AuthContext = createContext<Auth>({ user: null, providerStatus: null, setSession: () => {} });
export const useAuth = () => useContext(AuthContext);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(() => getSession()?.user ?? null);
  const [providerStatus, setProviderStatus] = useState<SignInWays | null>(null);

  useEffect(() => {
    api.authProviders().then(setProviderStatus).catch(() => {}); // the extra ways to sign in just stay hidden
  }, []);

  const setSession = useCallback((next: AuthUser, token: string, rememberMe: boolean) => {
    keepSession({ user: next, token }, rememberMe);
    setUser(next);
  }, []);

  const value = useMemo(() => ({ user, providerStatus, setSession }), [user, providerStatus, setSession]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
