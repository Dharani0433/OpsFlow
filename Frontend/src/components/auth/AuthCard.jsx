import React from 'react';
import Icon from '../common/Icon';

/**
 * Reusable Authentication Card
 *
 * White elevated card container used across all centered auth flows
 * (VerifyEmail, ForgotPassword, ResetPassword, AcceptInvitation, SelectWorkspace).
 *
 * Supports an optional top icon badge, title, subtitle, and content slot.
 */
export default function AuthCard({
  icon,
  iconBg = 'bg-primary-fixed/40',
  iconColor = 'text-primary',
  title,
  subtitle,
  badge,
  children,
  className = '',
}) {
  return (
    <div
      className={`w-full max-w-full sm:max-w-md mx-auto bg-surface-container-lowest p-5 sm:p-8 md:p-10 rounded-2xl shadow-xl border border-surface-container-high/40 flex flex-col items-center min-w-0 box-border ${className}`}
    >
      {/* Icon Badge */}
      {icon && (
        <div
          className={`w-14 h-14 rounded-full ${iconBg} ${iconColor} flex items-center justify-center mb-5 shrink-0 shadow-sm`}
        >
          <Icon name={icon} size={28} />
        </div>
      )}

      {/* Header Info */}
      {(title || subtitle || badge) && (
        <div className="flex flex-col items-center text-center gap-1.5 mb-6 w-full min-w-0">
          {badge && <div className="mb-1">{badge}</div>}
          {title && (
            <h1 className="font-headline-xl text-2xl sm:text-3xl text-on-surface tracking-tight font-bold text-center w-full break-words">
              {title}
            </h1>
          )}
          {subtitle && (
            <p className="font-body-md text-sm sm:text-body-md text-on-surface-variant w-full max-w-sm text-center break-words">
              {subtitle}
            </p>
          )}
        </div>
      )}

      {/* Main Form / Content */}
      <div className="w-full min-w-0">{children}</div>
    </div>
  );
}
