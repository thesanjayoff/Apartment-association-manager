import React from 'react';
import {
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  FileBarChart2,
  Home,
  Landmark,
  Languages,
  LogOut,
  Menu,
  MessageSquareWarning,
  ReceiptIndianRupee,
  Settings,
  ShieldCheck,
  Users,
  Wallet,
  Wrench,
  WifiOff,
  Share2,
} from 'lucide-react';
import { APP_CONFIG } from '../../shared/config.js';
import { getRoleLabel } from '../../shared/modules/circles.js';
import { useApp } from '../lib/AppContext';

export type PageKey =
  | 'home'
  | 'ledger'
  | 'notices'
  | 'complaints'
  | 'more'
  | 'expenses'
  | 'bank'
  | 'contracts'
  | 'meetings'
  | 'facilities'
  | 'community'
  | 'flats'
  | 'reports'
  | 'security'
  | 'settings';

export const Layout: React.FC<{
  active: PageKey;
  onNavigate: (page: PageKey) => void;
  children: React.ReactNode;
}> = ({ active, onNavigate, children }) => {
  const { user, memberships, lang, setLang, t, logout, switchAssociation, online, can } = useApp();

  const primaryTabs: Array<{ key: PageKey; label: string; icon: React.ReactNode }> = [
    { key: 'home', label: t('nav.home'), icon: <Home size={20} /> },
    { key: 'ledger', label: t('nav.ledger'), icon: <ReceiptIndianRupee size={20} /> },
    { key: 'notices', label: t('nav.notices'), icon: <Bell size={20} /> },
    { key: 'complaints', label: t('nav.complaints'), icon: <MessageSquareWarning size={20} /> },
    { key: 'more', label: t('nav.more'), icon: <Menu size={20} /> },
  ];

  const desktopLinks: Array<{ key: PageKey; label: string; icon: React.ReactNode; show?: boolean }> = [
    { key: 'home', label: t('nav.home'), icon: <Home size={18} />, show: true },
    { key: 'ledger', label: t('nav.ledger'), icon: <ReceiptIndianRupee size={18} />, show: true },
    { key: 'expenses', label: t('nav.expenses'), icon: <Wallet size={18} />, show: can('finance.summary_read') },
    { key: 'bank', label: t('nav.bank'), icon: <Landmark size={18} />, show: can('bank.import') },
    { key: 'notices', label: t('nav.notices'), icon: <Bell size={18} />, show: true },
    { key: 'complaints', label: t('nav.complaints'), icon: <MessageSquareWarning size={18} />, show: true },
    { key: 'contracts', label: t('nav.contracts'), icon: <Wrench size={18} />, show: can('finance.summary_read') },
    { key: 'meetings', label: t('nav.meetings'), icon: <BookOpen size={18} />, show: true },
    { key: 'facilities', label: t('nav.facilities'), icon: <CalendarDays size={18} />, show: can('facilities.book') },
    { key: 'community', label: t('nav.community'), icon: <Share2 size={18} />, show: can('community.post') },
    { key: 'flats', label: t('nav.flats'), icon: <Users size={18} />, show: true },
    { key: 'reports', label: t('nav.reports'), icon: <FileBarChart2 size={18} />, show: can('reports.full_export') },
    { key: 'security', label: t('nav.security'), icon: <ShieldCheck size={18} />, show: true },
    { key: 'settings', label: t('nav.settings'), icon: <Settings size={18} />, show: can('association.manage') },
  ];

  return (
    <div className="min-h-screen flex flex-col md:flex-row" style={{ background: 'var(--bg)' }}>
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col md:w-64 md:shrink-0 bg-white border-r border-[#dddad0] sticky top-0 h-screen no-print">
        <div className="p-4 border-b border-[#dddad0] flex items-center gap-2.5">
          <img src="/icon.svg" alt={APP_CONFIG.name} className="w-10 h-10 rounded-xl" />
          <div className="min-w-0">
            <div className="font-bold text-[#134e4a] leading-tight truncate">
              {lang === 'ta' ? APP_CONFIG.nameTa : APP_CONFIG.name}
            </div>
            <div className="text-[11px] text-slate-500 truncate">{t('app.privacyBadge')}</div>
          </div>
        </div>

        {memberships.length > 1 && (
          <div className="px-3 pt-3">
            <select
              aria-label="Switch association"
              value={user?.associationId || ''}
              onChange={(e) => switchAssociation(e.target.value)}
              className="kk-input !min-h-[40px] !py-1 text-xs font-semibold"
            >
              {memberships.map((m) => (
                <option key={m.association_id} value={m.association_id}>
                  {lang === 'ta' && m.association_name_ta ? m.association_name_ta : m.association_name}
                </option>
              ))}
            </select>
          </div>
        )}

        <nav className="flex-1 overflow-y-auto p-3 space-y-1" aria-label="Main navigation">
          {desktopLinks
            .filter((l) => l.show !== false)
            .map((l) => (
              <button
                key={l.key}
                type="button"
                onClick={() => onNavigate(l.key)}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold min-h-[44px] text-left transition-colors"
                style={{
                  background: active === l.key ? '#ecfdf5' : 'transparent',
                  color: active === l.key ? '#134e4a' : '#334155',
                }}
              >
                {l.icon}
                <span className="truncate">{l.label}</span>
              </button>
            ))}
        </nav>

        <div className="p-3 border-t border-[#dddad0] space-y-2">
          <div className="px-2">
            <div className="text-xs font-bold text-slate-900 truncate">{user?.name}</div>
            <div className="text-[11px] text-slate-500">{user ? getRoleLabel(user.role, lang) : ''}</div>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
              className="kk-btn kk-btn-secondary flex-1 !min-h-[40px] !px-2 text-xs"
            >
              <Languages size={15} />
              {t('app.switchLang')}
            </button>
            <button
              type="button"
              onClick={logout}
              className="kk-btn kk-btn-ghost !min-h-[40px] !px-3 text-xs"
              aria-label={t('nav.signOut')}
            >
              <LogOut size={15} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 pb-20 md:pb-8">
        {/* Mobile Header */}
        <header className="md:hidden sticky top-0 z-30 bg-[#134e4a] text-[#f6f5f0] px-4 py-3 flex items-center justify-between gap-2 shadow-sm no-print">
          <div className="flex items-center gap-2.5 min-w-0">
            <Building2 size={22} className="shrink-0 text-[#99f6e4]" />
            <div className="min-w-0">
              <div className="font-bold text-base leading-tight truncate">
                {lang === 'ta' ? APP_CONFIG.nameTa : APP_CONFIG.name}
              </div>
              <div className="text-[11px] text-[#ccfbf1] truncate">
                {user ? getRoleLabel(user.role, lang) : ''}
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
              className="min-h-[40px] px-3 rounded-lg bg-white/15 text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Languages size={15} />
              {t('app.switchLang')}
            </button>
            <button
              type="button"
              onClick={logout}
              aria-label={t('nav.signOut')}
              className="min-h-[40px] w-10 rounded-lg bg-white/10 text-white flex items-center justify-center"
            >
              <LogOut size={17} />
            </button>
          </div>
        </header>

        {!online && (
          <div className="bg-amber-100 border-b border-amber-300 text-amber-900 px-4 py-2 text-xs font-semibold flex items-center gap-2">
            <WifiOff size={15} />
            {t('app.offlineBanner')}
          </div>
        )}

        <main className="flex-1 w-full max-w-5xl mx-auto px-4 py-4 md:px-6 md:py-6">{children}</main>

        <footer className="max-w-5xl mx-auto w-full px-4 pb-4 text-[11px] text-slate-500 no-print">
          {t('app.noAds')} · {t('app.legalDisclaimer')}
        </footer>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-30 bg-white border-t border-[#dddad0] grid grid-cols-5 safe-pb no-print"
      >
        {primaryTabs.map((tab) => {
          const isMoreActive =
            tab.key === 'more' &&
            !['home', 'ledger', 'notices', 'complaints'].includes(active);
          const isOn = active === tab.key || isMoreActive;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => onNavigate(tab.key)}
              className="flex flex-col items-center justify-center py-2 min-h-[58px] gap-0.5 text-[11px] font-semibold"
              style={{ color: isOn ? '#134e4a' : '#64748b' }}
            >
              <span
                className="px-3 py-1 rounded-full"
                style={{ background: isOn ? '#ecfdf5' : 'transparent' }}
              >
                {tab.icon}
              </span>
              <span className="truncate max-w-full px-0.5">{tab.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
