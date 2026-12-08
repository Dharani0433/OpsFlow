import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { authApi } from '../services/apiClient';
import {
  WORKSPACE_ROLES,
  APP_NAV_ITEMS,
  getVisibleNavigation,
} from '../utils/workspaceNavigation';

export { WORKSPACE_ROLES, APP_NAV_ITEMS, getVisibleNavigation };

const SELECTED_ORG_STORAGE_PREFIX = 'opsflow_selected_org_id';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function getSelectedOrgStorageKey(userId) {
  return typeof userId === 'string' && userId.length > 0
    ? `${SELECTED_ORG_STORAGE_PREFIX}:${userId}`
    : null;
}

function readStoredOrganizationId(userId) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return null;
    const scopedKey = getSelectedOrgStorageKey(userId);
    if (!scopedKey) return null;
    const raw = window.sessionStorage.getItem(scopedKey);
    return typeof raw === 'string' && UUID_REGEX.test(raw) ? raw : null;
  } catch (_err) {
    return null;
  }
}

function writeStoredOrganizationId(userId, orgId) {
  try {
    if (typeof window === 'undefined' || !window.sessionStorage) return;
    window.sessionStorage.removeItem(SELECTED_ORG_STORAGE_PREFIX);
    const scopedKey = getSelectedOrgStorageKey(userId);
    if (!scopedKey) return;
    if (typeof orgId === 'string' && UUID_REGEX.test(orgId)) {
      window.sessionStorage.setItem(scopedKey, orgId);
    } else {
      window.sessionStorage.removeItem(scopedKey);
    }
  } catch (_err) {
    // Ignore storage unavailability
  }
}

async function defaultResolveCurrentWorkspace(userId) {
  const storedOrgId = readStoredOrganizationId(userId);
  if (!storedOrgId) {
    return null;
  }
  const res = await authApi.workspaces.getCurrent(storedOrgId);
  return res?.data || null;
}

const WorkspaceContext = createContext(null);

/**
 * Shared Workspace Context coordinating with backend workspace authorization.
 * Fails closed (`isAuthorized: false`) until a real authorized workspace + membership is set
 * via `setWorkspaceAuth` or revalidated via `resolveCurrentWorkspaceFn`.
 *
 * Stores ONLY the non-secret `organizationId` UUID in `sessionStorage` for refresh recovery,
 * always revalidating active PostgreSQL membership with the backend on refresh.
 */
export function WorkspaceProvider({
  children,
  resolveCurrentWorkspaceFn = defaultResolveCurrentWorkspace,
}) {
  const { user, isAuthenticated, isLoading: authLoading, clearAuth } = useAuth();
  const [organization, setOrganization] = useState(null);
  const [membership, setMembership] = useState(null);
  const [isLoading, setIsLoading] = useState(Boolean(resolveCurrentWorkspaceFn));
  const [error, setError] = useState(null);
  const previousUserIdRef = useRef(user?.id || null);

  const clearWorkspace = useCallback(() => {
    setOrganization(null);
    setMembership(null);
    setError(null);
    setIsLoading(false);
    writeStoredOrganizationId(previousUserIdRef.current, null);
    writeStoredOrganizationId(user?.id, null);
  }, [user?.id]);

  const setWorkspaceAuth = useCallback(
    (nextWorkspace) => {
      if (
        !nextWorkspace?.organization?.id ||
        !nextWorkspace?.membership?.id ||
        !nextWorkspace?.membership?.role ||
        nextWorkspace?.membership?.status !== 'ACTIVE'
      ) {
        clearWorkspace();
        return;
      }
      setOrganization(nextWorkspace.organization);
      setMembership(nextWorkspace.membership);
      setError(null);
      setIsLoading(false);
      writeStoredOrganizationId(nextWorkspace.membership.userId || user?.id, nextWorkspace.organization.id);
    },
    [clearWorkspace, user?.id]
  );

  const refreshWorkspace = useCallback(async () => {
    if (!resolveCurrentWorkspaceFn || !isAuthenticated) {
      setIsLoading(false);
      return null;
    }
    setIsLoading(true);
    setError(null);
    try {
      const resolved = await resolveCurrentWorkspaceFn(user?.id);
      if (
        resolved?.organization?.id &&
        resolved?.membership?.id &&
        resolved?.membership?.status === 'ACTIVE' &&
        (!user?.id || resolved.membership.userId === user.id)
      ) {
        setOrganization(resolved.organization);
        setMembership(resolved.membership);
        writeStoredOrganizationId(user?.id || resolved.membership.userId, resolved.organization.id);
        return resolved;
      }
      clearWorkspace();
      return null;
    } catch (err) {
      clearWorkspace();
      if (err?.status === 401) {
        clearAuth();
        return null;
      }
      setError(err?.message || 'Unable to verify workspace authorization.');
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [resolveCurrentWorkspaceFn, isAuthenticated, user?.id, clearWorkspace, clearAuth]);

  // Clear workspace state whenever the authenticated user logs out or switches accounts
  useEffect(() => {
    const currentUserId = user?.id || null;
    if (previousUserIdRef.current && previousUserIdRef.current !== currentUserId) {
      clearWorkspace();
    }
    previousUserIdRef.current = currentUserId;
  }, [user?.id, clearWorkspace]);

  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      clearWorkspace();
      return;
    }
    if (resolveCurrentWorkspaceFn) {
      refreshWorkspace();
    } else {
      setIsLoading(false);
    }
  }, [authLoading, isAuthenticated, resolveCurrentWorkspaceFn, refreshWorkspace, clearWorkspace]);

  const value = useMemo(
    () => ({
      organization,
      membership,
      organizationId: organization?.id || null,
      role: membership?.role || null,
      isAuthorized: Boolean(
        isAuthenticated &&
          organization?.id &&
          membership?.id &&
          membership?.role &&
          membership?.status === 'ACTIVE'
      ),
      isLoading: authLoading || isLoading,
      error,
      setWorkspaceAuth,
      refreshWorkspace,
      clearWorkspace,
      visibleNavItems: getVisibleNavigation(membership?.role),
    }),
    [
      organization,
      membership,
      isAuthenticated,
      authLoading,
      isLoading,
      error,
      setWorkspaceAuth,
      refreshWorkspace,
      clearWorkspace,
    ]
  );

  return <WorkspaceContext.Provider value={value}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspace() {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used within a WorkspaceProvider');
  }
  return ctx;
}
