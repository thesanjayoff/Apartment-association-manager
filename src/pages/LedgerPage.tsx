import React, { useCallback, useEffect, useState } from 'react';
import { Download, MessageCircle, Plus, Printer, RotateCcw, Search, ShieldCheck } from 'lucide-react';
import { formatINR } from '../../shared/modules/ledger.js';
import { bilingualSearchMatch } from '../../shared/tamil.js';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, EmptyState, Field, Modal, SectionHeader, StatCard } from '../components/Ui';

interface LedgerEventRow {
  id: string;
  seq: number;
  entryType: string;
  debitAccount: string;
  creditAccount: string;
  amountPaise: number;
  occurredAt: string;
  description: string;
  reason: string | null;
  reversesEventId: string | null;
  hash: string;
}

interface ReceiptRow {
  id: string;
  receipt_no: string;
  unit_number?: string;
  amount_paise: number;
  paid_date: string;
  mode: string;
  reference: string | null;
  cheque_status: string | null;
  reversed_by_event_id: string | null;
}

interface FlatDueRow {
  id: string;
  unitNumber: string;
  flatType: string;
  areaSqft: number;
  residentName: string;
  balancePaise: number;
}

export const LedgerPage: React.FC = () => {
  const { lang, t, can, toast } = useApp();
  const [tab, setTab] = useState<'my' | 'flats' | 'receipts' | 'structures'>('my');
  const [query, setQuery] = useState('');
  const [myData, setMyData] = useState<{ flat: { id: string; unit_number: string } | null; balancePaise: number; events: LedgerEventRow[]; receipts: ReceiptRow[] } | null>(null);
  const [allFlats, setAllFlats] = useState<FlatDueRow[]>([]);
  const [receipts, setReceipts] = useState<ReceiptRow[]>([]);
  const [structures, setStructures] = useState<Array<Record<string, unknown>>>([]);
  const [payOpen, setPayOpen] = useState(false);
  const [payFlatId, setPayFlatId] = useState('');
  const [payAmount, setPayAmount] = useState('');
  const [payMode, setPayMode] = useState('upi');
  const [payRef, setPayRef] = useState('');
  const [payDate, setPayDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [revTarget, setRevTarget] = useState<LedgerEventRow | null>(null);
  const [revReason, setRevReason] = useState('');
  const [billPeriod, setBillPeriod] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 1);
    return d.toISOString().slice(0, 7);
  });

  const canAllDues = can('finance.all_dues_read');
  const canRecord = can('receipts.record');

  const loadAll = useCallback(async () => {
    apiGet<typeof myData>('/ledger/my-flat').then(setMyData).catch(() => {});
    apiGet<{ receipts: ReceiptRow[] }>('/receipts').then((d) => setReceipts(d.receipts)).catch(() => {});
    apiGet<{ structures: Array<Record<string, unknown>> }>('/dues-structures').then((d) => setStructures(d.structures)).catch(() => {});
    if (canAllDues) {
      apiGet<{ flats: FlatDueRow[] }>('/ledger/flats-dues').then((d) => {
        setAllFlats(d.flats);
        if (d.flats.length && !payFlatId) setPayFlatId(d.flats[0].id);
      }).catch(() => {});
    }
  }, [canAllDues, payFlatId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiPost<{ receiptNo: string }>('/receipts', {
        flatId: payFlatId,
        amountInr: payAmount,
        mode: payMode,
        reference: payRef,
        paidDate: payDate,
      });
      toast(`Receipt ${res.receiptNo} recorded!`);
      setPayOpen(false);
      setPayAmount('');
      setPayRef('');
      loadAll();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  const handleGenerateBills = async () => {
    try {
      const res = await apiPost<{ entriesCreated: number; flats: number }>('/dues/generate', { period: billPeriod });
      toast(`Generated ${res.entriesCreated} entries for ${res.flats} flats (${billPeriod}).`);
      loadAll();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revTarget) return;
    try {
      await apiPost(`/ledger/events/${revTarget.id}/reverse`, { reason: revReason });
      toast('Reversing entry appended (original preserved).');
      setRevTarget(null);
      setRevReason('');
      loadAll();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  const shareReceipt = async (id: string) => {
    const res = await apiGet<{ whatsappUrl: string }>(`/receipts/${id}/share?lang=${lang}`);
    window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const sendPoliteReminder = async (flatId: string) => {
    const res = await apiPost<{ whatsappUrl: string }>('/reminders/dues-link', { flatId, lang });
    window.open(res.whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const updateCheque = async (id: string, status: string) => {
    await apiPut(`/receipts/${id}/cheque`, { status });
    toast(`Cheque marked ${status}`);
    loadAll();
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={t('ledger.title')}
        subtitle={t('ledger.appendOnly')}
        actions={
          canRecord && (
            <button type="button" onClick={() => setPayOpen(true)} className="kk-btn kk-btn-primary">
              <Plus size={18} /> {t('ledger.recordPayment')}
            </button>
          )
        }
      />

      <div className="flex flex-wrap gap-1.5 bg-[#efeee7] p-1 rounded-xl">
        {([
          ['my', t('ledger.myLedger'), true],
          ['flats', t('ledger.allFlats'), canAllDues],
          ['receipts', t('ledger.receipt'), true],
          ['structures', t('ledger.duesStructures'), true],
        ] as const)
          .filter(([, , show]) => show)
          .map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className="min-h-[44px] px-4 rounded-lg text-sm font-semibold transition-colors"
              style={{
                background: tab === key ? '#fff' : 'transparent',
                color: tab === key ? '#134e4a' : '#475569',
              }}
            >
              {label}
            </button>
          ))}
      </div>

      {!canAllDues && (
        <div className="text-xs text-slate-600 bg-white border border-[#dddad0] rounded-xl px-3 py-2 flex items-center gap-2">
          <ShieldCheck size={16} className="text-[#134e4a] shrink-0" />
          <span>{t('ledger.noDefaulterList')}</span>
        </div>
      )}

      {/* Search bar (Tamil / English / Tanglish) */}
      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input
          className="kk-input !pl-10"
          placeholder={t('app.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {tab === 'my' && myData && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <StatCard
              label={myData.flat ? `${t('home.myFlat')} ${myData.flat.unit_number}` : t('home.myFlat')}
              value={myData.balancePaise === 0 ? '₹0' : formatINR(Math.abs(myData.balancePaise))}
              hint={myData.balancePaise > 0 ? 'Balance due' : myData.balancePaise < 0 ? 'Advance credit' : 'Settled'}
              tone={myData.balancePaise > 0 ? 'amber' : 'brand'}
            />
            <StatCard label="Events" value={String(myData.events.length)} hint="Append-only immutable" />
          </div>

          <div className="kk-card divide-y divide-slate-100 !p-0 overflow-hidden">
            {myData.events
              .filter((ev) => bilingualSearchMatch(`${ev.description} ${ev.entryType} ${ev.occurredAt}`, query))
              .slice()
              .reverse()
              .map((ev) => (
                <div key={ev.id} className="px-4 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold text-sm text-slate-900 truncate">{ev.description}</div>
                    <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                      <span>{ev.occurredAt}</span>
                      <Badge tone={ev.entryType === 'payment' ? 'ok' : ev.entryType === 'reversal' ? 'danger' : 'neutral'}>
                        {ev.entryType}
                      </Badge>
                      <span className="font-mono text-[10px]">#{ev.seq} · {ev.hash.slice(0, 8)}</span>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      className="font-bold tabular-nums text-sm"
                      style={{ color: ev.entryType === 'payment' ? '#065f46' : ev.entryType === 'reversal' ? '#b91c1c' : '#0f172a' }}
                    >
                      {ev.entryType === 'payment' ? '-' : '+'}
                      {formatINR(ev.amountPaise)}
                    </div>
                    {can('ledger.reverse') && !ev.reversesEventId && (
                      <button
                        type="button"
                        onClick={() => setRevTarget(ev)}
                        className="text-[11px] font-semibold text-red-700 hover:underline mt-0.5 inline-flex items-center gap-1"
                      >
                        <RotateCcw size={11} /> {t('ledger.reverse')}
                      </button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {tab === 'flats' && canAllDues && (
        <div className="space-y-3">
          {can('dues.bill_generate') && (
            <div className="kk-card flex flex-wrap items-end gap-3">
              <div className="flex-1 min-w-[160px]">
                <label className="block text-xs font-bold text-slate-700 mb-1">Period (YYYY-MM)</label>
                <input type="month" className="kk-input" value={billPeriod} onChange={(e) => setBillPeriod(e.target.value)} />
              </div>
              <button type="button" onClick={handleGenerateBills} className="kk-btn kk-btn-secondary">
                {t('ledger.generateBills')}
              </button>
            </div>
          )}

          <div className="kk-card !p-0 divide-y divide-slate-100 overflow-hidden">
            {allFlats
              .filter((f) => bilingualSearchMatch(`${f.unitNumber} ${f.residentName}`, query))
              .map((f) => (
                <div key={f.id} className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-bold text-sm text-slate-900">
                      {f.unitNumber} <span className="font-normal text-slate-500">· {f.flatType} ({f.areaSqft} sq.ft)</span>
                    </div>
                    <div className="text-xs text-slate-600">{f.residentName}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className={`font-bold tabular-nums text-sm ${f.balancePaise > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                      {f.balancePaise > 0 ? formatINR(f.balancePaise) : f.balancePaise < 0 ? `Adv ${formatINR(Math.abs(f.balancePaise))}` : 'Clear'}
                    </span>
                    {canRecord && f.balancePaise > 0 && (
                      <button
                        type="button"
                        onClick={() => sendPoliteReminder(f.id)}
                        className="kk-btn kk-btn-ghost !min-h-[38px] !px-2.5 text-xs"
                        title="Send polite WhatsApp reminder from your phone"
                      >
                        <MessageCircle size={14} /> Remind
                      </button>
                    )}
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      {tab === 'receipts' && (
        <div className="space-y-2.5">
          {receipts.length === 0 && <EmptyState message={t('common.noData')} />}
          {receipts
            .filter((r) => bilingualSearchMatch(`${r.receipt_no} ${r.unit_number || ''} ${r.mode} ${r.reference || ''}`, query))
            .slice(0, 60)
            .map((r) => (
              <div key={r.id} className="kk-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-sm text-slate-900">{r.receipt_no}</span>
                    {r.unit_number && <Badge tone="neutral">{r.unit_number}</Badge>}
                    <Badge tone={r.reversed_by_event_id ? 'danger' : 'ok'}>
                      {r.reversed_by_event_id ? 'REVERSED' : r.mode.toUpperCase()}
                    </Badge>
                    {r.cheque_status && <Badge tone={r.cheque_status === 'cleared' ? 'ok' : r.cheque_status === 'bounced' ? 'danger' : 'amber'}>CHQ: {r.cheque_status}</Badge>}
                  </div>
                  <div className="text-xs text-slate-500 mt-1">
                    {r.paid_date} {r.reference ? `· Ref: ${r.reference}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold tabular-nums text-base text-[#134e4a] mr-1">{formatINR(r.amount_paise)}</span>
                  <a href={`/api/receipts/${r.id}/print`} target="_blank" rel="noreferrer" className="kk-btn kk-btn-ghost !min-h-[40px] !px-3 text-xs">
                    <Printer size={14} /> {t('ledger.downloadPdf')}
                  </a>
                  <a href={`/api/receipts/${r.id}/pdf`} target="_blank" rel="noreferrer" className="kk-btn kk-btn-ghost !min-h-[40px] !px-2.5 text-xs">
                    <Download size={14} /> PDF
                  </a>
                  <button type="button" onClick={() => shareReceipt(r.id)} className="kk-btn kk-btn-secondary !min-h-[40px] !px-2.5 text-xs">
                    <MessageCircle size={14} /> {t('ledger.shareWhatsApp')}
                  </button>
                  {canRecord && r.mode === 'cheque' && r.cheque_status !== 'cleared' && r.cheque_status !== 'bounced' && (
                    <button type="button" onClick={() => updateCheque(r.id, 'cleared')} className="kk-btn kk-btn-ghost !min-h-[40px] !px-2.5 text-xs">
                      Mark Cleared
                    </button>
                  )}
                </div>
              </div>
            ))}
        </div>
      )}

      {tab === 'structures' && (
        <div className="space-y-3">
          <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2">
            {t('app.checkBylaws')}
          </div>
          {structures.map((st) => (
            <div key={String(st.id)} className="kk-card">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900">{lang === 'ta' && st.name_ta ? String(st.name_ta) : String(st.name)}</div>
                <Badge tone="brand">{String(st.fund)}</Badge>
              </div>
              <div className="text-sm text-slate-700 mt-1 tabular-nums">
                Mode: <strong>{String(st.calc_mode)}</strong> · Base: {formatINR(Number(st.rate_paise))}
                {Number(st.area_rate_paise) > 0 ? ` + ${formatINR(Number(st.area_rate_paise))}/sq.ft` : ''}
              </div>
              <div className="text-xs text-slate-500 mt-1">
                Effective from: {String(st.effective_from)} {st.resolution_id ? `· Resolution: ${String(st.resolution_id)}` : ''}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal open={payOpen} onClose={() => setPayOpen(false)} title={t('ledger.recordPayment')}>
        <form onSubmit={handleRecordPayment}>
          <Field label="Flat">
            <select className="kk-input" value={payFlatId} onChange={(e) => setPayFlatId(e.target.value)} required>
              {allFlats.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.unitNumber} — {f.residentName} (Due: {formatINR(Math.max(0, f.balancePaise))})
                </option>
              ))}
            </select>
          </Field>
          <Field label={t('common.amount')}>
            <input className="kk-input tabular-nums" type="number" step="0.01" min="1" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} required />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label={t('common.date')}>
              <input className="kk-input" type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} required />
            </Field>
            <Field label="Mode">
              <select className="kk-input" value={payMode} onChange={(e) => setPayMode(e.target.value)}>
                <option value="upi">UPI</option>
                <option value="neft">NEFT / IMPS</option>
                <option value="cheque">Cheque</option>
                <option value="cash">Cash</option>
              </select>
            </Field>
          </div>
          <Field label="UTR / Cheque / Ref #">
            <input className="kk-input" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="e.g. UPI635412890" />
          </Field>
          <button type="submit" className="kk-btn kk-btn-primary w-full mt-2">{t('common.save')}</button>
        </form>
      </Modal>

      {/* Append-only Reversal Modal */}
      <Modal open={Boolean(revTarget)} onClose={() => setRevTarget(null)} title={t('ledger.reverse')}>
        <form onSubmit={handleReverse}>
          <p className="text-sm text-slate-600 mb-3">
            Reversing <strong>{revTarget?.description}</strong> ({revTarget ? formatINR(revTarget.amountPaise) : ''}). The original entry stays immutable.
          </p>
          <Field label={t('ledger.reversalReason')}>
            <input className="kk-input" value={revReason} onChange={(e) => setRevReason(e.target.value)} required minLength={4} />
          </Field>
          <button type="submit" className="kk-btn kk-btn-danger w-full">{t('common.confirm')}</button>
        </form>
      </Modal>
    </div>
  );
};
