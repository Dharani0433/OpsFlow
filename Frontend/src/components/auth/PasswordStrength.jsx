import React from 'react';
import { calculatePasswordStrength, PASSWORD_MIN_LENGTH } from '../../utils/authValidation';

/**
 * Reusable Password Strength Indicator
 *
 * Implements the approved password policy (Milestone B2):
 * - Minimum 8 characters for new passwords (development-stage policy)
 * - Supports at least 64+ characters (up to 128 supported)
 * - Allows spaces and passphrases
 * - No arbitrary combinations of uppercase, lowercase, numbers, or symbols
 * - Visual 4-segment meter + guidance checklist
 */
export default function PasswordStrength({ password = '', className = '' }) {
  if (!password) {
    return null;
  }

  const strength = calculatePasswordStrength(password);

  return (
    <div className={`w-full flex flex-col gap-2 pt-1 ${className}`}>
      {/* 4-Segment Progress Bar */}
      <div className="flex items-center justify-between text-label-xs font-label-xs">
        <span className="text-outline uppercase tracking-wider font-semibold">
          Password Strength
        </span>
        <span
          className={`font-medium ${
            strength.score >= 3
              ? 'text-[#10b981]'
              : strength.score === 2
              ? 'text-amber-500'
              : 'text-error'
          }`}
        >
          {strength.label}
        </span>
      </div>

      <div className="grid grid-cols-4 gap-1.5 h-1.5 w-full">
        <div
          className={`h-full rounded-full transition-colors ${
            strength.score >= 1 ? strength.color : 'bg-surface-container-highest'
          }`}
        />
        <div
          className={`h-full rounded-full transition-colors ${
            strength.score >= 2 ? strength.color : 'bg-surface-container-highest'
          }`}
        />
        <div
          className={`h-full rounded-full transition-colors ${
            strength.score >= 3 ? strength.color : 'bg-surface-container-highest'
          }`}
        />
        <div
          className={`h-full rounded-full transition-colors ${
            strength.score >= 4 ? strength.color : 'bg-surface-container-highest'
          }`}
        />
      </div>

      {/* Guidance Checklist */}
      <div className="bg-surface-container-low p-2.5 rounded-lg flex flex-col gap-1.5 text-[11px] text-on-surface-variant mt-1">
        {strength.checks.map((check) => (
          <div key={check.id} className="flex items-center gap-1.5">
            <span
              className={`material-symbols-outlined text-[16px] shrink-0 ${
                check.met ? 'text-[#10b981]' : 'text-outline'
              }`}
            >
              {check.met ? 'check_circle' : 'radio_button_unchecked'}
            </span>
            <span className={check.met ? 'text-on-surface font-medium' : 'text-outline'}>
              {check.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}
