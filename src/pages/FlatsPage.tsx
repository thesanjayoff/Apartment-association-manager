import React, { useCallback, useEffect, useState } from 'react';
import { Eye, QrCode, Search } from 'lucide-react';
import { bilingualSearchMatch } from '../../shared/tamil.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Modal, SectionHeader } from '../components/Ui';

export const FlatsPage: React.FC = () => {
  const { t, can, toast } = useApp();
  const [flats, setFlats] = useState<Array<Record<string, unknown>>>([]);
  const [query, setQuery] = useState('');
  const [revealed, setRevealed] = useState<Record<string, { ownerPhone?: string; tenantPhone?: string }>>({});
  const [invite, setInvite] = useState<{ code: string; qrDataUrl: string } | null>(null);

  const load = useCallback(() => {
    apiGet<{ flats: Array<Record<string, unknown>> }>('/flats').then((d) => setFlats(d.flats)).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const revealContact = async (id: string) => {
    try {
      const d = await apiPost<{ ownerPhone?: string; tenantPhone?: string }>(`/flats/${id}/reveal-contact`, { reason: 'Office communication' });
      setRevealed((prev) => ({ ...prev, [id]: d }));
      toast('Contact revealed & access logged in audit trail.', 'info');
    } catch (err) {
      toast((err as Error).message, 'err');
    }
  };

  const generateInvite = async () => {
    const d = await apiPost<{ code: string; qrDataUrl: string }>('/invites', { role: 'resident', occupancyType: 'owner' });
    setInvite(d);
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={t('nav.flats')}
        subtitle="Phone numbers are masked by default. Revealing a contact logs an audit entry."
        actions={
          can('flats.manage') && (
            <button type="button" onClick={generateInvite} className="kk-btn kk-btn-primary">
              <QrCode size={17} /> Generate Invite QR
            </button>
          )
        }
      />

      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="kk-input !pl-10" placeholder="Search flat, owner, or tenant..." value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="kk-card !p-0 divide-y divide-slate-100 overflow-hidden">
        {flats
          .filter((f) => bilingualSearchMatch(`${f.unitNumber} ${f.ownerName} ${f.tenantName || ''} ${f.blockName || ''}`, query))
          .map((f) => {
            const id = String(f.id);
            const rev = revealed[id];
            return (
              <div key={id} className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-bold text-slate-900">{String(f.unitNumber)}</span>
                    <Badge tone="neutral">{String(f.flatType)} · {String(f.areaSqft)} sq.ft</Badge>
                    <Badge tone={f.occupancyStatus === 'tenant_occupied' ? 'amber' : 'brand'}>
                      {f.occupancyStatus === 'tenant_occupied' ? 'Tenant' : 'Owner'}
                    </Badge>
                  </div>
                  <div className="text-xs text-slate-700 mt-1">
                    Owner: {String(f.ownerName)} ({rev?.ownerPhone || String(f.ownerPhone)})
                    {Boolean(f.tenantName) && ` · Tenant: ${String(f.tenantName)} (${rev?.tenantPhone || String(f.tenantPhone)})`}
                  </div>
                </div>
                {can('residents.contact_private') && !rev && (
                  <button type="button" onClick={() => revealContact(id)} className="kk-btn kk-btn-ghost !min-h-[38px] text-xs shrink-0">
                    <Eye size={14} /> {t('common.privacyConsent')}
                  </button>
                )}
              </div>
            );
          })}
      </div>

      <Modal open={Boolean(invite)} onClose={() => setInvite(null)} title="Invitation Code & QR">
        {invite && (
          <div className="flex flex-col items-center gap-3 text-center">
            <img src={invite.qrDataUrl} alt={invite.code} className="w-48 h-48 border rounded-xl p-2 bg-white" />
            <div className="text-lg font-mono font-bold text-[#134e4a] select-all">{invite.code}</div>
            <p className="text-xs text-slate-600">Share privately with the resident. Office bearers verify the flat after registration.</p>
          </div>
        )}
      </Modal>
    </div>
  );
};
