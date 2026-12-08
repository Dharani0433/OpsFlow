import React from 'react';

const PROJECT_STATUS_STYLES = {
  PLANNED: 'bg-slate-100 text-slate-700 border-slate-200',
  ACTIVE: 'bg-indigo-50 text-indigo-700 border-indigo-200',
  ON_HOLD: 'bg-amber-50 text-amber-800 border-amber-200',
  COMPLETED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  ARCHIVED: 'bg-gray-100 text-gray-500 border-gray-200',
};

const TASK_STATUS_STYLES = {
  TODO: 'bg-slate-100 text-slate-700 border-slate-200',
  IN_PROGRESS: 'bg-blue-50 text-blue-700 border-blue-200',
  IN_REVIEW: 'bg-violet-50 text-violet-700 border-violet-200',
  DONE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

const PRIORITY_STYLES = {
  LOW: 'bg-slate-100 text-slate-600 border-slate-200',
  MEDIUM: 'bg-sky-50 text-sky-700 border-sky-200',
  HIGH: 'bg-amber-50 text-amber-800 border-amber-200',
  CRITICAL: 'bg-rose-50 text-rose-700 border-rose-200',
};

function formatEnumLabel(value) {
  return String(value || '')
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export function ProjectStatusBadge({ status }) {
  const style = PROJECT_STATUS_STYLES[status] || PROJECT_STATUS_STYLES.PLANNED;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${style}`}>
      {formatEnumLabel(status)}
    </span>
  );
}

export function TaskStatusBadge({ status }) {
  const style = TASK_STATUS_STYLES[status] || TASK_STATUS_STYLES.TODO;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium border ${style}`}>
      {formatEnumLabel(status)}
    </span>
  );
}

export function PriorityBadge({ priority }) {
  const style = PRIORITY_STYLES[priority] || PRIORITY_STYLES.MEDIUM;
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold border ${style}`}>
      {formatEnumLabel(priority)}
    </span>
  );
}

export function RoleBadge({ role }) {
  return (
    <span className="inline-flex items-center px-2 py-0.5 rounded-md text-xs font-semibold bg-indigo-50 text-[#4F46E5] border border-indigo-200">
      {formatEnumLabel(role)}
    </span>
  );
}

export function ProgressBar({ percent = 0, label }) {
  const clamped = Math.max(0, Math.min(100, Number(percent) || 0));
  return (
    <div className="w-full">
      {label !== undefined && (
        <div className="flex items-center justify-between text-xs text-slate-600 mb-1">
          <span>{label}</span>
          <span className="font-semibold text-slate-900">{clamped}%</span>
        </div>
      )}
      <div className="w-full h-2 rounded-full bg-slate-200 overflow-hidden">
        <div
          className="h-full rounded-full bg-[#4F46E5] transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}
