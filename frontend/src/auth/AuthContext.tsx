import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { api, ApiError, SESSION_ENDED } from '@/api/client';
import type { Me } from '@/api/types';
import { notify, type Message } from '@/lib/feedback';

interface AuthState {
  user: Me | null;
  loading: boolean;
  signIn: (username: string, password: string) => Promise<void>;
  /** `message` replaces the usual “You have signed out” */
  signOut: (message?: Message) => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Me | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    let alive = true;
    // both at once: who is signed in does not depend on the form token
    Promise.all([api.get<Me>('/auth/me/'), api.get<void>('/auth/csrf/')])
      .then(([me]) => alive && setUser(me))
      .catch((e) => {
        if (!(e instanceof ApiError) || ![401, 403].includes(e.status)) console.error(e);
      })
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, []);

  // the session ended on the server (time-out, new password, restored backup): back to the sign-in page, and say so
  const signedIn = !!user;
  useEffect(() => {
    if (!signedIn) return;
    const onEnd = () => {
      qc.clear();
      setUser(null);
      notify.warn({
        key: 'session',
        title: 'Your session has ended',
        text: 'For your security you were signed out. Sign in again to continue where you were.',
      });
    };
    window.addEventListener(SESSION_ENDED, onEnd);
    return () => window.removeEventListener(SESSION_ENDED, onEnd);
  }, [signedIn, qc]);

  const signIn = useCallback(async (username: string, password: string) => {
    await api.get<void>('/auth/csrf/');
    const me = await api.post<Me>('/auth/login/', { username, password });
    await api.get<void>('/auth/csrf/'); // Django rotates the CSRF token on login
    notify.clear();
    setUser(me);
    notify.success({ key: 'session', title: `Welcome, ${me.display_name || me.username}`, text: 'You are signed in.' });
  }, []);

  const signOut = useCallback(
    async (message?: Message) => {
      await api.post<void>('/auth/logout/').catch(() => undefined); // already signed out on the server is fine
      qc.clear();
      setUser(null);
      notify.clear();
      notify.info({ key: 'session', title: 'You have signed out', text: 'See you soon.', ...message });
    },
    [qc],
  );

  const value = useMemo(() => ({ user, loading, signIn, signOut }), [user, loading, signIn, signOut]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthState {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
