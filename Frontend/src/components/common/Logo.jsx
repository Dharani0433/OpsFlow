import React from 'react';
import { Link } from 'react-router-dom';

/**
 * Reusable OpsFlow Logo Component
 *
 * Requirements:
 * - Uses the canonical /logo.png asset from the public directory.
 * - Preserves image aspect ratio with object-contain.
 * - Responsive sizing presets (sm, md, lg, xl) and custom className support.
 * - Does not display duplicate text beside the logo (since the asset already includes the wordmark).
 * - Provides semantic alt text.
 * - Supports client-side navigation via React Router when `to` is provided.
 * - Supports `onDark` prop to ensure optimal contrast on dark surfaces (e.g. Footer).
 */
export default function Logo({
  size = 'md',
  className = '',
  to = '/',
  alt = 'OpsFlow',
  onDark = false,
}) {
  const sizeClasses = {
    sm: 'h-6 sm:h-7',
    md: 'h-7 sm:h-8',
    navbar: 'h-8 sm:h-[35px]',
    lg: 'h-8 sm:h-9',
    xl: 'h-10 sm:h-11',
  };

  const selectedSize = sizeClasses[size] || sizeClasses.md;

  const imageElement = (
    <img
      src="/logo.png"
      alt={alt}
      className={`${selectedSize} w-auto object-contain shrink-0 ${className}`.trim()}
    />
  );

  const content = onDark ? (
    <span className="inline-flex items-center bg-surface-container-lowest px-2.5 py-1 rounded-lg shadow-sm">
      {imageElement}
    </span>
  ) : (
    imageElement
  );

  if (to) {
    return (
      <Link
        to={to}
        aria-label={alt}
        className="inline-flex items-center focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded transition-opacity hover:opacity-90"
      >
        {content}
      </Link>
    );
  }

  return content;
}
