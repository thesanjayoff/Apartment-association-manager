import React, { useEffect, useState } from 'react';
import { Languages, Lock, ShieldCheck } from 'lucide-react';
import { APP_CONFIG } from '../../shared/config.js';
import { getRoleLabel, type Role } from '../../shared/modules/circles.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';

interface DemoAccount {
  email: string;
  name: string;
  role: Role;
  flat: string | null;
  occupancy: string;
}

export const LoginView: React.FC = () => {
  const { lang, setLang, t, refreshAuth, toast } = useApp();
  const [mode, setMode] = useState<'password' | 'otp' | 'invite'>('password');
  const [identifier, setIdentifier] = useState('treasurer@kaveri.demo');
  const [password, setPassword] = useState('demo');
  const [otpCode, setOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [demoOtp, setDemoOtp] = useState<string | null>(null);
  const [inviteCode, setInviteCode] = useState('KAVERI-B205');
  const [regName, setRegName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const [demoAccounts, setDemoAccounts] = useState<DemoAccount[]>([]);

  useEffect(() => {
    apiGet<{ accounts: DemoAccount[] }>('/auth/demo-accounts')
      .then((d) => setDemoAccounts(d.accounts || []))
      .catch(() => {});
  }, []);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/auth/login', { identifier, password });
      await refreshAuth();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRequestOtp = async () => {
    setBusy(true);
    try {
      const res = await apiPost<{ demoOtp?: string; message: string }>('/auth/otp/request', { contact: identifier });
      setOtpSent(true);
      if (res.demoOtp) {
        setDemoOtp(res.demoOtp);
        setOtpCode(res.demoOtp);
      }
      toast(res.message, 'info');
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/auth/otp/verify', { contact: identifier, code: otpCode });
      await refreshAuth();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await apiPost('/auth/register', { code: inviteCode, name: regName, email: regEmail, phone: regPhone, password });
      await refreshAuth();
    } catch (err) {
      toast((err as Error).message, 'err');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col justify-center px-4 py-8" style={{ background: 'var(--bg)' }}>
      <div className="max-w-md w-full mx-auto">
        {/* Top bar with instant Tamil / English switch */}
        <div className="flex items-center justify-between mb-6">
          <div className="flex items-center gap-3">
            <img src="/icon.svg" alt={APP_CONFIG.name} className="w-12 h-12 rounded-xl shadow-sm" />
            <div>
              <h1 className="text-xl font-bold text-[#134e4a] leading-tight">
                {lang === 'ta' ? APP_CONFIG.nameTa : APP_CONFIG.name}
              </h1>
              <p className="text-xs text-slate-600">{lang === 'ta' ? APP_CONFIG.name : APP_CONFIG.nameTa}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
            className="kk-btn kk-btn-secondary !px-3 !min-h-[44px] text-sm"
            aria-label="Switch language"
          >
            <Languages size={18} />
            {t('app.switchLang')}
          </button>
        </div>

        <div className="kk-card shadow-sm">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#065f46] bg-[#ecfdf5] border border-[#a7f3d0] rounded-lg px-3 py-2 mb-4">
            <ShieldCheck size={16} />
            <span>{t('app.noAds')}</span>
          </div>

          <h2 className="text-lg font-bold text-slate-900">{t('auth.title')}</h2>
          <p className="text-sm text-slate-600 mb-4">{t('auth.subtitle')}</p>

          <div className="grid grid-cols-3 gap-1.5 bg-[#efeee7] p-1 rounded-xl mb-4" role="tablist">
            {([
              ['password', t('auth.password')],
              ['otp', 'OTP'],
              ['invite', t('auth.joinCode').split(' ')[0]],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mode === key}
                onClick={() => setMode(key)}
                className="min-h-[44px] rounded-lg text-sm font-semibold transition-colors"
                style={{
                  background: mode === key ? '#ffffff' : 'transparent',
                  color: mode === key ? '#134e4a' : '#475569',
                  boxShadow: mode === key ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {mode === 'password' && (
            <form onSubmit={handlePasswordLogin} className="space-y-3">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1">{t('auth.emailOrPhone')}</label>
                <input
                  className="kk-input"
                  type="text"
                  autoComplete="username"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  required
                />
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1">{t('auth.password')}</label>
                <input
                  className="kk-input"
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
              </div>
              <button type="submit" disabled={busy} className="kk-btn kk-btn-primary w-full">
                <Lock size={18} />
                {t('auth.signIn')}
              </button>
            </form>
          )}

          {mode === 'otp' && (
            <form onSubmit={handleVerifyOtp} className="space-y-3">
              <div>
                <label className="block text-sm font-semibold text-slate-800 mb-1">{t('auth.emailOrPhone')}</label>
                <input className="kk-input" type="text" value={identifier} onChange={(e) => setIdentifier(e.target.value)} required />
              </div>
              {!otpSent ? (
                <button type="button" disabled={busy} onClick={handleRequestOtp} className="kk-btn kk-btn-primary w-full">
                  {t('auth.requestOtp')}
                </button>
              ) : (
                <>
                  {demoOtp && (
                    <div className="text-xs bg-amber-50 border border-amber-300 text-amber-900 rounded-lg p-2.5">
                      Demo OTP: <strong className="tabular-nums text-sm">{demoOtp}</strong>
                    </div>
                  )}
                  <div>
                    <label className="block text-sm font-semibold text-slate-800 mb-1">{t('auth.otpCode')}</label>
                    <input className="kk-input tabular-nums tracking-widest text-center text-lg" type="text" inputMode="numeric" maxLength={6} value={otpCode} onChange={(e) => setOtpCode(e.target.value)} required />
                  </div>
                  <button type="submit" disabled={busy} className="kk-btn kk-btn-primary w-full">
                    {t('auth.verifyOtp')}
                  </button>
                </>
              )}
              <p className="text-xs text-slate-500">{t('auth.otpNote')}</p>
            </form>
          )}

          {mode === 'invite' && (
            <form onSubmit={handleRegister} className="space-y-3">
              <input className="kk-input" placeholder="Invite Code (e.g. KAVERI-B205)" value={inviteCode} onChange={(e) => setInviteCode(e.target.value)} required />
              <input className="kk-input" placeholder="Full Name" value={regName} onChange={(e) => setRegName(e.target.value)} required />
              <input className="kk-input" type="email" placeholder="Email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required />
              <input className="kk-input" type="tel" placeholder="Mobile (optional)" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} />
              <input className="kk-input" type="password" placeholder="Create Password" value={password} onChange={(e) => setPassword(e.target.value)} required />
              <button type="submit" disabled={busy} className="kk-btn kk-btn-primary w-full">
                {t('auth.register')}
              </button>
            </form>
          )}
        </div>

        {demoAccounts.length > 0 && (
          <div className="kk-card mt-4">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-600 mb-2">
              {t('auth.demoAccounts')} · <span className="text-[#134e4a]">password: demo</span>
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
              {demoAccounts.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => {
                    setMode('password');
                    setIdentifier(acc.email);
                    setPassword('demo');
                  }}
                  className="text-left px-3 py-2 rounded-lg border border-slate-200 hover:border-[#0f766e] hover:bg-[#ecfdf5] min-h-[44px] transition-colors"
                >
                  <div className="text-xs font-bold text-slate-900">{getRoleLabel(acc.role, lang)}</div>
                  <div className="text-[11px] text-slate-600 truncate">
                    {acc.flat ? `${acc.flat} · ` : ''}
                    {acc.name}
                  </div>
                </button>
              ))}
            </div>
          </div>
        )}

        <p className="text-[11px] text-center text-slate-500 mt-4 px-2">{t('app.legalDisclaimer')}</p>
      </div>
    </div>
  );
};
