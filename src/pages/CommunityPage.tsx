import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { apiDelete, apiGet, apiPost } from '../lib/api';
import { useApp } from '../lib/AppContext';
import { Badge, Field, Modal, SectionHeader } from '../components/Ui';

export const CommunityPage: React.FC = () => {
  const { user, can, toast } = useApp();
  const [posts, setPosts] = useState<Array<Record<string, unknown>>>([]);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState('tools_skills');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [flatLabel, setFlatLabel] = useState('');

  const load = useCallback(() => {
    apiGet<{ posts: Array<Record<string, unknown>> }>('/community').then((d) => setPosts(d.posts)).catch(() => {});
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiPost('/community', { kind, title, body, flatLabel });
    toast('Posted to community noticeboard.');
    setOpen(false);
    setTitle('');
    setBody('');
    load();
  };

  const remove = async (id: string) => {
    await apiDelete(`/community/${id}`);
    toast('Removed post.');
    load();
  };

  return (
    <div className="space-y-4">
      <SectionHeader
        title="Community Noticeboard & Sharing"
        subtitle="Tools & skills sharing circle, lost & found, buy/sell, and neighbour events. No ads, no children’s photos."
        actions={
          <button type="button" onClick={() => setOpen(true)} className="kk-btn kk-btn-primary">
            <Plus size={18} /> New Post
          </button>
        }
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        {posts.map((p) => (
          <div key={String(p.id)} className="kk-card space-y-2">
            <div className="flex items-center justify-between gap-2">
              <Badge tone="brand">{String(p.kind).replace('_', ' & ')}</Badge>
              {(String(p.author_id) === user?.id || can('community.moderate')) && (
                <button type="button" onClick={() => remove(String(p.id))} aria-label="Remove post" className="text-slate-400 hover:text-red-600 p-1">
                  <Trash2 size={15} />
                </button>
              )}
            </div>
            <h3 className="font-bold text-slate-900">{String(p.title)}</h3>
            <p className="text-sm text-slate-700">{String(p.body)}</p>
            <div className="text-xs text-slate-500">
              {String(p.flat_label || '')} · Posted by {String(p.author_name || 'Neighbour')}
            </div>
          </div>
        ))}
      </div>

      <Modal open={open} onClose={() => setOpen(false)} title="Post to Community Board">
        <form onSubmit={submit}>
          <Field label="Category">
            <select className="kk-input" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="tools_skills">Tools & Skills Sharing</option>
              <option value="lost_found">Lost & Found</option>
              <option value="buy_sell">Buy / Sell</option>
              <option value="event">Event</option>
            </select>
          </Field>
          <Field label="Title"><input className="kk-input" value={title} onChange={(e) => setTitle(e.target.value)} required /></Field>
          <Field label="Details"><textarea className="kk-input !min-h-[90px]" value={body} onChange={(e) => setBody(e.target.value)} required /></Field>
          <Field label="Flat / Spot"><input className="kk-input" placeholder="e.g. B-204 or Gate 1" value={flatLabel} onChange={(e) => setFlatLabel(e.target.value)} /></Field>
          <button type="submit" className="kk-btn kk-btn-primary w-full">Post</button>
        </form>
      </Modal>
    </div>
  );
};
