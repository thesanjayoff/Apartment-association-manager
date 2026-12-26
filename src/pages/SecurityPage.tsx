import React, { useEffect, useState } from 'react';
import { CheckCircle2, Download, HardDriveDownload, ShieldCheck, AlertTriangle } from 'lucide-react';
import { getRoleLabel, type Role } from '../../shared/modules/circles.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, SectionHeader, StatCard } from '../components/Ui';

export const SecurityPage: React.FC = () => {
  const { lang, t, can, toast } = useApp();
  const [matrix, setMatrix] = useState<{ roles: Role[]; matrix: Record<string, Role[]> } | null>(null);
  const [audit, setAudit] = useState<{ logs: Array<Record<string, unknown>>; auditChain: { valid: boolean; count: number }; ledgerChain: { valid: boolean; count: number } } | null>(null);
  const [metrics, setMetrics] = useState<Record<string, unknown> | null>(null);

  useEffect(() => {
    apiGet<typeof matrix>('/permissions').then(setMatrix).catch(() => {});
    if (can('audit.read')) {
      apiGet<typeof audit>('/audit').then(setAudit).catch(() => {});
      apiGet<typeof metrics>('/evaluation/metrics').then(setMetrics).catch(() => {});
    }
  }, [can]);

  const exportPersonalData = async () => {
    const data = await apiGet('/reports/privacy-export');
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'my-association-data.json';
    a.click();
    URL.revokeObjectURL(url);
    toast('Personal data export downloaded.');
  };

  const createBackup = async () => {
    const res = await apiPost<{ fileName: string; algorithm: string }>('/backups/create');
    toast(`Encrypted backup created: ${res.fileName} (${res.algorithm})`);
  };

  return (
    <div className="space-y-5">
      <SectionHeader title="Security, Audit Log & DPDP Privacy" subtitle="Zero ads, zero trackers, hash-chained audit trail, and full data export." />

      {/* Privacy Notice */}
      <div className="kk-card space-y-2 border-[#0f766e] bg-[#ecfdf5]">
        <div className="font-bold text-[#134e4a] flex items-center gap-2">
          <ShieldCheck size={18} /> {t('privacy.title')}
        </div>
        <p className="text-sm text-slate-800">{t('privacy.summary')}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          <button type="button" onClick={exportPersonalData} className="kk-btn kk-btn-secondary !min-h-[42px] text-xs">
            <Download size={15} /> Export My Personal Data (JSON)
          </button>
          {can('backups.manage') && (
            <button type="button" onClick={createBackup} className="kk-btn kk-btn-primary !min-h-[42px] text-xs">
              <HardDriveDownload size={15} /> Create Encrypted Backup
            </button>
          )}
        </div>
      </div>

      {/* Hash Chain Integrity Verification */}
      {audit && (
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <StatCard label="Ledger Hash Chain" value={audit.ledgerChain.valid ? 'VERIFIED' : 'ALERT'} hint={`${audit.ledgerChain.count} immutable events`} tone={audit.ledgerChain.valid ? 'brand' : 'danger'} />
          <StatCard label="Audit Hash Chain" value={audit.auditChain.valid ? 'VERIFIED' : 'ALERT'} hint={`${audit.auditChain.count} chained entries`} tone={audit.auditChain.valid ? 'brand' : 'danger'} />
          <StatCard label="Third-Party Trackers" value="0" hint="Strict local-only CSP" tone="brand" />
        </div>
      )}

      {/* Evaluation Metrics Snapshot */}
      {metrics && (
        <div className="kk-card space-y-2">
          <h2 className="font-bold text-base text-slate-900">Pilot & Evaluation Readiness Metrics</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
            <div className="bg-[#f6f5f0] p-2.5 rounded-lg">Flats: <strong>{String(metrics.flats)}</strong></div>
            <div className="bg-[#f6f5f0] p-2.5 rounded-lg">Avg Notice Ack: <strong>{String(metrics.noticeAvgAckPct)}%</strong></div>
            <div className="bg-[#f6f5f0] p-2.5 rounded-lg">Bank Match Suggested: <strong>{String(metrics.bankCreditsSuggested)}/{String(metrics.bankCreditsTotal)}</strong></div>
            <div className="bg-[#f6f5f0] p-2.5 rounded-lg">Median Resolve: <strong>{metrics.complaintMedianResolutionHours ? `${metrics.complaintMedianResolutionHours}h` : '—'}</strong></div>
          </div>
          <p className="text-xs text-slate-500">{String(metrics.pilotStatus)}</p>
        </div>
      )}

      {/* Permission Matrix */}
      {matrix && (
        <div className="kk-card space-y-2 overflow-x-auto">
          <h2 className="font-bold text-base text-slate-900">Server-Enforced Role Permission Matrix</h2>
          <table className="w-full text-xs border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-slate-200">
                <th className="text-left py-2 pr-3 font-bold text-slate-700">Permission</th>
                {matrix.roles.map((r) => (
                  <th key={r} className="text-center py-2 px-1 font-bold text-slate-700">{getRoleLabel(r, lang).split(' ')[0]}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {Object.entries(matrix.matrix).map(([perm, roles]) => (
                <tr key={perm}>
                  <td className="py-1.5 pr-3 font-mono text-[11px] text-slate-700">{perm}</td>
                  {matrix.roles.map((r) => (
                    <td key={r} className="text-center py-1.5">
                      {roles.includes(r) ? <CheckCircle2 size={14} className="inline text-[#0f766e]" /> : <span className="text-slate-300">·</span>}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Recent Audit Entries */}
      {audit && (
        <div className="kk-card space-y-2">
          <h2 className="font-bold text-base text-slate-900">Recent Chained Audit Events</h2>
          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
            {audit.logs.slice(0, 30).map((l) => (
              <div key={String(l.id)} className="py-2 flex items-start justify-between gap-2 text-xs">
                <div>
                  <span className="font-semibold text-slate-900">{String(l.summary)}</span>
                  <div className="text-slate-500">{String(l.actor_name || l.actor_id)} · {String(l.created_at).slice(0, 19).replace('T', ' ')}</div>
                </div>
                <Badge tone="neutral">#{String(l.seq)} · {String(l.hash).slice(0, 6)}</Badge>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="text-xs text-slate-500 flex items-center gap-1.5">
        <AlertTriangle size={14} /> {t('app.legalDisclaimer')}
      </div>
    </div>
  );
};
