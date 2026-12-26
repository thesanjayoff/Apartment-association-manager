import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Bell,
  CalendarClock,
  MessageSquareWarning,
  QrCode,
  ReceiptIndianRupee,
  ShieldCheck,
  Wrench,
} from 'lucide-react';
import { formatINR } from '../../shared/modules/ledger.js';
import { daysUntilDate } from '../../shared/modules/reminders.js';
import { apiGet } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Modal, StatCard } from '../components/Ui';
import type { PageKey } from '../components/Layout';

interface DashboardData {
  association: { id: string; name: string; nameTa: string; upiId: string; totalFlats: number };
  myFlat: { id: string; unit_number: string; flat_type: string; area_sqft: number } | null;
  myBalancePaise: number;
  summary: {
    cashAndBankPaise: number;
    operatingBankPaise: number;
    sinkingFundPaise: number;
    corpusFundPaise: number;
    totalIncomePaise: number;
    totalExpensePaise: number;
    collectionRatePct: number;
  };
  recentNotices: Array<{ id: string; title: string; title_ta: string | null; priority: string; ack_count: number }>;
  openComplaints: number;
  pendingApprovals: number;
  upcomingRenewals: Array<{ id: string; title: string; end_date: string; visits_promised: number; visits_delivered: number }>;
  nextMeeting: { id: string; title: string; title_ta: string | null; meeting_date: string; start_time: string; location: string } | null;
  reminders: Array<{ id: string; title: string; title_ta: string | null; due_date: string; category: string }>;
}

interface UpiData {
  qrDataUrl: string;
  upiId: string;
  bankName: string;
  accountHolder: string;
  accountMasked: string;
  ifsc: string;
  disclaimer: string;
}

