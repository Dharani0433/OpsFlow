import React from 'react';
import { Link } from 'react-router-dom';

export default function PrivacyPolicy() {
  return (
    <div className="w-full max-w-4xl mx-auto px-margin py-space-xl">
      <div className="flex flex-col gap-3 pb-8 border-b border-outline-variant/40">
        <span className="inline-flex items-center self-start px-3 py-1 rounded-full text-xs font-semibold bg-primary-fixed/40 text-primary">
          OpsFlow Legal &amp; Privacy
        </span>
        <h1 className="font-headline-xl text-3xl sm:text-4xl font-bold text-on-surface tracking-tight">
          Privacy Policy
        </h1>
        <p className="font-body-md text-on-surface-variant text-sm sm:text-base">
          Effective Date: December 19, 2026 &middot; Contact:{' '}
          <a href="mailto:opsflow0433@gmail.com" className="text-primary font-medium hover:underline">
            opsflow0433@gmail.com
          </a>
        </p>
      </div>

      <div className="mt-8 flex flex-col gap-8 text-sm sm:text-base text-on-surface leading-relaxed">
        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">1. Overview</h2>
          <p className="text-on-surface-variant">
            OpsFlow is a multi-tenant project, task, issue, incident, and operational analytics workspace platform
            available at{' '}
            <a href="https://opsflow-virid-phi.vercel.app" className="text-primary hover:underline">
              https://opsflow-virid-phi.vercel.app
            </a>
            . This Privacy Policy explains what information OpsFlow collects when you create an account, accept a
            workspace invitation, or sign in with Google, how that information is protected, and how to contact us.
          </p>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">2. Information We Collect</h2>
          <ul className="list-disc pl-5 flex flex-col gap-2 text-on-surface-variant">
            <li>
              <strong className="text-on-surface">Account Information:</strong> Your full name, work email address,
              email verification timestamp, and optional Argon2id-hashed password.
            </li>
            <li>
              <strong className="text-on-surface">Workspace &amp; Role Data:</strong> Organization names, slugs,
              workspace memberships, assigned roles (<code>OWNER</code>, <code>PROJECT_MANAGER</code>,{' '}
              <code>TEAM_LEAD</code>, <code>DEVELOPER</code>), membership statuses, and team invitations.
            </li>
            <li>
              <strong className="text-on-surface">Workspace Activity &amp; Operational Records:</strong> Projects,
              project memberships, tasks, task comments, issues, incidents, in-app notifications, and workspace audit
              activity logs created inside your authorized organization.
            </li>
            <li>
              <strong className="text-on-surface">Security, Session &amp; Rate-Limit Metadata:</strong> Server-issued
              HttpOnly session cookie hashes (<code>opsflow_sid</code>), CSRF protection tokens, short-lived OAuth
              PKCE/state challenge hashes, and HMAC-SHA256 hashed IP rate-limit counters (raw client IP addresses are
              not stored in distributed rate-limit records).
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">3. Google OAuth / Sign-In Data Usage</h2>
          <p className="text-on-surface-variant">
            When you choose <strong>Continue with Google</strong>, OpsFlow requests only basic OpenID Connect identity
            scopes: <code>openid</code>, <code>email</code>, and <code>profile</code>.
          </p>
          <ul className="list-disc pl-5 flex flex-col gap-2 text-on-surface-variant">
            <li>
              OpsFlow verifies Google&apos;s cryptographic ID token server-side and stores your unique Google account
              identifier (<code>sub</code>), verified email address, email authority status, and display name solely to
              authenticate your OpsFlow account, support password-verified linking to existing accounts, complete
              workspace registration, or accept matching invitations.
            </li>
            <li>
              OpsFlow immediately discards OAuth access tokens and refresh tokens after verifying your identity. We do{' '}
              <strong>not</strong> request, access, read, or store Gmail messages, Google Drive files, Contacts, or
              Calendar data.
            </li>
            <li>
              OpsFlow does not sell your Google account information or share it with advertising networks or third-party
              data brokers.
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">4. Security &amp; Tenant Isolation</h2>
          <p className="text-on-surface-variant">
            Authentication tokens (verification, password recovery, invitations, OAuth challenges, and sessions) are
            stored as one-way SHA-256 digests rather than raw plaintext values. Passwords are hashed using Argon2id.
            Traffic uses HTTPS, HttpOnly/SameSite cookies, double-submit CSRF tokens, and PostgreSQL tenant constraints
            enforcing strict workspace separation.
          </p>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">5. Data Retention &amp; Your Controls</h2>
          <ul className="list-disc pl-5 flex flex-col gap-2 text-on-surface-variant">
            <li>
              <strong className="text-on-surface">Sessions &amp; Short-Lived Challenges:</strong> OAuth challenges expire
              after 10 minutes; password reset tokens expire after 15 minutes; verification tokens expire after 24
              hours; and active sessions are revoked when you sign out or complete a password reset.
            </li>
            <li>
              <strong className="text-on-surface">Disconnecting Google Sign-In:</strong> If you configure a local
              OpsFlow password on{' '}
              <Link to="/account" className="text-primary hover:underline font-medium">
                /account
              </Link>
              , you can disconnect your linked Google identity at any time after confirming recent authentication.
            </li>
            <li>
              <strong className="text-on-surface">Account &amp; Workspace Retention:</strong> Account and workspace
              records are retained while your account or organization remains active. OpsFlow does not currently
              provide self-service permanent account deletion inside the application interface; to request correction or
              removal of an account or workspace record, email{' '}
              <a href="mailto:opsflow0433@gmail.com" className="text-primary hover:underline font-medium">
                opsflow0433@gmail.com
              </a>
              .
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2.5 pt-2 border-t border-outline-variant/40">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">6. Contact &amp; Related Policies</h2>
          <p className="text-on-surface-variant">
            Questions or privacy requests may be sent to{' '}
            <a href="mailto:opsflow0433@gmail.com" className="text-primary hover:underline font-medium">
              opsflow0433@gmail.com
            </a>
            . See also our{' '}
            <Link to="/terms" className="text-primary hover:underline font-medium">
              Terms of Service
            </Link>{' '}
            or return to{' '}
            <Link to="/login" className="text-primary hover:underline font-medium">
              Sign In
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
