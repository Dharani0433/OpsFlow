import React from 'react';
import Icon from '../common/Icon';

/**
 * Reusable Authentication Button
 *
 * Supports:
 * - Variants: primary (Indigo #4F46E5), secondary, outline
 * - Built-in loading spinner with disabled state to prevent duplicate submissions
 * - Optional trailing or leading icon
 * - Accessible focus rings and full-width mode
 */
export default function AuthButton({
  children,
  type = 'submit',
  variant = 'primary',
  loading = false,
  disabled = false,
  onClick,
  icon = 'arrow_forward',
  fullWidth = true,
  className = '',
}) {
  const isDisabled = disabled || loading;

  const baseStyles =
    'inline-flex items-center justify-center gap-2 py-2.5 px-6 rounded-lg font-label-md text-label-md transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2';

  const variantStyles = {
    primary:
      'bg-primary-container text-on-primary hover:bg-primary shadow-sm hover:shadow focus-visible:ring-primary',
    secondary:
      'bg-surface-container text-on-surface hover:bg-surface-container-highest focus-visible:ring-primary',
    outline:
      'border border-outline-variant bg-transparent text-on-surface hover:bg-surface-container focus-visible:ring-primary',
  };

  const selectedVariant = variantStyles[variant] || variantStyles.primary;

  return (
    <button
      type={type}
      disabled={isDisabled}
      onClick={onClick}
      className={`${baseStyles} ${selectedVariant} ${
        fullWidth ? 'w-full' : ''
      } ${isDisabled ? 'opacity-60 cursor-not-allowed shadow-none' : ''} ${className}`.trim()}
    >
      {loading ? (
        <>
          <svg
            className="animate-spin -ml-1 mr-2 h-4 w-4 text-current"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle
              className="opacity-25"
              cx="12"
              cy="12"
              r="10"
              stroke="currentColor"
              strokeWidth="4"
            ></circle>
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            ></path>
          </svg>
          <span>Processing...</span>
        </>
      ) : (
        <>
          <span>{children}</span>
          {icon && <Icon name={icon} size={18} />}
        </>
      )}
    </button>
  );
}