export const HomePage: React.FC<{ onNavigate: (page: PageKey) => void }> = ({ onNavigate }) => {
  const { user, lang, t } = useApp();
  const [data, setData] = useState<DashboardData | null>(null);
  const [upiOpen, setUpiOpen] = useState(false);
  const [upiData, setUpiData] = useState<UpiData | null>(null);

  useEffect(() => {
    apiGet<DashboardData>('/dashboard').then(setData).catch(() => {});
  }, [user?.associationId]);

  const openUpi = async () => {
    setUpiOpen(true);
    const amountPaise = data && data.myBalancePaise > 0 ? data.myBalancePaise : undefined;
    const note = data?.myFlat ? `Maint ${data.myFlat.unit_number}` : 'Maintenance';
    const d = await apiGet<UpiData>(`/upi/qr?note=${encodeURIComponent(note)}${amountPaise ? `&amountPaise=${amountPaise}` : ''}`);
    setUpiData(d);
  };

  if (!data) {
    return <div className="kk-card text-center py-12 text-slate-500">{t('common.loading')}</div>;
  }

  return (
    <div className="space-y-5">
      {/* Greeting & Association Banner */}
      <div className="kk-card !bg-[#134e4a] !border-[#134e4a] text-[#f6f5f0] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <div className="text-xs uppercase tracking-wider text-[#99f6e4] font-semibold flex items-center gap-1.5">
            <ShieldCheck size={14} /> {t('app.privacyBadge')} · {data.association.totalFlats} Flats
          </div>
          <h1 className="text-xl sm:text-2xl font-bold mt-1">
            {lang === 'ta' && data.association.nameTa ? data.association.nameTa : data.association.name}
          </h1>
          <p className="text-sm text-[#ccfbf1] mt-0.5">
            {t('home.greeting')}, {user?.name}
            {data.myFlat ? ` · ${t('home.myFlat')} ${data.myFlat.unit_number} (${data.myFlat.flat_type})` : ''}
          </p>
        </div>

        {data.myFlat && (
          <div className="bg-white/10 border border-white/20 rounded-xl px-4 py-3 min-w-[200px]">
            <div className="text-xs text-[#ccfbf1] font-medium">
              {data.myBalancePaise > 0
                ? t('home.myDue')
                : data.myBalancePaise < 0
                  ? t('home.advanceCredit')
                  : t('home.allClear')}
            </div>
            <div className="text-2xl font-bold tabular-nums text-[#fde68a]">
              {data.myBalancePaise === 0 ? '₹0' : formatINR(Math.abs(data.myBalancePaise))}
            </div>
          </div>
        )}
      </div>

      {/* Quick Actions (Large touch targets for older residents) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <button type="button" onClick={openUpi} className="kk-btn kk-btn-secondary !flex-col !py-3 !min-h-[76px] text-center">
          <QrCode size={22} />
          <span className="text-xs font-bold leading-tight">{t('home.payInfo')}</span>
        </button>
        <button type="button" onClick={() => onNavigate('ledger')} className="kk-btn kk-btn-secondary !flex-col !py-3 !min-h-[76px] text-center">
          <ReceiptIndianRupee size={22} />
          <span className="text-xs font-bold leading-tight">{t('home.viewMyLedger')}</span>
        </button>
        <button type="button" onClick={() => onNavigate('complaints')} className="kk-btn kk-btn-secondary !flex-col !py-3 !min-h-[76px] text-center">
          <MessageSquareWarning size={22} />
          <span className="text-xs font-bold leading-tight">{t('home.raiseComplaint')}</span>
        </button>
        <button type="button" onClick={() => onNavigate('notices')} className="kk-btn kk-btn-secondary !flex-col !py-3 !min-h-[76px] text-center">
          <Bell size={22} />
          <span className="text-xs font-bold leading-tight">{t('home.ackNotice')}</span>
        </button>
      </div>

      {/* Aggregate Association Summary (NO defaulter list!) */}
      <section>
        <div className="flex items-baseline justify-between mb-2">
          <h2 className="text-base font-bold text-slate-900">{t('home.summaryTitle')}</h2>
          <span className="text-xs text-slate-500">{t('home.aggregateOnly')}</span>
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label={t('home.bankBalance')} value={formatINR(data.summary.cashAndBankPaise, { compact: true })} hint={`Operating: ${formatINR(data.summary.operatingBankPaise, { compact: true })}`} tone="brand" />
          <StatCard label={t('home.collectionRate')} value={`${data.summary.collectionRatePct}%`} hint="Aggregate YTD" tone="brand" />
          <StatCard label={t('home.monthlyIncome')} value={formatINR(data.summary.totalIncomePaise, { compact: true })} />
          <StatCard label={t('home.monthlyExpense')} value={formatINR(data.summary.totalExpensePaise, { compact: true })} tone="amber" />
        </div>
        <div className="grid grid-cols-2 gap-3 mt-3">
          <StatCard label={t('home.sinkingFund')} value={formatINR(data.summary.sinkingFundPaise, { compact: true })} hint="Capital repairs reserve" />
          <StatCard label={t('home.corpusFund')} value={formatINR(data.summary.corpusFundPaise, { compact: true })} hint="Long-term reserve" />
        </div>
      </section>

      {/* Pending Approvals Alert (for committee/office bearers) */}
      {data.pendingApprovals > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('expenses')}
          className="w-full kk-card !bg-[#fef3c7] !border-[#f59e0b] flex items-center justify-between gap-3 text-left"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="text-[#b45309] shrink-0" size={22} />
            <div>
              <div className="font-bold text-sm text-[#78350f]">
                {data.pendingApprovals} {t('expenses.approvalNeeded')}
              </div>
              <div className="text-xs text-[#92400e]">Dual approval / segregation of duties enforced</div>
            </div>
          </div>
          <ArrowRight size={18} className="text-[#92400e]" />
        </button>
      )}

      {/* Notices & Operational Highlights */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="kk-card space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
              <Bell size={18} className="text-[#134e4a]" /> {t('home.recentNotices')}
            </h2>
            <button type="button" onClick={() => onNavigate('notices')} className="text-xs font-bold text-[#0f766e]">
              {t('common.all')} →
            </button>
          </div>
          {data.recentNotices.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => onNavigate('notices')}
              className="w-full text-left p-3 rounded-xl border border-slate-200 hover:border-[#0f766e] transition-colors"
              style={{ background: n.priority === 'emergency' ? '#fef2f2' : '#fafaf7' }}
            >
              <div className="flex items-center justify-between gap-2 mb-1">
                <Badge tone={n.priority === 'emergency' ? 'danger' : n.priority === 'urgent' ? 'amber' : 'neutral'}>
                  {n.priority.toUpperCase()}
                </Badge>
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {n.ack_count}/{data.association.totalFlats} seen
                </span>
              </div>
              <div className="font-semibold text-sm text-slate-900">
                {lang === 'ta' && n.title_ta ? n.title_ta : n.title}
              </div>
            </button>
          ))}
        </div>

        <div className="space-y-4">
          {/* Active Complaints & Next Meeting */}
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => onNavigate('complaints')} className="kk-card text-left hover:border-[#0f766e]">
              <div className="text-xs font-semibold text-slate-500">{t('home.openComplaints')}</div>
              <div className="text-2xl font-bold text-slate-900 tabular-nums mt-1">{data.openComplaints}</div>
              <div className="text-[11px] text-[#0f766e] font-semibold mt-1">View & log →</div>
            </button>
            <button type="button" onClick={() => onNavigate('meetings')} className="kk-card text-left hover:border-[#0f766e]">
              <div className="text-xs font-semibold text-slate-500 flex items-center gap-1">
                <CalendarClock size={13} /> {t('home.nextMeeting')}
              </div>
              <div className="text-sm font-bold text-slate-900 mt-1">
                {data.nextMeeting ? data.nextMeeting.meeting_date : '—'}
              </div>
              <div className="text-[11px] text-slate-600 truncate">
                {data.nextMeeting ? (lang === 'ta' && data.nextMeeting.title_ta ? data.nextMeeting.title_ta : data.nextMeeting.title) : 'None'}
              </div>
            </button>
          </div>

          {/* Upcoming Contract Renewals */}
          <div className="kk-card space-y-2.5">
            <div className="flex items-center justify-between">
              <h2 className="font-bold text-sm text-slate-900 flex items-center gap-2">
                <Wrench size={16} className="text-[#134e4a]" /> {t('home.upcomingRenewals')}
              </h2>
              <button type="button" onClick={() => onNavigate('contracts')} className="text-xs font-bold text-[#0f766e]">
                {t('common.view')} →
              </button>
            </div>
            {data.upcomingRenewals.map((c) => {
              const days = daysUntilDate(c.end_date);
              return (
                <div key={c.id} className="flex items-center justify-between gap-2 text-sm border-b last:border-0 border-slate-100 pb-2 last:pb-0">
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-800 truncate">{c.title}</div>
                    <div className="text-[11px] text-slate-500">
                      Visits: {c.visits_delivered}/{c.visits_promised}
                    </div>
                  </div>
                  <Badge tone={days <= 30 ? 'amber' : 'neutral'}>{days}d</Badge>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* UPI QR Display Modal (NO payment processing!) */}
      <Modal open={upiOpen} onClose={() => setUpiOpen(false)} title={t('ledger.upiTitle')}>
        <p className="text-sm text-slate-600 mb-4 bg-amber-50 border border-amber-200 rounded-xl p-3">
          {t('ledger.upiNote')}
        </p>
        {upiData ? (
          <div className="flex flex-col items-center text-center space-y-3">
            <img src={upiData.qrDataUrl} alt="Association UPI QR Code" className="w-52 h-52 rounded-xl border border-slate-200 p-2 bg-white" />
            <div className="text-base font-bold text-[#134e4a] select-all">{upiData.upiId}</div>
            <div className="w-full text-left bg-[#f6f5f0] rounded-xl p-3.5 text-sm space-y-1">
              <div><strong>Bank:</strong> {upiData.bankName}</div>
              <div><strong>Holder:</strong> {upiData.accountHolder}</div>
              <div><strong>Account (masked):</strong> <span className="tabular-nums">{upiData.accountMasked}</span></div>
              <div><strong>IFSC:</strong> <span className="tabular-nums">{upiData.ifsc}</span></div>
            </div>
            <p className="text-xs text-slate-500">{upiData.disclaimer}</p>
          </div>
        ) : (
          <div className="py-8 text-center text-slate-500">{t('common.loading')}</div>
        )}
      </Modal>
    </div>
  );
};
