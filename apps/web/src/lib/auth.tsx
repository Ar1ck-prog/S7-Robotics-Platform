import { useQueryClient } from '@tanstack/react-query';
import * as React from 'react';
import { api, refreshSession, setAccessToken, setSessionLostHandler } from './api';
import { getLang, hasChosenLang, syncLang } from './i18n';
import type { Role, User } from './types';

export const ADMIN_ROLES: Role[] = ['ADMIN', 'SUPER_ADMIN', 'BRANCH_ADMIN'];
export const isAdminRole = (role: Role) => ADMIN_ROLES.includes(role);

interface Session {
  accessToken: string;
  user: User;
}

interface AuthCtx {
  user: User | null;
  ready: boolean;
  login: (login: string, password: string) => Promise<User>;
  acceptSession: (s: Session) => void;
  logout: () => Promise<void>;
  setUser: (u: User) => void;
}

const Ctx = React.createContext<AuthCtx | null>(null);

// StrictMode runs effects twice; the refresh token rotates, so restore the session only once.
let bootPromise: ReturnType<typeof refreshSession> | null = null;
const bootOnce = () => (bootPromise ??= refreshSession().catch(() => null));

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = React.useState<User | null>(null);
  const [ready, setReady] = React.useState(false);
  const qc = useQueryClient();

  React.useEffect(() => {
    setSessionLostHandler(() => {
      setUser(null);
      qc.clear();
    });
    bootOnce()
      .then((s) => {
        if (!s) return;
        setUser(s.user as User);
        syncLang((s.user as User).locale); // the language chosen on another device
      })
      .finally(() => setReady(true));
  }, [qc]);

  const acceptSession = React.useCallback((s: Session) => {
    setAccessToken(s.accessToken);
    setUser(s.user);
    // a language picked on the login page wins and is saved to the profile; otherwise the profile's one is adopted
    if (hasChosenLang() && s.user.locale !== getLang()) void api('/users/me', { method: 'PATCH', body: { locale: getLang() } }).catch(() => undefined);
    else syncLang(s.user.locale);
  }, []);

  const login = React.useCallback(
    async (loginValue: string, password: string) => {
      const s = await api<Session>('/auth/login', { method: 'POST', body: { login: loginValue, password } });
      acceptSession(s);
      return s.user;
    },
    [acceptSession],
  );

  const logout = React.useCallback(async () => {
    await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
    setAccessToken(null);
    setUser(null);
    qc.clear();
  }, [qc]);

  const value = React.useMemo(() => ({ user, ready, login, logout, acceptSession, setUser }), [user, ready, login, logout, acceptSession]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useAuth outside AuthProvider');
  return v;
}

export function useUser() {
  const { user } = useAuth();
  if (!user) throw new Error('useUser requires an authenticated route');
  return user;
}

export const homeFor = (role: Role) => (isAdminRole(role) ? '/admin' : role === 'MENTOR' ? '/mentor' : '/parent');
