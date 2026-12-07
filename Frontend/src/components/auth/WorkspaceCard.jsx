import React from 'react';
import Icon from '../common/Icon';

/**
 * Reusable Workspace Selection Card
 *
 * Displays an organization membership tile with:
 * - Initials avatar badge
 * - Organization name and slug/context
 * - Assigned membership role badge (DEVELOPER, TEAM LEAD, PROJECT MANAGER, etc.)
 * - Selection arrow indicator
 * - Accessible keyboard interaction (Enter / Space to select)
 */
export default function WorkspaceCard({
  name,
  role = 'Member',
  slug,
  avatarColor = 'bg-primary text-on-primary',
  onClick,
  selected = false,
  disabled = false,
  className = '',
}) {
  const initials = name
    ? name
        .split(' ')
        .map((part) => part[0])
        .slice(0, 2)
        .join('')
        .toUpperCase()
    : 'OF';

  const roleStyles = {
    DEVELOPER: 'bg-primary-fixed text-on-primary-fixed',
    'TEAM LEAD': 'bg-secondary-container text-on-secondary-container',
    'PROJECT MANAGER': 'bg-tertiary-fixed text-on-tertiary-fixed',
    OWNER: 'bg-error-container text-on-error-container',
    'CEO / OWNER': 'bg-error-container text-on-error-container',
  };

  const roleBadgeStyle = roleStyles[role.toUpperCase()] || 'bg-surface-container text-on-surface-variant';

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`w-full p-4 rounded-xl border transition-all flex items-center justify-between gap-3 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
        disabled
          ? 'opacity-50 cursor-not-allowed bg-surface-container-low border-outline-variant/30'
          : selected
          ? 'border-primary ring-1 ring-primary bg-surface-container-lowest shadow-md cursor-pointer'
          : 'bg-surface-container-lowest border-outline-variant/60 hover:border-primary hover:shadow-sm cursor-pointer'
      } ${className}`}
    >
      <div className="flex items-center gap-3.5 min-w-0">
        {/* Avatar */}
        <div
          className={`w-10 h-10 rounded-xl ${avatarColor} flex items-center justify-center font-headline-sm text-headline-sm font-bold shrink-0 shadow-sm`}
        >
          {initials}
        </div>

        {/* Organization Information */}
        <div className="flex flex-col min-w-0">
          <span className="font-headline-sm text-[15px] font-semibold text-on-surface truncate">
            {name}
          </span>
          {slug && (
            <span className="font-body-sm text-[12px] text-outline truncate">
              {slug}
            </span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0">
        <span
          className={`px-2.5 py-0.5 rounded-full font-label-xs text-[11px] font-semibold uppercase tracking-wider ${roleBadgeStyle}`}
        >
          {role}
        </span>
        <Icon name="arrow_forward" size={20} className="text-outline" />
      </div>
    </button>
  );
}
