import React, { useEffect, useState } from 'react';
import { BookOpen, Calendar, FileCheck2, Search } from 'lucide-react';
import { bilingualSearchMatch } from '../../shared/tamil.js';
import { daysUntilDate } from '../../shared/modules/reminders.js';
import { apiGet } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, SectionHeader } from '../components/Ui';

export const MeetingsPage: React.FC = () => {
  const { lang, t } = useApp();
  const [data, setData] = useState<{
    meetings: Array<Record<string, unknown>>;
    resolutions: Array<Record<string, unknown>>;
    bylaws: Array<Record<string, unknown>>;
    compliance: Array<Record<string, unknown>>;
  } | null>(null);
  const [query, setQuery] = useState('');

  useEffect(() => {
    apiGet<typeof data>('/meetings').then(setData).catch(() => {});
  }, []);

  if (!data) return <div className="kk-card text-center py-10">{t('common.loading')}</div>;

  return (
    <div className="space-y-5">
      <SectionHeader
        title="Meetings, Resolutions, Bylaws & Compliance"
        subtitle="Decisions are linked to the dues, contracts, and rules they govern."
        actions={
          <a href="/api/meetings/calendar.ics" className="kk-btn kk-btn-secondary">
            <Calendar size={16} /> Export .ics Calendar
          </a>
        }
      />

      <div className="relative">
        <Search size={18} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
        <input className="kk-input !pl-10" placeholder={t('app.searchPlaceholder')} value={query} onChange={(e) => setQuery(e.target.value)} />
      </div>

      {/* Meetings */}
      <section className="space-y-3">
        <h2 className="font-bold text-base text-slate-900">Meetings & Quorum</h2>
        {data.meetings.map((m) => (
          <div key={String(m.id)} className="kk-card space-y-2">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div className="font-bold text-slate-900">
                {lang === 'ta' && m.title_ta ? String(m.title_ta) : String(m.title)}
              </div>
              <Badge tone={m.status === 'completed' ? 'ok' : 'brand'}>{String(m.status)}</Badge>
            </div>
            <div className="text-xs text-slate-600">
              {String(m.meeting_date)} · {String(m.start_time)}–{String(m.end_time)} · {String(m.location)} · Quorum: {String(m.attended_count)}/{String(m.quorum_required)}
            </div>
            {Boolean(m.agenda) && <div className="text-xs text-slate-700 whitespace-pre-line bg-[#f6f5f0] p-2.5 rounded-lg">{String(m.agenda)}</div>}
            {Boolean(m.minutes) && <div className="text-sm text-slate-800 border-l-4 border-[#134e4a] pl-3">{String(m.minutes)}</div>}
          </div>
        ))}
      </section>

      {/* Decisions & Resolutions Register */}
      <section className="space-y-3">
        <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
          <FileCheck2 size={18} className="text-[#134e4a]" /> Decisions & Resolutions Register
        </h2>
        {data.resolutions
          .filter((r) => bilingualSearchMatch(`${r.title} ${r.body} ${r.ref_no}`, query))
          .map((r) => (
            <div key={String(r.id)} className="kk-card">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-xs font-bold text-[#134e4a]">{String(r.ref_no)}</span>
                <Badge tone={r.status === 'completed' ? 'ok' : 'amber'}>{String(r.status)}</Badge>
              </div>
              <div className="font-bold text-slate-900 mt-1">{lang === 'ta' && r.title_ta ? String(r.title_ta) : String(r.title)}</div>
              <div className="text-sm text-slate-700 mt-0.5">{String(r.body)}</div>
              <div className="text-xs text-slate-500 mt-1">
                Owner: {String(r.action_owner || '—')} · Due: {String(r.due_date || '—')} · Linked: {String(r.linked_record_type || '—')}
              </div>
            </div>
          ))}
      </section>

      {/* Bylaws & FAQ */}
      <section className="space-y-3">
        <h2 className="font-bold text-base text-slate-900 flex items-center gap-2">
          <BookOpen size={18} className="text-[#134e4a]" /> Bylaws & FAQ Library
        </h2>
        <div className="text-xs bg-amber-50 border border-amber-200 text-amber-900 rounded-xl px-3 py-2">
          {t('app.checkBylaws')}
        </div>
        {data.bylaws
          .filter((b) => bilingualSearchMatch(`${b.title} ${b.title_ta || ''} ${b.body} ${b.faq_question || ''}`, query))
          .map((b) => (
            <div key={String(b.id)} className="kk-card">
              <div className="text-xs font-mono text-slate-500">Section {String(b.section)}</div>
              <div className="font-bold text-slate-900">{lang === 'ta' && b.title_ta ? String(b.title_ta) : String(b.title)}</div>
              <div className="text-sm text-slate-700 mt-1">{lang === 'ta' && b.body_ta ? String(b.body_ta) : String(b.body)}</div>
            </div>
          ))}
      </section>

      {/* Statutory & Compliance Reminders */}
      <section className="space-y-2.5">
        <h2 className="font-bold text-base text-slate-900">Compliance Reminders (No Tax/Legal Filing)</h2>
        {data.compliance.map((c) => {
          const days = daysUntilDate(String(c.due_date));
          return (
            <div key={String(c.id)} className="kk-card flex items-center justify-between gap-3">
              <div>
                <div className="font-bold text-sm text-slate-900">{lang === 'ta' && c.title_ta ? String(c.title_ta) : String(c.title)}</div>
                <div className="text-xs text-slate-600">{String(c.notes)}</div>
              </div>
              <Badge tone={days <= 30 ? 'amber' : 'neutral'}>{String(c.due_date)}</Badge>
            </div>
          );
        })}
      </section>
    </div>
  );
};
