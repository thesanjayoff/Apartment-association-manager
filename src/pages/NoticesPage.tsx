import React, { useCallback, useEffect, useState } from 'react';
import { Check, MessageCircle, Plus, Sparkles, Search, AlertTriangle } from 'lucide-react';
import { bilingualSearchMatch } from '../../shared/tamil.js';
import { apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Field, Modal, SectionHeader } from '../components/Ui';

interface NoticeRow {
  id: string;
  title: string;
  title_ta: string | null;
  body: string;
  body_ta: string | null;
  audience: string;
  priority: string;
  ack_count: number;
  totalFlats: number;
  seenByMe: boolean;
  created_at: string;
  emergencyContacts: Array<{ label: string; number: string; verified: string }> | null;
}

interface PollRow {
  id: string;
  question: string;
  question_ta: string | null;
  options: string[];
  counts: number[];
  totalVotes: number;
  myVote: number | null;
  disclaimer: string;
}

export const NoticesPage: React.FC = () => {
  const { lang, t, can, toast } = useApp();
  const [notices, setNotices] = useState<NoticeRow[]>([]);
  const [polls, setPolls] = useState<PollRow[]>([]);
  const [query, setQuery] = useState('');
  const [openNew, setOpenNew] = useState(false);
  const [title, setTitle] = useState('');
  const [titleTa, setTitleTa] = useState('');
  const [body, setBody] = useState('');
  const [priority, setPriority] = useState('normal');
  const [audience, setAudience] = useState('all');
  const [ackModal, setAckModal] = useState<{ blocks: Array<{ block_name: string; seen_flats: number; total_flats: number }>; pendingFlats: Array<{ unit_number: string }>; pendingHidden: boolean } | null>(null);
  const [aiPreview, setAiPreview] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<{ notices: NoticeRow[] }>('/notices').then((d) => setNotices(d.notices)).catch(() => {});
    apiGet<{ polls: PollRow[] }>('/polls').then((d) => setPolls(d.polls)).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const markSeen = async (id: string) => {
    await apiPost(`/notices/${id}/ack`);
    toast(t('notices.seen'));
    load();
  };

  const viewAcks = async (id: string) => {
    const d = await apiGet<typeof ackModal>(`/notices/${id}/acks?lang=${lang}`);
    setAckModal(d);
  };

  const shareWa = async (id: string) => {
    const d = await apiGet<{ whatsappUrl: string }>(`/notices/${id}/acks?lang=${lang}`);
    window.open(d.whatsappUrl, '_blank', 'noopener,noreferrer');
  };

  const draftWithAi = async () => {
    const res = await apiPost<{ draft: string; sentPreview: string; label: string }>('/ai/draft', {
      task: 'notice',
      input: `${title}\n${body}`,
      lang,
    });
    setBody(res.draft);
    setAiPreview(`${res.label}\n\nSent preview:\n${res.sentPreview}`);
    toast('Draft updated — please review carefully before publishing.', 'info');
  };

  const publish = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiPost('/notices', { title, titleTa, body, priority, audience });
    toast('Notice published.');
    setOpenNew(false);
    setTitle('');
    setTitleTa('');
    setBody('');
    setAiPreview(null);
    load();
  };

  const votePoll = async (pollId: string, idx: number) => {
    await apiPost(`/polls/${pollId}/vote`, { optionIndex: idx });
    toast('Response recorded.');
    load();
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={t('notices.title')}
        subtitle="WhatsApp stays the delivery channel; this app is the permanent record."
        actions={
          can('notices.publish') && (
            <button type="button" onClick={() => setOpenNew(true)} className="kk-btn kk-btn-primary">
              <Plus size={18} /> {t('notices.newNotice')}
            </button>
          )
        }
      />

      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="kk-input !pl-10" placeholder={t('app.searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="space-y-3">
        {notices
          .filter((n) => bilingualSearchMatch(`${n.title} ${n.title_ta || ''} ${n.body} ${n.body_ta || ''}`, query))
          .map((n) => (
            <article
              key={n.id}
              className="kk-card space-y-3"
              style={n.priority === 'emergency' ? { borderColor: '#dc2626', background: '#fef2f2' } : undefined}
            >
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge tone={n.priority === 'emergency' ? 'danger' : n.priority === 'urgent' ? 'amber' : 'brand'}>
                    {n.priority.toUpperCase()}
                  </Badge>
                  <Badge tone="neutral">{n.audience}</Badge>
                </div>
                <span className="text-xs text-slate-500">{n.created_at.slice(0, 10)}</span>
              </div>

              <h3 className="text-base sm:text-lg font-bold text-slate-900">
                {lang === 'ta' && n.title_ta ? n.title_ta : n.title}
              </h3>
              <p className="text-sm text-slate-700 whitespace-pre-line">
                {lang === 'ta' && n.body_ta ? n.body_ta : n.body}
              </p>

              {n.emergencyContacts && (
                <div className="bg-white border border-red-200 rounded-xl p-3 space-y-1.5">
                  <div className="text-xs font-bold text-red-800 flex items-center gap-1.5">
                    <AlertTriangle size={14} /> {t('notices.emergencyBanner')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-xs">
                    {n.emergencyContacts.map((ec) => (
                      <div key={ec.label} className="flex justify-between gap-2 bg-red-50/60 px-2.5 py-1.5 rounded-lg">
                        <span className="font-semibold text-slate-800">{ec.label}</span>
                        <a href={`tel:${ec.number.split('/')[0].trim()}`} className="font-bold text-red-800 underline tabular-nums">
                          {ec.number}
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!n.seenByMe ? (
                  <button type="button" onClick={() => markSeen(n.id)} className="kk-btn kk-btn-primary !min-h-[42px] text-sm">
                    <Check size={16} /> {t('notices.markSeen')}
                  </button>
                ) : (
                  <Badge tone="ok"><Check size={13} /> {t('notices.seen')}</Badge>
                )}
                <button type="button" onClick={() => viewAcks(n.id)} className="kk-btn kk-btn-ghost !min-h-[42px] text-xs tabular-nums">
                  {t('notices.seenCount')}: {n.ack_count}/{n.totalFlats}
                </button>
                <button type="button" onClick={() => shareWa(n.id)} className="kk-btn kk-btn-secondary !min-h-[42px] text-xs">
                  <MessageCircle size={15} /> {t('notices.shareWhatsApp')}
                </button>
              </div>
            </article>
          ))}
      </div>

      {/* Advisory Polls */}
      {polls.length > 0 && (
        <section className="pt-2 space-y-3">
          <h2 className="text-lg font-bold text-slate-900">{t('notices.polls')}</h2>
          {polls.map((p) => (
            <div key={p.id} className="kk-card space-y-3">
              <div className="font-bold text-slate-900">{lang === 'ta' && p.question_ta ? p.question_ta : p.question}</div>
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">{t('notices.pollDisclaimer')}</div>
              <div className="space-y-2">
                {p.options.map((opt, idx) => {
                  const pct = p.totalVotes > 0 ? Math.round((p.counts[idx] / p.totalVotes) * 100) : 0;
                  const chosen = p.myVote === idx;
                  return (
                    <button
                      key={opt}
                      type="button"
                      onClick={() => votePoll(p.id, idx)}
                      className="w-full text-left p-3 rounded-xl border transition-colors relative overflow-hidden"
                      style={{ borderColor: chosen ? '#134e4a' : '#cbd5e1', background: '#fff' }}
                    >
                      <div className="absolute inset-y-0 left-0 bg-[#ecfdf5]" style={{ width: `${pct}%` }} />
                      <div className="relative flex justify-between text-sm font-semibold text-slate-900">
                        <span>{opt} {chosen ? '✓' : ''}</span>
                        <span className="tabular-nums">{pct}% ({p.counts[idx]})</span>
                      </div>
                    </button>
                  );
                })}
              </div>
              <div className="text-xs text-slate-500">Total aggregate responses: {p.totalVotes} (one per flat)</div>
            </div>
          ))}
        </section>
      )}

      {/* Acknowledgements Modal */}
      <Modal open={Boolean(ackModal)} onClose={() => setAckModal(null)} title={t('notices.seenCount')}>
        {ackModal && (
          <div className="space-y-4">
            <div className="space-y-2">
              {ackModal.blocks.map((b) => (
                <div key={b.block_name} className="flex items-center justify-between bg-[#f6f5f0] rounded-xl px-4 py-2.5 text-sm">
                  <span className="font-semibold">{b.block_name}</span>
                  <span className="font-bold tabular-nums text-[#134e4a]">{b.seen_flats}/{b.total_flats}</span>
                </div>
              ))}
            </div>
            {!ackModal.pendingHidden && ackModal.pendingFlats.length > 0 && (
              <div>
                <h3 className="text-xs font-bold uppercase text-slate-600 mb-2">{t('notices.pendingFlats')} ({ackModal.pendingFlats.length})</h3>
                <div className="flex flex-wrap gap-1.5">
                  {ackModal.pendingFlats.map((f) => (
                    <Badge key={f.unit_number} tone="amber">{f.unit_number}</Badge>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Post Notice Modal */}
      <Modal open={openNew} onClose={() => setOpenNew(false)} title={t('notices.newNotice')}>
        <form onSubmit={publish} className="space-y-2">
          <Field label="Title (English)">
            <input className="kk-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <Field label="Title (Tamil — optional)">
            <input className="kk-input" value={titleTa} onChange={(e) => setTitleTa(e.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Priority">
              <select className="kk-input" value={priority} onChange={(e) => setPriority(e.target.value)}>
                <option value="normal">Normal</option>
                <option value="urgent">Urgent</option>
                <option value="emergency">Emergency</option>
              </select>
            </Field>
            <Field label="Audience">
              <select className="kk-input" value={audience} onChange={(e) => setAudience(e.target.value)}>
                <option value="all">All Residents</option>
                <option value="owners">Owners Only</option>
                <option value="tenants">Tenants Only</option>
                <option value="committee">Committee</option>
              </select>
            </Field>
          </div>
          <Field label="Message">
            <textarea className="kk-input !min-h-[110px]" value={body} onChange={(e) => setBody(e.target.value)} required />
          </Field>
          {can('ai.use') && (
            <button type="button" onClick={draftWithAi} className="kk-btn kk-btn-ghost w-full !min-h-[42px] text-xs">
              <Sparkles size={15} /> Polite Draft Helper (Optional Local AI / Template)
            </button>
          )}
          {aiPreview && (
            <pre className="text-[10px] bg-slate-100 rounded-lg p-2 overflow-x-auto whitespace-pre-wrap text-slate-600">{aiPreview}</pre>
          )}
          <button type="submit" className="kk-btn kk-btn-primary w-full mt-2">{t('common.save')}</button>
        </form>
      </Modal>
    </div>
  );
};
