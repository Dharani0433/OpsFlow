import React from 'react';

export default function HowItWorks() {
  return (
    <section className="w-full max-w-7xl mx-auto px-margin py-space-xl" id="how-it-works">
      <div className="flex flex-col items-center text-center gap-space-xs max-w-2xl mx-auto mb-space-xl">
        <span className="px-space-md py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed-variant font-label-xs text-label-xs uppercase font-semibold">
          Simple Workflow
        </span>
        <h2 className="font-headline-xl text-headline-xl text-on-surface">
          From planning to delivery, without the confusion.
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Get your team organized and start moving work forward in three simple steps.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter relative">
        {/* Step 01 */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col gap-space-md relative">
          <div className="flex items-center justify-between">
            <span className="font-headline-xl text-headline-xl text-primary-fixed-dim font-bold">01</span>
            <span className="material-symbols-outlined text-primary text-[28px]">group_add</span>
          </div>
          <div className="flex flex-col gap-space-xs">
            <h3 className="font-headline-md text-headline-md text-on-surface">Create Your Workspace</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Set up your company workspace, invite your team and assign roles based on responsibilities.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-sm rounded-lg flex flex-wrap gap-1.5 mt-auto">
            <span className="px-2 py-0.5 rounded bg-primary-fixed text-on-primary-fixed font-label-xs text-label-xs">
              Admin
            </span>
            <span className="px-2 py-0.5 rounded bg-secondary-container text-on-secondary-container font-label-xs text-label-xs">
              Tech Lead
            </span>
            <span className="px-2 py-0.5 rounded bg-surface-container text-on-surface-variant font-label-xs text-label-xs">
              Contributor
            </span>
          </div>
        </div>

        {/* Step 02 */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col gap-space-md relative">
          <div className="flex items-center justify-between">
            <span className="font-headline-xl text-headline-xl text-primary-fixed-dim font-bold">02</span>
            <span className="material-symbols-outlined text-primary text-[28px]">account_tree</span>
          </div>
          <div className="flex flex-col gap-space-xs">
            <h3 className="font-headline-md text-headline-md text-on-surface">Organize Your Work</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Create projects, assign tasks, set deadlines and bring your team into one shared workflow.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-sm rounded-lg flex items-center justify-between text-[11px] text-on-surface mt-auto">
            <span>Sprint Backlog</span>
            <span className="material-symbols-outlined text-[14px] text-primary">arrow_forward</span>
            <span>In Review</span>
            <span className="material-symbols-outlined text-[14px] text-[#10b981]">check</span>
            <span>Deploy</span>
          </div>
        </div>

        {/* Step 03 */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col gap-space-md relative">
          <div className="flex items-center justify-between">
            <span className="font-headline-xl text-headline-xl text-primary-fixed-dim font-bold">03</span>
            <span className="material-symbols-outlined text-primary text-[28px]">insights</span>
          </div>
          <div className="flex flex-col gap-space-xs">
            <h3 className="font-headline-md text-headline-md text-on-surface">Track Progress &amp; Deliver</h3>
            <p className="font-body-md text-body-md text-on-surface-variant">
              Monitor updates, resolve issues and use performance insights to keep projects moving forward.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-sm rounded-lg flex items-center justify-between text-[11px] text-on-surface mt-auto">
            <div className="flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#10b981]"></span>
              <span>Automated Burn-down</span>
            </div>
            <span className="font-semibold text-primary">Ready to Ship</span>
          </div>
        </div>
      </div>
    </section>
  );
}
