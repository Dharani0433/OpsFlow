import React from 'react';
import Icon from '../common/Icon';

/**
 * Reusable Accessible Authentication Input
 *
 * Supports:
 * - Accessible label and ID association
 * - Leading Material Symbols icon
 * - Inline validation error presentation
 * - Controlled input handling
 * - Disabled and readOnly states
 * - Autocomplete and keyboard navigation
 */
export default function AuthInput({
  label,
  id,
  name,
  type = 'text',
  value,
  onChange,
  placeholder,
  icon,
  error,
  required = false,
  disabled = false,
  readOnly = false,
  autoComplete,
  helperText,
  rightBadge,
  className = '',
}) {
  const inputId = id || name;

  return (
    <div className={`w-full flex flex-col gap-1 ${className}`}>
      {label && (
        <div className="flex items-center justify-between">
          <label
            htmlFor={inputId}
            className="block font-label-sm text-label-sm text-on-surface font-medium"
          >
            {label}
            {required && <span className="text-error ml-1">*</span>}
          </label>
          {rightBadge && <div>{rightBadge}</div>}
        </div>
      )}

      <div className="relative flex items-center">
        {icon && (
          <span
            aria-hidden="true"
            className="text-outline absolute left-3.5 pointer-events-none select-none flex items-center justify-center w-5 h-5"
          >
            <Icon name={icon} size={20} />
          </span>
        )}

        <input
          id={inputId}
          name={name}
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          required={required}
          disabled={disabled}
          readOnly={readOnly}
          autoComplete={autoComplete}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? `${inputId}-error` : helperText ? `${inputId}-helper` : undefined}
          className={`w-full py-2.5 rounded-lg text-body-md text-on-surface bg-surface-container-low border transition-all ${
            icon ? 'pl-11 pr-3.5' : 'px-3.5'
          } ${
            error
              ? 'border-error focus:border-error focus:ring-1 focus:ring-error'
              : 'border-outline-variant/60 focus:border-primary focus:ring-1 focus:ring-primary'
          } ${disabled ? 'opacity-60 cursor-not-allowed bg-surface-container' : ''} ${
            readOnly ? 'bg-surface-container-low cursor-default' : ''
          }`}
        />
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
