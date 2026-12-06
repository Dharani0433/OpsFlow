import React from 'react';

export function LoadingState({ message = 'Loading workspace data...' }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 px-4 text-center">
      <div className="w-8 h-8 rounded-full border-2 border-[#4F46E5] border-t-transparent animate-spin mb-3" />
      <p className="text-sm text-slate-600">{message}</p>
    </div>
  );
}

export function EmptyState({ icon = 'inbox', title, description, action = null }) {
  return (
    <div className="flex flex-col items-center justify-center py-12 px-6 text-center rounded-xl border border-dashed border-slate-300 bg-white">
      <span className="material-symbols-outlined text-4xl text-slate-400 mb-2">{icon}</span>
      <h3 className="text-base font-semibold text-slate-900">{title}</h3>
      {description && <p className="text-sm text-slate-500 mt-1 max-w-md">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorState({ title = 'Unable to load data', message, onRetry = null }) {
  return (
    <div className="rounded-xl border border-rose-200 bg-rose-50 p-5 text-rose-900">
      <div className="flex items-start gap-3">
        <span className="material-symbols-outlined text-rose-600 mt-0.5">error</span>
        <div className="flex-1 min-w-0">
          <h3 className="text-sm font-semibold">{title}</h3>
          <p className="text-sm text-rose-700 mt-0.5">{message || 'An unexpected error occurred.'}</p>
          {onRetry && (
            <button
              type="button"
              onClick={onRetry}
              className="mt-3 inline-flex items-center gap-1.5 rounded-lg bg-white border border-rose-300 px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 transition-colors"
            >
              Retry
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function StatCard({ label, value, subtitle, icon, accent = 'indigo' }) {
  const accentMap = {
    indigo: 'bg-indigo-50 text-[#4F46E5]',
    emerald: 'bg-emerald-50 text-emerald-700',
    amber: 'bg-amber-50 text-amber-700',
    rose: 'bg-rose-50 text-rose-700',
    slate: 'bg-slate-100 text-slate-700',
  };
  const iconCls = accentMap[accent] || accentMap.indigo;

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm flex items-start justify-between gap-4">
      <div className="min-w-0">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">{label}</p>
        <p className="text-2xl font-bold text-slate-900 mt-1">{value}</p>
        {subtitle && <p className="text-xs text-slate-500 mt-1">{subtitle}</p>}
      </div>
      {icon && (
        <div className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 ${iconCls}`}>
          <span className="material-symbols-outlined text-xl">{icon}</span>
        </div>
      )}
    </div>
  );
}

export function SectionCard({ title, subtitle, action = null, children, className = '' }) {
  return (
    <section className={`rounded-xl border border-slate-200 bg-white shadow-sm ${className}`}>
      {(title || action) && (
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-4">
          <div className="min-w-0">
            {title && <h2 className="text-sm font-semibold text-slate-900">{title}</h2>}
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          {action && <div className="shrink-0">{action}</div>}
        </div>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}
