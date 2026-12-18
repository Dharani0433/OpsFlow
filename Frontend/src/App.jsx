import React, { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { WorkspaceProvider, useWorkspace } from './context/WorkspaceContext';

/* Public Layout & Pages */
import PublicLayout from './layouts/PublicLayout';
import LandingPage from './pages/public/LandingPage';
import PrivacyPolicy from './pages/public/PrivacyPolicy';
import TermsOfService from './pages/public/TermsOfService';
import NotFound from './pages/public/NotFound';

/* Authentication Pages (Milestones 3, 4 & 5) */
import Login from './pages/auth/Login';
import Register from './pages/auth/Register';
import VerifyEmail from './pages/auth/VerifyEmail';
import ForgotPassword from './pages/auth/ForgotPassword';
import ResetPassword from './pages/auth/ResetPassword';
import AcceptInvitation from './pages/auth/AcceptInvitation';
import SelectWorkspace from './pages/auth/SelectWorkspace';
import AccountSession from './pages/auth/AccountSession';

/* Core Business Pages */
import DashboardPage from './pages/business/DashboardPage';
import ProjectsPage from './pages/business/ProjectsPage';
import ProjectDetailPage from './pages/business/ProjectDetailPage';
import TasksPage from './pages/business/TasksPage';
import TaskDetailPage from './pages/business/TaskDetailPage';
import AnalyticsPage from './pages/business/AnalyticsPage';
import TeamManagementPage from './pages/business/TeamManagementPage';
import IssuesPage from './pages/business/IssuesPage';
import IncidentsPage from './pages/business/IncidentsPage';
import NotificationsPage from './pages/business/NotificationsPage';

/**
 * Protects authenticated routes cleanly while waiting for initial /api/auth/me check.
 */
function RequireAuth({ children }) {
  const { isAuthenticated, isLoading } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface text-on-surface-variant text-sm">
        Checking session...
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirectTarget = `${location.pathname}${location.search || ''}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirectTarget)}`} replace />;
  }

  return children;
}

/**
 * Prevents rendering business dashboards/pages until BOTH authentication AND workspace authorization succeed.
 */
function RequireWorkspace({ children, allowedRoles = null }) {
  const { isAuthenticated, isLoading: authLoading } = useAuth();
  const { isAuthorized, isLoading: wsLoading, role } = useWorkspace();
  const location = useLocation();

  if (authLoading || wsLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-surface text-on-surface-variant text-sm">
        Verifying workspace authorization...
      </div>
    );
  }

  if (!isAuthenticated) {
    const redirectTarget = `${location.pathname}${location.search || ''}`;
    return <Navigate to={`/login?redirect=${encodeURIComponent(redirectTarget)}`} replace />;
  }

  if (!isAuthorized) {
    const redirectTarget = `${location.pathname}${location.search || ''}`;
    return (
      <Navigate
        to={`/select-workspace?redirect=${encodeURIComponent(redirectTarget)}`}
        replace
      />
    );
  }

  if (Array.isArray(allowedRoles) && !allowedRoles.includes(role)) {
    return <Navigate to="/dashboard" replace />;
  }

  return children;
}

/**
 * Route Metadata & Scroll Restoration Manager
 *
 * Requirements:
 * - Automatically scrolls to top on route change.
 * - Sets route-specific document titles.
 * - Ensures consistent browser history and title display across all auth pages.
 */
function RouteMetadataManager() {
  const location = useLocation();

  useEffect(() => {
    // 1. Scroll restoration: natural scroll to top on navigation
    window.scrollTo(0, 0);

    // 2. Route-specific document titles
    const titles = {
      '/': 'OpsFlow — Modern Project & Incident Management',
      '/privacy': 'Privacy Policy — OpsFlow',
      '/terms': 'Terms of Service — OpsFlow',
      '/login': 'Sign In — OpsFlow',
      '/register': 'Register Organization — OpsFlow',
      '/verify-email': 'Verify Work Email — OpsFlow',
      '/forgot-password': 'Forgot Password — OpsFlow',
      '/reset-password': 'Reset Password — OpsFlow',
      '/accept-invitation': 'Accept Invitation — OpsFlow',
      '/select-workspace': 'Choose Workspace — OpsFlow',
      '/account': 'Account Session — OpsFlow',
      '/dashboard': 'Dashboard — OpsFlow',
      '/projects': 'Projects — OpsFlow',
      '/tasks': 'Tasks — OpsFlow',
      '/analytics': 'Analytics — OpsFlow',
      '/team': 'Team — OpsFlow',
      '/issues': 'Issues — OpsFlow',
      '/incidents': 'Incidents — OpsFlow',
      '/notifications': 'Notifications — OpsFlow',
    };

    const resolvedTitle =
      titles[location.pathname] ||
      (location.pathname.startsWith('/projects/')
        ? 'Project Details — OpsFlow'
        : location.pathname.startsWith('/tasks/')
          ? 'Task Details — OpsFlow'
          : 'Page Not Found — OpsFlow');

    document.title = resolvedTitle;
  }, [location.pathname]);

  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <WorkspaceProvider>
        <RouteMetadataManager />
        <Routes>
          {/* Public Marketing & Legal Routes */}
          <Route element={<PublicLayout />}>
            <Route path="/" element={<LandingPage />} />
            <Route path="/privacy" element={<PrivacyPolicy />} />
            <Route path="/terms" element={<TermsOfService />} />
          </Route>

          {/* Authentication Routes (Using Dedicated Auth Layouts) */}
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/verify-email" element={<VerifyEmail />} />
          <Route path="/forgot-password" element={<ForgotPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="/accept-invitation" element={<AcceptInvitation />} />
          <Route path="/select-workspace" element={<SelectWorkspace />} />
          <Route
            path="/account"
            element={
              <RequireAuth>
                <AccountSession />
              </RequireAuth>
            }
          />

          {/* Authorized Workspace Business Routes */}
          <Route
            path="/dashboard"
            element={
              <RequireWorkspace>
                <DashboardPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/projects"
            element={
              <RequireWorkspace>
                <ProjectsPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/projects/:projectId"
            element={
              <RequireWorkspace>
                <ProjectDetailPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/tasks"
            element={
              <RequireWorkspace>
                <TasksPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/tasks/:taskId"
            element={
              <RequireWorkspace>
                <TaskDetailPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/analytics"
            element={
              <RequireWorkspace allowedRoles={['OWNER', 'PROJECT_MANAGER', 'TEAM_LEAD']}>
                <AnalyticsPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/team"
            element={
              <RequireWorkspace allowedRoles={['OWNER', 'PROJECT_MANAGER']}>
                <TeamManagementPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/issues"
            element={
              <RequireWorkspace>
                <IssuesPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/incidents"
            element={
              <RequireWorkspace>
                <IncidentsPage />
              </RequireWorkspace>
            }
          />
          <Route
            path="/notifications"
            element={
              <RequireWorkspace>
                <NotificationsPage />
              </RequireWorkspace>
            }
          />

          {/* Catch-all 404 Route */}
          <Route path="*" element={<NotFound />} />
        </Routes>
      </WorkspaceProvider>
    </AuthProvider>
  );
}
