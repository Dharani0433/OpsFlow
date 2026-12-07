export const WORKSPACE_ROLES = Object.freeze({
  OWNER: 'OWNER',
  PROJECT_MANAGER: 'PROJECT_MANAGER',
  TEAM_LEAD: 'TEAM_LEAD',
  DEVELOPER: 'DEVELOPER',
});

export const APP_NAV_ITEMS = Object.freeze([
  { key: 'dashboard', label: 'Dashboard', to: '/dashboard', icon: 'dashboard', roles: ['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER'] },
  { key: 'projects', label: 'Projects', to: '/projects', icon: 'folder', roles: ['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER'] },
  { key: 'tasks', label: 'Tasks', to: '/tasks', icon: 'checklist', roles: ['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER'] },
  { key: 'analytics', label: 'Analytics', to: '/analytics', icon: 'analytics', roles: ['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD'] },
  { key: 'team', label: 'Team', to: '/team', icon: 'group', roles: ['OWNER', 'PROJECT_MANAGER'], devBModule: true },
  { key: 'issues', label: 'Issues', to: '/issues', icon: 'bug_report', roles: ['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER'], devBModule: true },
  { key: 'incidents', label: 'Incidents', to: '/incidents', icon: 'warning', roles: ['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER'], devBModule: true },
  { key: 'notifications', label: 'Notifications', to: '/notifications', icon: 'notifications', roles: ['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD', 'DEVELOPER'], devBModule: true },
]);

/**
 * Computes navigation items visible to an authorized workspace role.
 * Never replaces backend authorization.
 *
 * @param {string | null | undefined} role
 */
export function getVisibleNavigation(role) {
  if (!role) return [];
  return APP_NAV_ITEMS.filter((item) => item.roles.includes(role));
}
