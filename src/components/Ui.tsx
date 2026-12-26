import React from 'react';
import { X } from 'lucide-react';

export const Badge: React.FC<{
  children: React.ReactNode;
  tone?: 'brand' | 'amber' | 'danger' | 'neutral' | 'ok';
}> = ({ children, tone = 'neutral' }) => {
  const styles: Record<string, React.CSSProperties> = {
    brand: { background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0' },
    ok: { background: '#ecfdf5', color: '#065f46', border: '1px solid #a7f3d0' },
    amber: { background: '#fef3c7', color: '#92400e', border: '1px solid #fcd34d' },
    danger: { background: '#fef2f2', color: '#991b1b', border: '1px solid #fca5a5' },
    neutral: { background: '#f1f5f9', color: '#334155', border: '1px solid #cbd5e1' },
  };
  return (
    <span className="kk-badge" style={styles[tone]}>
      {children}
    </span>
  );
};

export const SectionHeader: React.FC<{
  title: string;
  subtitle?: string;
  actions?: React.ReactNode;
}> = ({ title, subtitle, actions }) => (
  <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between mb-4">
    <div>
      <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
      {subtitle && <p className="text-sm text-slate-600 mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string;
  hint?: string;
  tone?: 'default' | 'brand' | 'amber' | 'danger';
}> = ({ label, value, hint, tone = 'default' }) => {
  const valColor =
    tone === 'brand' ? '#134e4a' : tone === 'amber' ? '#b45309' : tone === 'danger' ? '#b91c1c' : '#0f172a';
  return (
    <div className="kk-card flex flex-col gap-1">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</span>
      <span className="text-xl sm:text-2xl font-bold tabular-nums" style={{ color: valColor }}>
        {value}
      </span>
      {hint && <span className="text-xs text-slate-600">{hint}</span>}
    </div>
  );
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
}> = ({ open, onClose, title, children }) => {
  if (!open) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
      style={{ background: 'rgba(15,23,42,0.48)' }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-white w-full sm:max-w-lg max-h-[90vh] overflow-y-auto rounded-t-2xl sm:rounded-2xl shadow-xl border border-slate-200">
        <div className="sticky top-0 bg-white border-b border-slate-200 px-5 py-3.5 flex items-center justify-between gap-2 z-10">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-11 h-11 rounded-xl flex items-center justify-center hover:bg-slate-100 text-slate-600"
          >
            <X size={22} />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
};

export const EmptyState: React.FC<{ message: string }> = ({ message }) => (
  <div className="kk-card text-center py-8 text-slate-500 text-sm">{message}</div>
);

export const Field: React.FC<{
  label: string;
  children: React.ReactNode;
  hint?: string;
}> = ({ label, children, hint }) => (
  <label className="block mb-3">
    <span className="block text-sm font-semibold text-slate-800 mb-1">{label}</span>
    {children}
    {hint && <span className="block text-xs text-slate-500 mt-1">{hint}</span>}
  </label>
);

export const MiniBarChart: React.FC<{
  items: Array<{ label: string; value: number; secondary?: number }>;
  formatVal?: (v: number) => string;
}> = ({ items, formatVal }) => {
  const max = Math.max(1, ...items.flatMap((i) => [i.value, i.secondary || 0]));
  return (
    <div className="flex items-end gap-2 h-36 pt-3">
      {items.map((item) => (
        <div key={item.label} className="flex-1 flex flex-col items-center gap-1 min-w-0">
          <div className="w-full flex items-end justify-center gap-1 h-24">
            <div
              className="w-1/2 max-w-[18px] rounded-t"
              style={{ height: `${Math.max(4, (item.value / max) * 100)}%`, background: '#0f766e' }}
              title={`${item.label}: ${formatVal ? formatVal(item.value) : item.value}`}
            />
            {item.secondary !== undefined && (
              <div
                className="w-1/2 max-w-[18px] rounded-t"
                style={{ height: `${Math.max(4, (item.secondary / max) * 100)}%`, background: '#d97706' }}
                title={`${item.label}: ${formatVal ? formatVal(item.secondary) : item.secondary}`}
              />
            )}
          </div>
          <span className="text-[10px] font-medium text-slate-600 truncate w-full text-center">{item.label}</span>
        </div>
      ))}
    </div>
  );
};
