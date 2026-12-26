import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Landmark, Upload } from 'lucide-react';
import { formatINR } from '../../shared/modules/ledger.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, SectionHeader, StatCard } from '../components/Ui';

export const BankImportPage: React.FC = () => {
  const { toast } = useApp();
  const [txs, setTxs] = useState<Array<Record<string, unknown>>>([]);
  const [flats, setFlats] = useState<Array<{ id: string; unitNumber: string }>>([]);
  const [recon, setRecon] = useState<{ bookBankPaise: number; statementBalancePaise: number; unmatchedCreditsPaise: number; unmatchedCount: number; differencePaise: number } | null>(null);
  const [chosenFlat, setChosenFlat] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    apiGet<{ transactions: Array<Record<string, unknown>> }>('/bank/statements').then((d) => setTxs(d.transactions)).catch(() => {});
    apiGet<{ flats: Array<{ id: string; unitNumber: string }> }>('/ledger/flats-dues').then((d) => setFlats(d.flats)).catch(() => {});
    apiGet<typeof recon>('/bank/reconciliation').then(setRecon).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.type === 'application/pdf') {
      const buf = await file.arrayBuffer();
      const b64 = btoa(String.fromCharCode(...new Uint8Array(buf)));
      const res = await apiPost<{ txCount: number; suggestedMatches: number }>('/bank/import', {
        fileName: file.name, mimeType: 'application/pdf', contentBase64: b64,
      });
      toast(`Parsed ${res.txCount} rows (${res.suggestedMatches} suggested matches). Confirm below.`);
    } else {
      const text = await file.text();
      const res = await apiPost<{ txCount: number; suggestedMatches: number }>('/bank/import', {
        fileName: file.name, mimeType: 'text/csv', content: text,
      });
      toast(`Parsed ${res.txCount} rows (${res.suggestedMatches} suggested matches). Confirm below.`);
    }
    e.target.value = '';
    load();
  };

  const confirmMatch = async (tx: Record<string, unknown>) => {
    const id = String(tx.id);
    const flatId = chosenFlat[id] || String(tx.suggested_flat_id || '');
    if (!flatId) {
      toast('Select a flat first.', 'err');
      return;
    }
    try {
      const res = await apiPost<{ receiptNo: string }>(`/bank/transactions/${id}/confirm`, { flatId });
      toast(`Confirmed! Issued Receipt ${res.receiptNo}`);
      load();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Bank Statement Import & Reconciliation"
        subtitle="Parsed locally on your server. Every credit requires explicit treasurer confirmation before posting."
        actions={
          <label className="kk-btn kk-btn-primary cursor-pointer">
            <Upload size={18} /> Import CSV / PDF
            <input type="file" accept=".csv,.txt,.pdf" className="sr-only" onChange={handleFile} />
          </label>
        }
      />

      {recon && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatCard label="Book Bank Balance" value={formatINR(recon.bookBankPaise, { compact: true })} tone="brand" />
          <StatCard label="Statement Balance" value={formatINR(recon.statementBalancePaise, { compact: true })} />
          <StatCard label="Unmatched Credits" value={formatINR(recon.unmatchedCreditsPaise)} hint={`${recon.unmatchedCount} items`} tone="amber" />
          <StatCard label="Difference" value={formatINR(recon.differencePaise)} tone={recon.differencePaise === 0 ? 'brand' : 'amber'} />
        </div>
      )}

      <div className="space-y-2.5">
        {txs.map((tx) => {
          const id = String(tx.id);
          const matched = tx.status === 'matched';
          return (
            <div key={id} className="kk-card flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <Landmark size={15} className="text-[#134e4a]" />
                  <span className="font-bold text-sm text-slate-900">{String(tx.tx_date)}</span>
                  <span className="font-bold tabular-nums text-sm text-[#134e4a]">{formatINR(Number(tx.amount_paise))}</span>
                  <Badge tone={matched ? 'ok' : tx.status === 'suspense' ? 'danger' : 'amber'}>
                    {String(tx.status).toUpperCase()}
                  </Badge>
                  {Number(tx.match_score) > 0 && <Badge tone="brand">Match {String(tx.match_score)}%</Badge>}
                </div>
                <div className="text-sm text-slate-700 mt-1">{String(tx.description)}</div>
                {Boolean(tx.match_reasons) && <div className="text-xs text-[#065f46] mt-0.5">{String(tx.match_reasons)}</div>}
              </div>
              {!matched && tx.direction === 'credit' && (
                <div className="flex items-center gap-2 shrink-0">
                  <select
                    aria-label="Choose matching flat"
                    className="kk-input !min-h-[42px] !w-32 text-xs"
                    value={chosenFlat[id] ?? String(tx.suggested_flat_id || '')}
                    onChange={(e) => setChosenFlat((prev) => ({ ...prev, [id]: e.target.value }))}
                  >
                    <option value="">Select flat…</option>
                    {flats.map((f) => (
                      <option key={f.id} value={f.id}>{f.unitNumber}</option>
                    ))}
                  </select>
                  <button type="button" onClick={() => confirmMatch(tx)} className="kk-btn kk-btn-primary !min-h-[42px] text-xs">
                    <CheckCircle2 size={15} /> Confirm
                  </button>
                </div>
              )}
              {matched && (
                <div className="text-xs font-semibold text-emerald-700">Confirmed → {String(tx.confirmed_unit)}</div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
