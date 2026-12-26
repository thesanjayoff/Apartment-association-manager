import React, { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Lock, Printer } from 'lucide-react';
import { formatINR } from '../../shared/modules/ledger.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Field, MiniBarChart, Modal, SectionHeader, StatCard } from '../components/Ui';

export const ReportsPage: React.FC = () => {
  const { can, toast } = useApp();
  const [summary, setSummary] = useState<{
    cashAndBankPaise: number;
    operatingBankPaise: number;
    sinkingFundPaise: number;
    corpusFundPaise: number;
    totalIncomePaise: number;
    totalExpensePaise: number;
    surplusPaise: number;
    collectionRatePct: number;
    trialBalanceOk: boolean;
    monthlySeries: Array<{ period: string; incomePaise: number; expensePaise: number }>;
    expensesByCategory: Array<{ code: string; nameEn: string; amountPaise: number }>;
  } | null>(null);
  const [ageing, setAgeing] = useState<{ buckets: Record<string, number>; pendingFlatCount: number } | null>(null);
  const [locks, setLocks] = useState<Array<Record<string, unknown>>>([]);
  const [openLock, setOpenLock] = useState(false);
  const [periodLabel, setPeriodLabel] = useState('Q3 FY 2026-27');
  const [lockedFrom, setLockedFrom] = useState('2026-10-01');
  const [lockedTo, setLockedTo] = useState('2026-12-31');
  const [incoming, setIncoming] = useState('');
  const [notes, setNotes] = useState('');

  const load = useCallback(() => {
    apiGet<typeof summary>('/ledger/summary').then(setSummary).catch(() => {});
    if (can('finance.all_dues_read')) {
      apiGet<typeof ageing>('/reports/ageing').then(setAgeing).catch(() => {});
    }
    apiGet<{ locks: Array<Record<string, unknown>> }>('/period-locks').then((d) => setLocks(d.locks)).catch(() => {});
  }, [can]);

  useEffect(() => {
    load();
  }, [load]);

  const lockHandover = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiPost('/period-locks/handover', {
      periodLabel, lockedFrom, lockedTo, incomingTreasurer: incoming, handoverNotes: notes,
      checklist: [
        { item: 'Bank statement reconciled', done: true },
        { item: 'Cash counted & verified', done: true },
        { item: 'Credentials rotated', done: true },
      ],
    });
    toast(`Period ${periodLabel} locked & handover report generated.`);
    setOpenLock(false);
    load();
  };

  if (!summary) return <div className="kk-card text-center py-10">Loading reports…</div>;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Reports, Year-End Pack & Handover"
        subtitle="Statutory year-end formats must be confirmed with your association's accountant."
        actions={
          <div className="flex flex-wrap gap-2">
            <a href="/api/reports/year-end/pdf" target="_blank" rel="noreferrer" className="kk-btn kk-btn-primary !min-h-[42px] text-xs">
              <Printer size={15} /> Year-End PDF
            </a>
            <a href="/api/reports/ledger.xlsx" className="kk-btn kk-btn-secondary !min-h-[42px] text-xs">
              <FileSpreadsheet size={15} /> Excel
            </a>
            <a href="/api/reports/ledger.csv" className="kk-btn kk-btn-ghost !min-h-[42px] text-xs">
              <Download size={15} /> CSV
            </a>
          </div>
        }
      />

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Total Income" value={formatINR(summary.totalIncomePaise, { compact: true })} tone="brand" />
        <StatCard label="Total Expenses" value={formatINR(summary.totalExpensePaise, { compact: true })} tone="amber" />
        <StatCard label="Surplus" value={formatINR(summary.surplusPaise, { compact: true })} tone={summary.surplusPaise >= 0 ? 'brand' : 'danger'} />
        <StatCard label="Trial Balance" value={summary.trialBalanceOk ? 'BALANCED' : 'ALERT'} hint={`${summary.collectionRatePct}% collected`} tone={summary.trialBalanceOk ? 'brand' : 'danger'} />
      </div>

      <div className="kk-card">
        <div className="flex items-center justify-between mb-1">
          <h2 className="font-bold text-base text-slate-900">Monthly Income vs Expenses</h2>
          <div className="flex gap-3 text-xs">
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-[#0f766e] inline-block" /> Income</span>
            <span className="flex items-center gap-1"><span className="w-3 h-3 rounded bg-[#d97706] inline-block" /> Expense</span>
          </div>
        </div>
        <MiniBarChart
          items={summary.monthlySeries.map((m) => ({
            label: m.period.slice(5),
            value: m.incomePaise,
            secondary: m.expensePaise,
          }))}
          formatVal={formatINR}
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <div className="kk-card space-y-2">
          <h2 className="font-bold text-base text-slate-900">Expenses by Category</h2>
          {summary.expensesByCategory.map((e) => (
            <div key={e.code} className="flex justify-between text-sm border-b border-slate-100 pb-1.5 last:border-0">
              <span>{e.nameEn}</span>
              <span className="font-bold tabular-nums">{formatINR(e.amountPaise)}</span>
            </div>
          ))}
        </div>

        {ageing && (
          <div className="kk-card space-y-2">
            <h2 className="font-bold text-base text-slate-900">Dues Ageing (Committee Only)</h2>
            <p className="text-xs text-slate-500">Aggregate buckets only — {ageing.pendingFlatCount} flats with current balance.</p>
            <div className="space-y-1.5 text-sm pt-1">
              <div className="flex justify-between"><span>0–30 days bucket</span><strong className="tabular-nums">{formatINR(ageing.buckets.current_0_30)}</strong></div>
              <div className="flex justify-between"><span>31–60 days bucket</span><strong className="tabular-nums">{formatINR(ageing.buckets.days_31_60)}</strong></div>
              <div className="flex justify-between"><span>61–90 days bucket</span><strong className="tabular-nums">{formatINR(ageing.buckets.days_61_90)}</strong></div>
              <div className="flex justify-between"><span>90+ days bucket</span><strong className="tabular-nums text-amber-700">{formatINR(ageing.buckets.over_90)}</strong></div>
            </div>
          </div>
        )}
      </div>

      {/* Period Locks & Treasurer Handover */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
            <Lock size={17} className="text-[#134e4a]" /> Period Locks & Treasurer Handover
          </h2>
          {can('period.lock_handover') && (
            <button type="button" onClick={() => setOpenLock(true)} className="kk-btn kk-btn-secondary !min-h-[40px] text-xs">
              Close Period & Handover
            </button>
          )}
        </div>
        {locks.map((l) => (
          <div key={String(l.id)} className="kk-card space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-slate-900">{String(l.period_label)} ({String(l.locked_from)} → {String(l.locked_to)})</span>
              <Badge tone="brand"><Lock size={11} /> Locked</Badge>
            </div>
            <div className="text-xs text-slate-600">
              Handover: {String(l.outgoing_treasurer)} → {String(l.incoming_treasurer)} · Closing Bank: {formatINR(Number(l.closing_bank_paise))} · Cash: {formatINR(Number(l.closing_cash_paise))}
            </div>
            <div className="text-xs text-slate-700">{String(l.handover_notes)}</div>
          </div>
        ))}
      </section>

      <Modal open={openLock} onClose={() => setOpenLock(false)} title="Lock Books & Treasurer Handover">
        <form onSubmit={lockHandover}>
          <Field label="Period Label"><input className="kk-input" value={periodLabel} onChange={(e) => setPeriodLabel(e.target.value)} required /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="From"><input type="date" className="kk-input" value={lockedFrom} onChange={(e) => setLockedFrom(e.target.value)} required /></Field>
            <Field label="To"><input type="date" className="kk-input" value={lockedTo} onChange={(e) => setLockedTo(e.target.value)} required /></Field>
          </div>
          <Field label="Incoming Treasurer Name"><input className="kk-input" value={incoming} onChange={(e) => setIncoming(e.target.value)} required /></Field>
          <Field label="Handover Notes (cheque leaves, FD receipts, passbook)"><textarea className="kk-input !min-h-[90px]" value={notes} onChange={(e) => setNotes(e.target.value)} required /></Field>
          <button type="submit" className="kk-btn kk-btn-primary w-full">Lock Period & Record Handover</button>
        </form>
      </Modal>
    </div>
  );
};
