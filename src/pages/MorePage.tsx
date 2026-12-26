import React from 'react';
import {
  BookOpen,
  CalendarDays,
  ChevronRight,
  FileBarChart2,
  Landmark,
  Settings,
  Share2,
  ShieldCheck,
  Users,
  Wallet,
  Wrench,
} from 'lucide-react';
import { useApp } from '../lib/AppContext';
import { SectionHeader } from '../components/Ui';
import type { PageKey } from '../components/Layout';

export const MorePage: React.FC<{ onNavigate: (page: PageKey) => void }> = ({ onNavigate }) => {
  const { t, can, user, memberships, switchAssociation } = useApp();

  const items: Array<{ key: PageKey; label: string; desc: string; icon: React.ReactNode; show: boolean }> = [
    { key: 'expenses', label: t('nav.expenses'), desc: 'Bills, dual approvals, budget & vendors', icon: <Wallet size={22} />, show: can('finance.summary_read') },
    { key: 'bank', label: t('nav.bank'), desc: 'CSV/PDF import & confirm screen', icon: <Landmark size={22} />, show: can('bank.import') },
    { key: 'contracts', label: t('nav.contracts'), desc: 'AMC renewals, assets & QR labels', icon: <Wrench size={22} />, show: can('finance.summary_read') },
    { key: 'meetings', label: t('nav.meetings'), desc: 'Minutes, resolutions, bylaws & compliance', icon: <BookOpen size={22} />, show: true },
    { key: 'facilities', label: t('nav.facilities'), desc: 'Bookings, visitors & move-in slots', icon: <CalendarDays size={22} />, show: can('facilities.book') },
    { key: 'community', label: t('nav.community'), desc: 'Tools sharing, lost & found, events', icon: <Share2 size={22} />, show: can('community.post') },
    { key: 'flats', label: t('nav.flats'), desc: 'Units, occupancy & consent contacts', icon: <Users size={22} />, show: true },
    { key: 'reports', label: t('nav.reports'), desc: 'Year-end pack, Excel/CSV & handover', icon: <FileBarChart2 size={22} />, show: can('reports.full_export') },
    { key: 'security', label: t('nav.security'), desc: 'Audit hash-chain, matrix & DPDP privacy', icon: <ShieldCheck size={22} />, show: true },
    { key: 'settings', label: t('nav.settings'), desc: 'Profile, UPI ID & approval thresholds', icon: <Settings size={22} />, show: can('association.manage') },
  ];

  return (
    <div className="space-y-4">
      <SectionHeader title={t('nav.more')} subtitle="All association records & governance tools" />

      {memberships.length > 1 && (
        <div className="kk-card">
          <div className="text-xs font-bold text-slate-600 mb-1.5">Switch Association</div>
          <select
            className="kk-input"
            value={user?.associationId || ''}
            onChange={(e) => switchAssociation(e.target.value)}
          >
            {memberships.map((m) => (
              <option key={m.association_id} value={m.association_id}>
                {m.association_name} ({m.role})
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {items.filter((i) => i.show).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => onNavigate(item.key)}
            className="kk-card flex items-center gap-3 text-left hover:border-[#0f766e] transition-colors min-h-[68px]"
          >
            <div className="w-11 h-11 rounded-xl bg-[#ecfdf5] text-[#134e4a] flex items-center justify-center shrink-0">
              {item.icon}
            </div>
            <div className="flex-1 min-w-0">
              <div className="font-bold text-sm text-slate-900">{item.label}</div>
              <div className="text-xs text-slate-500 truncate">{item.desc}</div>
            </div>
            <ChevronRight size={18} className="text-slate-400 shrink-0" />
          </button>
        ))}
      </div>
    </div>
  );
};
