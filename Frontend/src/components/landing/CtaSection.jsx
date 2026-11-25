import React from 'react';
import { Link } from 'react-router-dom';

export default function CtaSection() {
  return (
    <section className="w-full max-w-7xl mx-auto px-margin py-space-xl">
      <div className="w-full rounded-2xl bg-inverse-surface text-inverse-on-surface p-space-xl md:p-16 relative overflow-hidden shadow-xl text-center flex flex-col items-center">
        {/* Glow circles */}
        <div className="absolute -right-24 -bottom-24 w-96 h-96 bg-primary-container/20 rounded-full blur-3xl pointer-events-none"></div>
        <div className="absolute -left-24 -top-24 w-96 h-96 bg-tertiary-container/20 rounded-full blur-3xl pointer-events-none"></div>

        <span className="px-space-md py-0.5 rounded-full bg-primary/20 text-inverse-primary font-label-xs text-label-xs uppercase font-semibold mb-space-sm">
          Ready to elevate your operations?
        </span>

        <h2 className="font-headline-xl text-headline-xl md:text-display-lg text-inverse-on-surface max-w-2xl mb-space-md leading-tight">
          Your team's next great project starts with better organization.
        </h2>

        <p className="font-body-lg text-body-lg text-outline-variant max-w-xl mb-space-lg">
          Bring your people, projects and workflows together. Give your team a clearer way to plan, collaborate and deliver.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-space-sm mb-space-md">
          <Link
            to="/register"
            className="px-space-lg py-3 rounded-full bg-surface-container-lowest text-primary font-label-md text-label-md hover:bg-surface-container transition-colors shadow"
          >
            Get Started Free
          </Link>
          <Link
            to="/login"
            className="px-space-lg py-3 rounded-full bg-transparent text-inverse-on-surface font-label-md text-label-md hover:bg-surface-container-highest/10 transition-colors"
          >
            Login to Workspace
          </Link>
        </div>

        <div className="flex items-center gap-space-xs text-outline-variant font-body-sm text-body-sm">
          <span className="material-symbols-outlined text-primary text-[18px]">verified</span>
          <span>14-day free trial · Instant workspace setup · No credit card needed</span>
        </div>
      </div>
    </section>
  );
}
