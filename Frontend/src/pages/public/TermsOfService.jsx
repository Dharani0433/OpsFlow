import React from 'react';
import { Link } from 'react-router-dom';

export default function TermsOfService() {
  return (
    <div className="w-full max-w-4xl mx-auto px-margin py-space-xl">
      <div className="flex flex-col gap-3 pb-8 border-b border-outline-variant/40">
        <span className="inline-flex items-center self-start px-3 py-1 rounded-full text-xs font-semibold bg-primary-fixed/40 text-primary">
          OpsFlow Legal &amp; Terms
        </span>
        <h1 className="font-headline-xl text-3xl sm:text-4xl font-bold text-on-surface tracking-tight">
          Terms of Service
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
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">1. Acceptance of Terms</h2>
          <p className="text-on-surface-variant">
            By registering an organization, accepting a workspace invitation, or signing into OpsFlow (
            <a href="https://opsflow-virid-phi.vercel.app" className="text-primary hover:underline">
              https://opsflow-virid-phi.vercel.app
            </a>
            ), you agree to these Terms of Service and our{' '}
            <Link to="/privacy" className="text-primary hover:underline font-medium">
              Privacy Policy
            </Link>
            .
          </p>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">2. Accounts &amp; Authentication Methods</h2>
          <ul className="list-disc pl-5 flex flex-col gap-2 text-on-surface-variant">
            <li>
              You are responsible for keeping your password, verification links, password recovery links, and workspace
              invitation links confidential.
            </li>
            <li>
              First-time linking of Google Sign-In to an existing OpsFlow account requires confirming ownership via your
              current OpsFlow password. You must retain at least one active authentication method (an OpsFlow password
              or a linked Google identity) to prevent account lockout.
            </li>
            <li>
              Public organization registration may be enabled or closed by the deployment operator via server
              configuration. When closed, access is limited to invited workspace members and existing accounts.
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">3. Workspaces, Roles &amp; Administration</h2>
          <p className="text-on-surface-variant">
            OpsFlow isolates data by organization workspace. Workspace <code>OWNER</code> and authorized{' '}
            <code>PROJECT_MANAGER</code> administrators control invitations, role assignments, and member suspension
            within their organization. Suspended members immediately lose access to that organization&apos;s protected
            routes and API resources.
          </p>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">4. Acceptable Use</h2>
          <ul className="list-disc pl-5 flex flex-col gap-2 text-on-surface-variant">
            <li>
              You agree not to attempt unauthorized cross-tenant access, CSRF or cookie spoofing, rate-limit evasion,
              automated scraping, or abusive transactional email triggering.
            </li>
            <li>
              You agree to submit only legitimate workspace operational data that you are authorized to share with your
              organization&apos;s members.
            </li>
          </ul>
        </section>

        <section className="flex flex-col gap-2.5">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">5. Service Availability &amp; Disclaimer</h2>
          <p className="text-on-surface-variant">
            OpsFlow is provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis for workspace management
            and portfolio demonstration without express or implied warranties. Email delivery relies on configured SMTP
            transport and may be subject to recipient mail filtering or free-tier operational limits.
          </p>
        </section>

        <section className="flex flex-col gap-2.5 pt-2 border-t border-outline-variant/40">
          <h2 className="text-lg sm:text-xl font-bold text-on-surface">6. Contact</h2>
          <p className="text-on-surface-variant">
            For questions regarding these Terms, contact{' '}
            <a href="mailto:opsflow0433@gmail.com" className="text-primary hover:underline font-medium">
              opsflow0433@gmail.com
            </a>
            . Return to{' '}
            <Link to="/" className="text-primary hover:underline font-medium">
              Home
            </Link>{' '}
            or{' '}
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
