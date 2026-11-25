import React from 'react';
import AuthHeader from '../components/auth/AuthHeader';
import AuthFooter from '../components/auth/AuthFooter';

/**
 * Centered Authentication Layout
 *
 * Dedicated layout for single-column card flows:
 * - Email verification (/verify-email)
 * - Forgot password (/forgot-password)
 * - Reset password (/reset-password)
 * - Employee invitation acceptance (/accept-invitation)
 * - Workspace selection (/select-workspace)
 *
 * Features:
 * - Shared AuthHeader with Logo on left and configurable action (Help / Sign out) on right.
 * - Soft neutral background.
 * - Centered vertical & horizontal card positioning with natural scrolling on mobile.
 * - Standardized legal AuthFooter at the bottom.
 */
export default function CenteredAuthLayout({
  children,
  headerAction = 'help',
  onHeaderActionClick,
  className = '',
}) {
  return (
    <div className={`min-h-screen w-full max-w-full overflow-x-hidden flex flex-col justify-between bg-[#f8faff] text-on-surface ${className}`}>
      {/* Top Header */}
      <AuthHeader actionType={headerAction} onActionClick={onHeaderActionClick} />

      {/* Centered Main Area */}
      <main className="flex-1 flex items-center justify-center px-4 py-8 sm:px-6 lg:px-8 w-full min-w-0 overflow-x-hidden">
        <div className="w-full max-w-full sm:max-w-md min-w-0 mx-auto">
          {children}
        </div>
      </main>

      {/* Legal Footer */}
      <AuthFooter className="py-6" />
    </div>
  );
}
