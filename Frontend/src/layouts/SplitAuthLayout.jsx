import React from 'react';
import { Link } from 'react-router-dom';
import Logo from '../components/common/Logo';
import Icon from '../components/common/Icon';
import AuthFooter from '../components/auth/AuthFooter';
import ProductPreview from '../components/auth/ProductPreview';

/**
 * Split Screen Authentication Layout
 *
 * Requirements (Milestone 6.1):
 * - Panel proportions: Left form ~44-46%, Right preview ~54-56% matching original references.
 * - Left column: Crisp pure white background, natural vertical flow, standard 420px form container.
 * - Right column: Never clipped by fixed viewport constraints (no `h-screen overflow-hidden` collapse).
 * - Allows natural vertical scrolling when screen height is short (e.g. 720px / 768px).
 * - Preserves responsive mobile layout (single column, preview hidden on viewports < lg: 1024px).
 */
export default function SplitAuthLayout({
  children,
  previewMode = 'login',
}) {
  return (
    <div className="min-h-screen w-full flex flex-col lg:flex-row bg-white">
      {/* Left Column: Form & Interaction (44% to 46% width on desktop) */}
      <div className="w-full lg:w-[45%] xl:w-[44%] flex flex-col justify-between p-6 sm:p-10 lg:p-12 xl:p-16 min-h-screen bg-white shrink-0">
        <div className="w-full max-w-[420px] mx-auto flex flex-col gap-6">
          {/* Top Row: Back to Home Link */}
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-on-surface-variant hover:text-primary text-body-sm font-medium transition-colors w-fit focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded p-0.5"
          >
            <Icon name="arrow_back" size={18} />
            <span>Back to home</span>
          </Link>

          {/* Logo */}
          <div className="mt-1">
            <Logo size="lg" to="/" />
          </div>

          {/* Form Content Slot */}
          <main className="w-full mt-1">{children}</main>
        </div>

        {/* Footer */}
        <div className="w-full max-w-[420px] mx-auto mt-8 pt-6 border-t border-surface-container">
          <AuthFooter />
        </div>
      </div>

      {/* Right Column: Promotional Preview (54% to 56% width on desktop) */}
      <div className="hidden lg:flex lg:w-[55%] xl:w-[56%] min-h-screen bg-[#0d1222] overflow-y-auto">
        <ProductPreview mode={previewMode} />
      </div>
    </div>
  );
}
