import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2, Plus, XCircle } from 'lucide-react';
import { formatINR } from '../../shared/modules/ledger.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Field, Modal, SectionHeader } from '../components/Ui';

export const ExpensesPage: React.FC = () => {
  const { t, lang, can, toast } = useApp();
  const [tab, setTab] = useState<'expenses' | 'approvals' | 'budget' | 'vendors'>('expenses');
  const [expenses, setExpenses] = useState<Array<Record<string, unknown>>>([]);
  const [approvals, setApprovals] = useState<Array<Record<string, unknown>>>([]);
  const [budget, setBudget] = useState<Array<{ category: string; budgetPaise: number; actualPaise: number; utilizationPct: number }>>([]);
  const [vendors, setVendors] = useState<Array<Record<string, unknown>>>([]);
  const [openAdd, setOpenAdd] = useState(false);
  const [cat, setCat] = useState('repairs');
  const [amt, setAmt] = useState('');
  const [desc, setDesc] = useState('');
  const [ref, setRef] = useState('');

  const load = useCallback(() => {
    apiGet<{ expenses: Array<Record<string, unknown>> }>('/expenses').then((d) => setExpenses(d.expenses)).catch(() => {});
    apiGet<{ approvals: Array<Record<string, unknown>> }>('/approvals').then((d) => setApprovals(d.approvals)).catch(() => {});
    apiGet<{ lines: typeof budget }>('/budget').then((d) => setBudget(d.lines)).catch(() => {});
    apiGet<{ vendors: Array<Record<string, unknown>> }>('/vendors').then((d) => setVendors(d.vendors)).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiPost<{ status: string }>('/expenses', {
        category: cat,
        amountInr: amt,
        description: desc,
        reference: ref,
        expenseDate: new Date().toISOString().slice(0, 10),
      });
      toast(res.status === 'pending_approval' ? 'Queued for 2 office-bearer approval (threshold rule).' : 'Expense recorded.');
      setOpenAdd(false);
      setAmt('');
      setDesc('');
      setRef('');
      load();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  const vote = async (id: string, decision: 'approve' | 'reject') => {
    try {
      const res = await apiPost<{ status: string; approveCount: number; required: number }>(`/approvals/${id}/vote`, { decision });
      toast(`Recorded ${decision} (${res.approveCount}/${res.required}). Status: ${res.status}`);
      load();
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  const pendingCount = approvals.filter((a) => a.status === 'pending').length;

  return (
    <div className="space-y-4">
      <SectionHeader
        title={t('expenses.title')}
        subtitle="Segregation of duties enforced: requester cannot approve their own payment."
        actions={
          can('expenses.record') && (
            <button type="button" onClick={() => setOpenAdd(true)} className="kk-btn kk-btn-primary">
              <Plus size={18} /> {t('expenses.recordExpense')}
            </button>
          )
        }
      />

      <div className="flex flex-wrap gap-1.5 bg-[#efeee7] p-1 rounded-xl">
        {([
          ['expenses', t('expenses.title').split(',')[0]],
          ['approvals', `${t('expenses.approvalNeeded')} (${pendingCount})`],
          ['budget', t('expenses.budgetVsActual')],
          ['vendors', t('expenses.vendors')],
        ] as const).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className="min-h-[44px] px-4 rounded-lg text-sm font-semibold"
            style={{ background: tab === key ? '#fff' : 'transparent', color: tab === key ? '#134e4a' : '#475569' }}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'expenses' && (
        <div className="kk-card !p-0 divide-y divide-slate-100 overflow-hidden">
          {expenses.slice(0, 80).map((ex) => (
            <div key={String(ex.id)} className="px-4 py-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="font-semibold text-sm text-slate-900">
                  {lang === 'ta' && ex.description_ta ? String(ex.description_ta) : String(ex.description)}
                </div>
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-2 mt-0.5">
                  <span>{String(ex.expense_date)}</span>
                  <Badge tone="neutral">{t(`expenses.categories.${String(ex.category)}`)}</Badge>
                  <Badge tone={ex.status === 'approved' ? 'ok' : ex.status === 'rejected' ? 'danger' : 'amber'}>
                    {String(ex.status)}
                  </Badge>
                </div>
              </div>
              <div className="font-bold tabular-nums text-sm text-slate-900 shrink-0">{formatINR(Number(ex.amount_paise))}</div>
            </div>
          ))}
        </div>
      )}

      {tab === 'approvals' && (
        <div className="space-y-3">
          {approvals.map((a) => {
            const votes = (a.votes as Array<{ actor_name: string; decision: string }>) || [];
            return (
              <div key={String(a.id)} className="kk-card space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="font-bold text-slate-900">{String(a.title)}</div>
                    <div className="text-xs text-slate-500">
                      Requested by: {String(a.requested_by_name || a.requested_by)} · Requires {String(a.required_approvals)} approvals
                    </div>
                  </div>
                  <Badge tone={a.status === 'approved' ? 'ok' : a.status === 'rejected' ? 'danger' : 'amber'}>
                    {String(a.status)}
                  </Badge>
                </div>
                {votes.length > 0 && (
                  <div className="text-xs text-slate-600">
                    Votes: {votes.map((v) => `${v.actor_name} (${v.decision})`).join(', ')}
                  </div>
                )}
                {a.status === 'pending' && (can('expenses.approve') || can('writeoff.approve')) && (
                  <div className="flex gap-2 pt-1">
                    <button type="button" onClick={() => vote(String(a.id), 'approve')} className="kk-btn kk-btn-primary !min-h-[42px] text-sm">
                      <CheckCircle2 size={16} /> {t('expenses.approve')}
                    </button>
                    <button type="button" onClick={() => vote(String(a.id), 'reject')} className="kk-btn kk-btn-ghost !min-h-[42px] text-sm">
                      <XCircle size={16} /> Reject
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {tab === 'budget' && (
        <div className="kk-card space-y-3">
          {budget.map((b) => (
            <div key={b.category}>
              <div className="flex items-center justify-between text-sm mb-1">
                <span className="font-semibold text-slate-800">{t(`expenses.categories.${b.category}`)}</span>
                <span className="tabular-nums text-xs text-slate-600">
                  {formatINR(b.actualPaise)} / {formatINR(b.budgetPaise)} ({b.utilizationPct}%)
                </span>
              </div>
              <div className="w-full h-2.5 bg-slate-200 rounded-full overflow-hidden">
                <div
                  className="h-full rounded-full"
                  style={{
                    width: `${Math.min(100, b.utilizationPct)}%`,
                    background: b.utilizationPct > 100 ? '#b91c1c' : b.utilizationPct > 80 ? '#d97706' : '#0f766e',
                  }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'vendors' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {vendors.map((v) => (
            <div key={String(v.id)} className="kk-card">
              <div className="flex items-center justify-between gap-2">
                <div className="font-bold text-slate-900">{String(v.name)}</div>
                <Badge tone="neutral">{t(`expenses.categories.${String(v.category)}`)}</Badge>
              </div>
              {Boolean(v.contact_name) && <div className="text-xs text-slate-600 mt-1">Contact: {String(v.contact_name)} · {String(v.phone || '')}</div>}
              {Boolean(v.private_notes) && (
                <div className="text-xs bg-amber-50 border border-amber-200 rounded-lg p-2 mt-2 text-amber-900">
                  <strong>Committee note ({String(v.private_rating || '-')}/5):</strong> {String(v.private_notes)}
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      <Modal open={openAdd} onClose={() => setOpenAdd(false)} title={t('expenses.recordExpense')}>
        <form onSubmit={submitExpense}>
          <Field label="Category">
            <select className="kk-input" value={cat} onChange={(e) => setCat(e.target.value)}>
              {['security', 'housekeeping', 'lift', 'generator', 'power', 'water', 'repairs', 'garden', 'insurance', 'statutory', 'events', 'miscellaneous'].map((c) => (
                <option key={c} value={c}>{t(`expenses.categories.${c}`)}</option>
              ))}
            </select>
          </Field>
          <Field label={t('common.amount')} hint="Amounts above ₹15,000 require two office-bearer approvals.">
            <input className="kk-input tabular-nums" type="number" step="0.01" min="1" value={amt} onChange={(e) => setAmt(e.target.value)} required />
          </Field>
          <Field label="Description">
            <input className="kk-input" value={desc} onChange={(e) => setDesc(e.target.value)} required />
          </Field>
          <Field label="Bill / Ref #">
            <input className="kk-input" value={ref} onChange={(e) => setRef(e.target.value)} />
          </Field>
          <button type="submit" className="kk-btn kk-btn-primary w-full">{t('common.save')}</button>
        </form>
      </Modal>
    </div>
  );
};
