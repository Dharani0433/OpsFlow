import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { useAuth } from './AuthContext';
import {
  WORKSPACE_ROLES,
  APP_NAV_ITEMS,
  getVisibleNavigation,
} from '../utils/workspaceNavigation';

export { WORKSPACE_ROLES, APP_NAV_ITEMS, getVisibleNavigation };

const WorkspaceContext = createContext(null);

/**
 * Shared Workspace Context coordinating with Developer B's workspace selection / authorization.
 * Fails closed (`isAuthorized: false`) until a real authorized workspace + membership is set
 * or resolved via an injected `resolveCurrentWorkspaceFn`.
 */
export function WorkspaceProvider({ children, resolveCurrentWorkspaceFn = null }) {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const [organization, setOrganization] = useState(null);
  const [membership, setMembership] = useState(null);
  const [isLoading, setIsLoading] = useState(Boolean(resolveCurrentWorkspaceFn));
  const [error, setError] = useState(null);

  const clearWorkspace = useCallback(() => {
    setOrganization(null);
    setMembership(null);
    setError(null);
    setIsLoading(false);
  }, []);

  const setWorkspaceAuth = useCallback((nextWorkspace) => {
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
  }, [clearWorkspace]);

  const refreshWorkspace = useCallback(async () => {
    if (!resolveCurrentWorkspaceFn || !isAuthenticated) {
      setIsLoading(false);
      return null;
    }
    setIsLoading(true);
    setError(null);
    try {
      const resolved = await resolveCurrentWorkspaceFn();
      if (
        resolved?.organization?.id &&
        resolved?.membership?.id &&
        resolved?.membership?.status === 'ACTIVE'
      ) {
        setOrganization(resolved.organization);
        setMembership(resolved.membership);
        return resolved;
      }
      clearWorkspace();
      return null;
    } catch (err) {
      clearWorkspace();
      setError(err?.message || 'Unable to verify workspace authorization.');
      return null;
    } finally {
      setIsLoading(false);
    }
  }, [resolveCurrentWorkspaceFn, isAuthenticated, clearWorkspace]);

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
      isAuthorized: Boolean(isAuthenticated && organization?.id && membership?.id && membership?.role),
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
