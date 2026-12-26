import React, { useCallback, useEffect, useState } from 'react';
import { Lock, Mic, Plus, Search, ThumbsUp } from 'lucide-react';
import { bilingualSearchMatch } from '../../shared/tamil.js';
import { apiGet, apiPost, apiPut } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Field, Modal, SectionHeader, StatCard } from '../components/Ui';

interface ComplaintRow {
  id: string;
  category: string;
  unit_number: string | null;
  location: string | null;
  title: string;
  description: string;
  urgency: string;
  is_private: number;
  is_anonymous: number;
  status: string;
  me_too_count: number;
  overdue: boolean;
  mediation_note: string | null;
  proof_note: string | null;
  timeline: Array<{ status: string; actor_name: string; note: string; created_at: string }>;
}

export const ComplaintsPage: React.FC = () => {
  const { t, can, toast } = useApp();
  const [complaints, setComplaints] = useState<ComplaintRow[]>([]);
  const [stats, setStats] = useState<{ total: number; openCount: number; medianResolutionHours: number | null; byCategory: Record<string, number> } | null>(null);
  const [query, setQuery] = useState('');
  const [openNew, setOpenNew] = useState(false);
  const [category, setCategory] = useState('water');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [urgency, setUrgency] = useState('normal');
  const [isPrivate, setIsPrivate] = useState(false);
  const [isAnonymous, setIsAnonymous] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceDraft, setVoiceDraft] = useState<string | null>(null);

  const load = useCallback(() => {
    apiGet<{ complaints: ComplaintRow[] }>('/complaints').then((d) => setComplaints(d.complaints)).catch(() => {});
    apiGet<typeof stats>('/complaints/stats/aggregate').then(setStats).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const startTamilVoice = () => {
    const SpeechRec = (window as unknown as { SpeechRecognition?: new () => SpeechRecognition; webkitSpeechRecognition?: new () => SpeechRecognition }).SpeechRecognition
      || (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecognition }).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast('Voice input is not supported in this browser; please type instead.', 'info');
      return;
    }
    const rec = new SpeechRec();
    rec.lang = 'ta-IN';
    rec.interimResults = false;
    setListening(true);
    rec.onresult = (event: SpeechRecognitionEvent) => {
      const text = event.results[0]?.[0]?.transcript || '';
      setVoiceDraft(text);
      setListening(false);
    };
    rec.onerror = () => {
      setListening(false);
      toast('Could not capture voice. Please try again.', 'err');
    };
    rec.onend = () => setListening(false);
    rec.start();
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiPost('/complaints', { category, title, description, location, urgency, isPrivate, isAnonymous, voiceTranscript: voiceDraft });
    toast('Complaint logged.');
    setOpenNew(false);
    setTitle('');
    setDescription('');
    setVoiceDraft(null);
    load();
  };

  const meToo = async (id: string) => {
    const res = await apiPost<{ incremented: boolean }>(`/complaints/${id}/me-too`);
    toast(res.incremented ? 'Added your flat to affected count.' : 'Already marked by your flat.');
    load();
  };

  const updateStatus = async (id: string, status: string) => {
    await apiPut(`/complaints/${id}/status`, { status, note: `Updated to ${status}` });
    toast(`Status updated: ${status}`);
    load();
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title={t('complaints.title')}
        subtitle="Neutral tracking with private mediation for neighbour matters — no public naming."
        actions={
          <button type="button" onClick={() => setOpenNew(true)} className="kk-btn kk-btn-primary">
            <Plus size={18} /> {t('complaints.newComplaint')}
          </button>
        }
      />

      {stats && (
        <div className="grid grid-cols-3 gap-3">
          <StatCard label="Total Logged" value={String(stats.total)} />
          <StatCard label="Active" value={String(stats.openCount)} tone="amber" />
          <StatCard label="Median Resolve" value={stats.medianResolutionHours ? `${stats.medianResolutionHours}h` : '—'} tone="brand" />
        </div>
      )}

      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="kk-input !pl-10" placeholder={t('app.searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      <div className="space-y-3">
        {complaints
          .filter((c) => bilingualSearchMatch(`${c.title} ${c.description} ${c.category} ${c.location || ''}`, query))
          .map((c) => (
            <div key={c.id} className="kk-card space-y-2.5">
              <div className="flex items-start justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <Badge tone={c.status === 'closed' || c.status === 'resolved' ? 'ok' : c.overdue ? 'danger' : 'amber'}>
                    {t(`complaints.statuses.${c.status}`)}
                  </Badge>
                  <Badge tone="neutral">{c.category}</Badge>
                  {c.overdue && <Badge tone="danger">{t('complaints.overdue')}</Badge>}
                  {Boolean(c.is_private) && <Badge tone="brand"><Lock size={11} /> Private</Badge>}
                </div>
                <span className="text-xs text-slate-500">{c.unit_number || 'Common'}</span>
              </div>

              <div>
                <h3 className="font-bold text-slate-900">{c.title}</h3>
                <p className="text-sm text-slate-700 mt-0.5">{c.description}</p>
                {c.location && <p className="text-xs text-slate-500 mt-1">Location: {c.location}</p>}
              </div>

              {c.mediation_note && (
                <div className="text-xs bg-[#ecfdf5] border border-[#a7f3d0] rounded-lg p-2.5 text-[#065f46]">
                  <strong>Mediation note:</strong> {c.mediation_note}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                {!c.is_private && !['resolved', 'closed'].includes(c.status) && (
                  <button type="button" onClick={() => meToo(c.id)} className="kk-btn kk-btn-ghost !min-h-[40px] text-xs">
                    <ThumbsUp size={14} /> {t('complaints.meToo')} ({c.me_too_count})
                  </button>
                )}
                {can('complaints.manage') && !['resolved', 'closed'].includes(c.status) && (
                  <>
                    <button type="button" onClick={() => updateStatus(c.id, 'in_progress')} className="kk-btn kk-btn-ghost !min-h-[40px] text-xs">In Progress</button>
                    <button type="button" onClick={() => updateStatus(c.id, 'resolved')} className="kk-btn kk-btn-secondary !min-h-[40px] text-xs">Resolve</button>
                  </>
                )}
                {c.status === 'resolved' && (
                  <button type="button" onClick={() => updateStatus(c.id, 'closed')} className="kk-btn kk-btn-primary !min-h-[40px] text-xs">Confirm & Close</button>
                )}
              </div>
            </div>
          ))}
      </div>

      <Modal open={openNew} onClose={() => setOpenNew(false)} title={t('complaints.newComplaint')}>
        <form onSubmit={submit} className="space-y-2">
          <div className="grid grid-cols-2 gap-3">
            <Field label="Category">
              <select className="kk-input" value={category} onChange={(e) => setCategory(e.target.value)}>
                {['lift', 'water', 'power', 'security', 'housekeeping', 'parking', 'noise', 'pets', 'leaks', 'drainage', 'garden', 'other'].map((cat) => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </Field>
            <Field label="Urgency">
              <select className="kk-input" value={urgency} onChange={(e) => setUrgency(e.target.value)}>
                <option value="low">Low</option>
                <option value="normal">Normal</option>
                <option value="high">High</option>
                <option value="urgent">Urgent</option>
              </select>
            </Field>
          </div>
          <Field label="Title">
            <input className="kk-input" value={title} onChange={(e) => setTitle(e.target.value)} required />
          </Field>
          <Field label="Location">
            <input className="kk-input" placeholder="e.g. Block B Lift / Corridor" value={location} onChange={(e) => setLocation(e.target.value)} />
          </Field>
          <Field label="Description">
            <textarea className="kk-input !min-h-[100px]" value={description} onChange={(e) => setDescription(e.target.value)} required />
          </Field>

          {/* Tamil Voice Entry with Confirm Screen */}
          <button type="button" onClick={startTamilVoice} className="kk-btn kk-btn-secondary w-full !min-h-[44px] text-sm">
            <Mic size={17} /> {listening ? 'Listening (தமிழ்)…' : t('complaints.voiceTamil')}
          </button>
          {voiceDraft && (
            <div className="bg-amber-50 border border-amber-300 rounded-xl p-3 text-sm space-y-2">
              <div className="text-xs font-bold text-amber-900">{t('complaints.voiceConfirm')}</div>
              <div>{voiceDraft}</div>
              <button
                type="button"
                onClick={() => {
                  setDescription((d) => (d ? `${d}\n${voiceDraft}` : voiceDraft));
                  setTitle((prev) => prev || voiceDraft.slice(0, 60));
                  toast('Voice text added to complaint form.');
                }}
                className="kk-btn kk-btn-ghost !min-h-[38px] text-xs"
              >
                Use this transcript
              </button>
            </div>
          )}

          <label className="flex items-center gap-2.5 text-sm py-1">
            <input type="checkbox" className="w-5 h-5" checked={isPrivate} onChange={(e) => setIsPrivate(e.target.checked)} />
            <span><strong>{t('complaints.privateComplaint')}</strong> — {t('complaints.privateNote')}</span>
          </label>
          <label className="flex items-center gap-2.5 text-sm py-1">
            <input type="checkbox" className="w-5 h-5" checked={isAnonymous} onChange={(e) => setIsAnonymous(e.target.checked)} />
            <span><strong>{t('complaints.anonymous')}</strong> — {t('complaints.anonymousLimit')}</span>
          </label>

          <button type="submit" className="kk-btn kk-btn-primary w-full mt-2">{t('common.save')}</button>
        </form>
      </Modal>
    </div>
  );
};

interface SpeechRecognition {
  lang: string;
  interimResults: boolean;
  onresult: (event: SpeechRecognitionEvent) => void;
  onerror: () => void;
  onend: () => void;
  start: () => void;
}
interface SpeechRecognitionEvent {
  results: { [key: number]: { [key: number]: { transcript: string } } };
}
