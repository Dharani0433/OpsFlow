import React from 'react';
import { Link } from 'react-router-dom';

/**
 * Reusable Authentication Footer
 *
 * Requirements:
 * - Standard legal links: Privacy Policy, Terms of Service, Help & Support.
 * - Consistent copyright text.
 * - Responsive flex alignment (stacked/wrapped on mobile, row on desktop).
 * - Uses accessible links to public legal pages and contact support.
 */
export default function AuthFooter({ className = '' }) {
  return (
    <footer className={`w-full py-4 text-center text-outline text-xs sm:text-body-sm ${className}`}>
      <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-1 mb-1 px-2">
        <Link
          to="/privacy"
          className="hover:text-on-surface transition-colors focus:outline-none focus-visible:underline"
        >
          Privacy Policy
        </Link>
        <span aria-hidden="true" className="text-outline-variant/60">•</span>
        <Link
          to="/terms"
          className="hover:text-on-surface transition-colors focus:outline-none focus-visible:underline"
        >
          Terms of Service
        </Link>
        <span aria-hidden="true" className="text-outline-variant/60">•</span>
        <a
          href="mailto:opsflow0433@gmail.com"
          className="hover:text-on-surface transition-colors focus:outline-none focus-visible:underline"
        >
          Help &amp; Support
        </a>
      </div>
      <p className="text-[11px] sm:text-xs">© 2026 OpsFlow. All rights reserved.</p>
    </footer>
  );
}
