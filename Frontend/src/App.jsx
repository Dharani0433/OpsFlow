import React, { useEffect } from 'react';
import { Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';

/* Public Layout & Pages */
import PublicLayout from './layouts/PublicLayout';
import LandingPage from './pages/public/LandingPage';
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
      '/login': 'Sign In — OpsFlow',
      '/register': 'Register Organization — OpsFlow',
      '/verify-email': 'Verify Work Email — OpsFlow',
      '/forgot-password': 'Forgot Password — OpsFlow',
      '/reset-password': 'Reset Password — OpsFlow',
      '/accept-invitation': 'Accept Invitation — OpsFlow',
      '/select-workspace': 'Choose Workspace — OpsFlow',
      '/account': 'Account Session — OpsFlow',
    };

    document.title = titles[location.pathname] || 'Page Not Found — OpsFlow';
  }, [location.pathname]);

  return null;
}

export default function App() {
  return (
    <AuthProvider>
      <RouteMetadataManager />
      <Routes>
        {/* Public Marketing Route */}
        <Route element={<PublicLayout />}>
          <Route path="/" element={<LandingPage />} />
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

        {/* Catch-all 404 Route */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </AuthProvider>
  );
}
