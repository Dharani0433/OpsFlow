import React, { useState } from 'react';
import Icon from '../common/Icon';

/**
 * Reusable Password Input Component
 *
 * Supports:
 * - Leading lock icon
 * - Trailing interactive show/hide visibility toggle with accessible aria labels
 * - Optional "Forgot password?" link on the label row
 * - Error message display
 * - Controlled input handling
 * - Does NOT silently trim or mutate passwords
 */
export default function PasswordInput({
  label = 'Password',
  id,
  name = 'password',
  value,
  onChange,
  placeholder = '••••••••',
  error,
  required = false,
  disabled = false,
  autoComplete = 'current-password',
  forgotPasswordLink,
  leadingIcon = 'lock',
  helperText,
  className = '',
}) {
  const [showPassword, setShowPassword] = useState(false);
  const inputId = id || name;

  return (
    <div className={`w-full flex flex-col gap-1 ${className}`}>
      <div className="flex items-center justify-between">
        <label
          htmlFor={inputId}
          className="block font-label-sm text-label-sm text-on-surface font-medium"
        >
          {label}
          {required && <span className="text-error ml-1">*</span>}
        </label>
        {forgotPasswordLink && <div>{forgotPasswordLink}</div>}
      </div>

      <div className="relative flex items-center">
        {leadingIcon && (
          <span
            aria-hidden="true"
            className="text-outline absolute left-3.5 pointer-events-none select-none flex items-center justify-center w-5 h-5"
          >
            <Icon name={leadingIcon} size={20} />
          </span>
        )}

        <input
          id={inputId}
          name={name}
          type={showPassword ? 'text' : 'password'}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined}
          className={`w-full py-2.5 rounded-lg text-body-md text-on-surface bg-surface-container-low border transition-all ${
            leadingIcon ? 'pl-11 pr-11' : 'pl-3.5 pr-11'
          } ${
            error
              ? 'border-error focus:border-error focus:ring-1 focus:ring-error'
              : 'border-outline-variant/60 focus:border-primary focus:ring-1 focus:ring-primary'
          } ${disabled ? 'opacity-60 cursor-not-allowed bg-surface-container' : ''}`}
        />

        <button
          type="button"
          aria-label={showPassword ? 'Hide password' : 'Show password'}
          onClick={() => setShowPassword(!showPassword)}
          className="absolute right-3 p-1 rounded text-outline hover:text-on-surface focus:outline-none focus-visible:ring-2 focus-visible:ring-primary transition-colors flex items-center justify-center"
        >
          <Icon name={showPassword ? 'visibility_off' : 'visibility'} size={20} />
        </button>
      </div>

      {error ? (
        <p id={`${inputId}-error`} role="alert" className="font-body-sm text-error text-[12px] mt-0.5">
          {error}
        </p>
      ) : helperText ? (
        <p id={`${inputId}-helper`} className="font-body-sm text-outline text-[12px] mt-0.5">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
