import React, { useCallback, useEffect, useState } from 'react';
import { QrCode, Wrench } from 'lucide-react';
import { formatINR } from '../../shared/modules/ledger.js';
import { daysUntilDate } from '../../shared/modules/reminders.js';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Modal, SectionHeader } from '../components/Ui';

export const ContractsPage: React.FC = () => {
  const { lang, can, toast } = useApp();
  const [contracts, setContracts] = useState<Array<Record<string, unknown>>>([]);
  const [assets, setAssets] = useState<Array<Record<string, unknown>>>([]);
  const [quotes, setQuotes] = useState<Array<Record<string, unknown>>>([]);
  const [qrModal, setQrModal] = useState<{ name: string; code: string; qrDataUrl: string } | null>(null);

  const load = useCallback(() => {
    apiGet<{ contracts: Array<Record<string, unknown>> }>('/contracts').then((d) => setContracts(d.contracts)).catch(() => {});
    apiGet<{ assets: Array<Record<string, unknown>> }>('/assets').then((d) => setAssets(d.assets)).catch(() => {});
    if (can('contracts.manage')) {
      apiGet<{ quotes: Array<Record<string, unknown>> }>('/quotes').then((d) => setQuotes(d.quotes)).catch(() => {});
    }
  }, [can]);

  useEffect(() => {
    load();
  }, [load]);

  const logVisit = async (id: string) => {
    await apiPut(`/contracts/${id}/visit`, { proofNote: `Visit logged ${new Date().toISOString().slice(0, 10)}` });
    toast('Service visit recorded.');
    load();
  };

  const openQr = async (id: string) => {
    const d = await apiGet<{ asset: { name: string; asset_code: string }; qrDataUrl: string }>(`/assets/${id}/qr`);
    setQrModal({ name: d.asset.name, code: d.asset.asset_code, qrDataUrl: d.qrDataUrl });
  };

  const selectQuote = async (id: string) => {
    await apiPost(`/quotes/${id}/select`);
    toast('Preferred quote selected.');
    load();
  };

  return (
    <div className="space-y-5">
      <SectionHeader title="Contracts, Asset Register & Quotes" subtitle="Track AMC renewals, promised vs delivered visits, QR asset labels, and tender comparisons." />

      <section className="space-y-3">
        <h2 className="font-bold text-base text-slate-900">Vendor Contracts & AMCs</h2>
        {contracts.map((c) => {
          const days = daysUntilDate(String(c.end_date));
          return (
            <div key={String(c.id)} className="kk-card flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-bold text-slate-900">{String(c.title)}</span>
                  <Badge tone={days <= 30 ? 'amber' : 'ok'}>{days} days left</Badge>
                </div>
                <div className="text-xs text-slate-600 mt-1">
                  {String(c.vendor_name || '')} · {formatINR(Number(c.cost_paise))} ({String(c.payment_schedule)}) · Ends {String(c.end_date)}
                </div>
                <div className="text-xs text-[#134e4a] font-semibold mt-1">
                  Visits delivered: {String(c.visits_delivered)} / {String(c.visits_promised)} promised
                </div>
              </div>
              {can('contracts.manage') && (
                <button type="button" onClick={() => logVisit(String(c.id))} className="kk-btn kk-btn-secondary !min-h-[42px] text-xs shrink-0">
                  + Log Service Visit
                </button>
              )}
            </div>
          );
        })}
      </section>

      <section className="space-y-3">
        <h2 className="font-bold text-base text-slate-900">Asset Register (QR Labels)</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {assets.map((a) => (
            <div key={String(a.id)} className="kk-card flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <Wrench size={15} className="text-[#134e4a]" />
                  <span className="font-bold text-sm text-slate-900">
                    {lang === 'ta' && a.name_ta ? String(a.name_ta) : String(a.name)}
                  </span>
                </div>
                <div className="text-xs text-slate-500 mt-1 font-mono">{String(a.asset_code)} · {String(a.location)}</div>
                <div className="text-xs text-slate-600 mt-1">Next PM: {String(a.next_service_date || '—')}</div>
              </div>
              <button type="button" onClick={() => openQr(String(a.id))} className="kk-btn kk-btn-ghost !min-h-[40px] !px-2.5 text-xs">
                <QrCode size={16} /> QR
              </button>
            </div>
          ))}
        </div>
      </section>

      {quotes.length > 0 && (
        <section className="space-y-3">
          <h2 className="font-bold text-base text-slate-900">Quote Comparison (Side-by-Side)</h2>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {quotes.map((q) => (
              <div key={String(q.id)} className="kk-card flex flex-col justify-between gap-2" style={q.selected ? { borderColor: '#134e4a', background: '#ecfdf5' } : undefined}>
                <div>
                  <div className="font-bold text-sm text-slate-900">{String(q.vendor_name)}</div>
                  <div className="text-xl font-bold text-[#134e4a] tabular-nums mt-1">{formatINR(Number(q.amount_paise))}</div>
                  <div className="text-xs text-slate-600 mt-1">{String(q.warranty_note)}</div>
                  <div className="text-xs text-slate-500">{String(q.timeline_note)}</div>
                </div>
                <button type="button" onClick={() => selectQuote(String(q.id))} className="kk-btn kk-btn-secondary !min-h-[40px] text-xs mt-2">
                  {q.selected ? 'Selected ✓' : 'Select Quote'}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      <Modal open={Boolean(qrModal)} onClose={() => setQrModal(null)} title={qrModal?.name || 'Asset QR'}>
        {qrModal && (
          <div className="flex flex-col items-center gap-3">
            <img src={qrModal.qrDataUrl} alt={qrModal.code} className="w-52 h-52 border rounded-xl p-2 bg-white" />
            <div className="font-mono text-sm font-bold">{qrModal.code}</div>
            <button type="button" onClick={() => window.print()} className="kk-btn kk-btn-primary">Print QR Label</button>
          </div>
        )}
      </Modal>
    </div>
  );
};
