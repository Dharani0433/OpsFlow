import React from 'react';

/**
 * Minimal Google Sign-In button matching OpsFlow's auth design tokens
 * and Google Identity branding requirements (standard 4-color G mark on neutral surface).
 */
export default function GoogleSignInButton({
  children = 'Continue with Google',
  disabled = false,
  loading = false,
  onClick,
  className = '',
}) {
  const isDisabled = disabled || loading;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={isDisabled}
      className={`w-full inline-flex items-center justify-center gap-3 py-2.5 px-6 rounded-lg border border-outline-variant bg-surface-container-lowest text-on-surface font-label-md text-label-md shadow-sm hover:bg-surface-container transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-primary ${
        isDisabled ? 'opacity-60 cursor-not-allowed shadow-none' : ''
      } ${className}`.trim()}
    >
      {loading ? (
        <>
          <svg
            className="animate-spin h-4 w-4 text-primary shrink-0"
            xmlns="http://www.w3.org/2000/svg"
            fill="none"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
            <path
              className="opacity-75"
              fill="currentColor"
              d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
            />
          </svg>
          <span>Redirecting to Google...</span>
        </>
      ) : (
        <>
          <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
            <path
              fill="#4285F4"
              d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17z"
            />
            <path
              fill="#34A853"
              d="M12 24c3.3 0 6.08-1.09 8.1-2.96l-3.88-3.05c-1.08.72-2.45 1.16-4.22 1.16-3.25 0-6-2.19-6.98-5.14H1.01v3.14C3.05 21.2 7.21 24 12 24z"
            />
            <path
              fill="#FBBC05"
              d="M5.02 14.01c-.25-.72-.39-1.49-.39-2.01s.14-1.29.39-2.01V6.85H1.01C.37 8.13 0 9.53 0 12s.37 3.87 1.01 5.15l4.01-3.14z"
            />
            <path
              fill="#EA4335"
              d="M12 4.85c1.8 0 3.41.62 4.68 1.84l3.51-3.51C18.08 1.19 15.3 0 12 0 7.21 0 3.05 2.8 1.01 6.85l4.01 3.14C6 7.04 8.75 4.85 12 4.85z"
            />
          </svg>
          <span>{children}</span>
        </>
      )}
    </button>
  );
}
