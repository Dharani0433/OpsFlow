import React from 'react';
import Logo from '../common/Logo';
import Icon from '../common/Icon';

/**
 * Reusable Authentication Header
 *
 * Requirements:
 * - Official OpsFlow logo on the left.
 * - Configurable action on the right (Help & Support by default, Sign out for workspace selection).
 * - No user profile avatars (since user is unauthenticated or in onboarding).
 */
export default function AuthHeader({
  actionType = 'help',
  onActionClick,
  className = '',
}) {
  return (
    <header className={`w-full max-w-full overflow-x-hidden py-4 px-4 sm:px-8 lg:px-10 flex items-center justify-between ${className}`}>
      {/* Left: Logo */}
      <Logo size="md" to="/" />

      {/* Right: Configurable Action */}
      <div className="shrink-0">
        {actionType === 'signout' ? (
          <button
            type="button"
            onClick={onActionClick}
            className="inline-flex items-center gap-1.5 text-on-surface-variant hover:text-error text-body-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1 shrink-0"
          >
            <span>Sign out</span>
            <Icon name="logout" size={18} />
          </button>
        ) : (
          <button
            type="button"
            onClick={onActionClick}
            className="inline-flex items-center gap-1.5 text-on-surface-variant hover:text-on-surface text-xs sm:text-body-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-1 shrink-0"
          >
            <Icon name="help_outline" size={18} />
            <span>Help &amp; Support</span>
          </button>
        )}
      </div>
    </header>
  );
}
