import React from 'react';
import Icon from '../common/Icon';

/**
 * Reusable Authentication Status Banner
 *
 * Used for form-level error alerts, neutral email confirmation notes,
 * expired token warnings, or feedback messages.
 */
export default function AuthStatus({
  type = 'info',
  title,
  message,
  onDismiss,
  className = '',
}) {
  const typeConfigs = {
    error: {
      bg: 'bg-error-container text-on-error-container border-error/20',
      icon: 'error',
      iconColor: 'text-error',
    },
    warning: {
      bg: 'bg-[#fffbeb] text-[#92400e] border-amber-200',
      icon: 'warning',
      iconColor: 'text-amber-600',
    },
    success: {
      bg: 'bg-[#ecfdf5] text-[#065f46] border-emerald-200',
      icon: 'check_circle',
      iconColor: 'text-[#10b981]',
    },
    info: {
      bg: 'bg-surface-container text-on-surface border-outline-variant/40',
      icon: 'info',
      iconColor: 'text-primary',
    },
  };

  const config = typeConfigs[type] || typeConfigs.info;

  return (
    <div
      role="alert"
      className={`w-full p-3.5 rounded-xl border flex items-start gap-3 text-body-sm text-[13px] ${config.bg} ${className}`}
    >
      <span className={`shrink-0 mt-0.5 ${config.iconColor}`}>
        <Icon name={config.icon} size={20} />
      </span>
      <div className="flex-1 flex flex-col gap-0.5">
        {title && <span className="font-semibold">{title}</span>}
        {message && <p className="leading-snug">{message}</p>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss alert"
          className="text-current opacity-60 hover:opacity-100 p-0.5 rounded focus:outline-none"
        >
          <span className="material-symbols-outlined text-[16px]">close</span>
        </button>
      )}
    </div>
  );
}
