import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { t as translate, type Lang } from '../../shared/i18n/index.js';
import type { Role } from '../../shared/modules/circles.js';
import { apiGet, apiPost } from './api';

export interface AuthUser {
  id: string;
  name: string;
  email: string;
  preferredLang: Lang;
  associationId: string;
  flatId: string | null;
  role: Role;
  occupancyType: string;
}

export interface UserMembership {
  association_id: string;
  association_name: string;
  association_name_ta: string | null;
  role: Role;
  flat_id: string | null;
  unit_number: string | null;
}

interface AppContextValue {
  user: AuthUser | null;
  memberships: UserMembership[];
  permissions: string[];
  loading: boolean;
  lang: Lang;
  setLang: (l: Lang) => void;
  t: (key: string) => string;
  can: (perm: string) => boolean;
  refreshAuth: () => Promise<void>;
  logout: () => Promise<void>;
  switchAssociation: (assocId: string) => Promise<void>;
  toast: (msg: string, tone?: 'ok' | 'err' | 'info') => void;
  online: boolean;
}

const AppContext = createContext<AppContextValue | null>(null);

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [memberships, setMemberships] = useState<UserMembership[]>([]);
  const [permissions, setPermissions] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [lang, setLangState] = useState<Lang>(() => {
    const saved = localStorage.getItem('kk_lang');
    return saved === 'ta' ? 'ta' : 'en';
  });
  const [toasts, setToasts] = useState<Array<{ id: number; msg: string; tone: 'ok' | 'err' | 'info' }>>([]);
  const [online, setOnline] = useState(() => navigator.onLine);

  const setLang = useCallback((l: Lang) => {
    setLangState(l);
    localStorage.setItem('kk_lang', l);
    document.documentElement.lang = l === 'ta' ? 'ta' : 'en';
  }, []);

  const toast = useCallback((msg: string, tone: 'ok' | 'err' | 'info' = 'ok') => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { id, msg, tone }]);
    setTimeout(() => setToasts((prev) => prev.filter((x) => x.id !== id)), 3500);
  }, []);

  const refreshAuth = useCallback(async () => {
    try {
      const data = await apiGet<{ user: AuthUser; memberships: UserMembership[]; permissions: string[] }>('/auth/me');
      setUser(data.user);
      setMemberships(data.memberships);
      setPermissions(data.permissions);
    } catch {
      setUser(null);
      setMemberships([]);
      setPermissions([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAuth();
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [refreshAuth]);

  const logout = useCallback(async () => {
    try {
      await apiPost('/auth/logout');
    } finally {
      setUser(null);
      setMemberships([]);
      setPermissions([]);
    }
  }, []);

  const switchAssociation = useCallback(
    async (assocId: string) => {
      await apiPost('/auth/switch-association', { associationId: assocId });
      await refreshAuth();
      toast(lang === 'ta' ? 'சங்கம் மாற்றப்பட்டது' : 'Switched association');
    },
    [refreshAuth, toast, lang]
  );

  const can = useCallback((perm: string) => permissions.includes(perm), [permissions]);
  const t = useCallback((key: string) => translate(lang, key), [lang]);

  return (
    <AppContext.Provider
      value={{ user, memberships, permissions, loading, lang, setLang, t, can, refreshAuth, logout, switchAssociation, toast, online }}
    >
      {children}
      {/* Accessible live toast notifications */}
      <div
        aria-live="polite"
        className="fixed bottom-20 left-4 right-4 z-50 flex flex-col items-center gap-2 pointer-events-none md:bottom-6 md:left-auto md:right-6 md:items-end"
      >
        {toasts.map((x) => (
          <div
            key={x.id}
            className="pointer-events-auto rounded-xl px-4 py-3 text-sm font-semibold shadow-lg border max-w-sm"
            style={{
              background: x.tone === 'err' ? '#fef2f2' : x.tone === 'info' ? '#f8fafc' : '#ecfdf5',
              borderColor: x.tone === 'err' ? '#ef4444' : x.tone === 'info' ? '#94a3b8' : '#0f766e',
              color: x.tone === 'err' ? '#991b1b' : '#0f172a',
            }}
          >
            {x.msg}
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
};

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
