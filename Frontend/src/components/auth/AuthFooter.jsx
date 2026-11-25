import React from 'react';

/**
 * Reusable Authentication Footer
 *
 * Requirements:
 * - Standard legal links: Privacy Policy, Terms of Service, Help & Support.
 * - Consistent copyright text.
 * - Responsive flex alignment (stacked/wrapped on mobile, row on desktop).
 * - Uses accessible buttons or internal triggers (no dead external links).
 */
export default function AuthFooter({ className = '' }) {
  return (
    <footer className={`w-full py-4 text-center text-outline text-xs sm:text-body-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mb-1 px-2">
        <button
          type="button"
          className="hover:text-on-surface transition-colors focus:outline-none focus-visible:underline"
        >
          Privacy Policy
        </button>
        <span aria-hidden="true" className="text-outline-variant/60">•</span>
        <button
          type="button"
          className="hover:text-on-surface transition-colors focus:outline-none focus-visible:underline"
        >
          Terms of Service
        </button>
        <span aria-hidden="true" className="text-outline-variant/60">•</span>
        <button
          type="button"
          className="hover:text-on-surface transition-colors focus:outline-none focus-visible:underline"
        >
          Help &amp; Support
        </button>
      </div>
      <p className="text-[11px] sm:text-xs">© 2026 OpsFlow. All rights reserved.</p>
    </footer>
  );
}
