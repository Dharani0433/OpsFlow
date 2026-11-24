import React from 'react';

export default function FeaturesGrid() {
  return (
    <section className="w-full max-w-7xl mx-auto px-margin py-space-xl" id="features">
      <div className="flex flex-col items-center text-center gap-space-xs max-w-2xl mx-auto mb-space-xl">
        <span className="px-space-md py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed-variant font-label-xs text-label-xs uppercase font-semibold">
          Core Capabilities
        </span>
        <h2 className="font-headline-xl text-headline-xl text-on-surface">
          Everything you need to keep work moving.
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          From project planning to incident resolution, OpsFlow gives your team the tools to stay organized, connected and productive.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter">
        {/* Feature 1: Project Management */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary mb-space-md">
              <span className="material-symbols-outlined text-[24px]">view_timeline</span>
            </div>
            <h3 className="font-headline-md text-headline-md text-on-surface mb-space-xs">
              Project Management
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant mb-space-md">
              Plan, organize and monitor projects from kickoff to completion. Keep deadlines, teams and progress visible in one place.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-md rounded-lg flex flex-col gap-space-xs">
            <div className="flex items-center justify-between text-label-xs font-label-xs">
              <span className="text-on-surface font-medium">Q3 Global Infrastructure</span>
              <span className="bg-[#ecfdf5] text-[#065f46] px-2 py-0.5 rounded-full font-semibold">
                On Track
              </span>
            </div>
            <div className="w-full bg-surface-container-highest h-2 rounded-full overflow-hidden mt-1">
              <div className="bg-primary h-full w-[65%] rounded-full"></div>
            </div>
            <div className="flex items-center justify-between text-[11px] text-outline mt-1">
              <span>Milestone 4 of 6</span>
              <span>Est. Nov 14</span>
            </div>
          </div>
        </div>

        {/* Feature 2: Task Management */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary mb-space-md">
              <span className="material-symbols-outlined text-[24px]">splitscreen</span>
            </div>
            <h3 className="font-headline-md text-headline-md text-on-surface mb-space-xs">
              Task Management
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant mb-space-md">
              Create tasks, assign ownership, set priorities and track work through every stage of delivery.
            </p>
          </div>
          <div className="grid grid-cols-3 gap-space-xs bg-surface-container-low p-space-xs rounded-lg text-[10px]">
            <div className="bg-surface-container-lowest p-space-xs rounded flex flex-col gap-1 shadow-sm">
              <span className="font-semibold text-outline uppercase text-[9px]">To Do</span>
              <div className="p-1 rounded bg-surface text-on-surface">API Gateways</div>
              <div className="p-1 rounded bg-surface text-on-surface">Redis Cache</div>
            </div>
            <div className="bg-surface-container-lowest p-space-xs rounded flex flex-col gap-1 shadow-sm">
              <span className="font-semibold text-primary uppercase text-[9px]">In Progress</span>
              <div className="p-1 rounded bg-secondary-container text-on-secondary-container">GraphQL SSR</div>
            </div>
            <div className="bg-surface-container-lowest p-space-xs rounded flex flex-col gap-1 shadow-sm">
              <span className="font-semibold text-[#10b981] uppercase text-[9px]">Done</span>
              <div className="p-1 rounded bg-[#ecfdf5] text-[#065f46]">Stripe Hooks</div>
            </div>
          </div>
        </div>

        {/* Feature 3: Issue Tracking */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary mb-space-md">
              <span className="material-symbols-outlined text-[24px]">pest_control</span>
            </div>
            <h3 className="font-headline-md text-headline-md text-on-surface mb-space-xs">
              Issue &amp; Bug Tracking
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant mb-space-md">
              Report bugs, assign developers, track severity and follow every issue until it is resolved.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-md rounded-lg flex flex-col gap-space-xs">
            <div className="bg-surface-container-lowest p-space-xs rounded flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-space-xs">
                <span className="px-1.5 py-0.5 rounded font-label-xs text-[10px] bg-error-container text-on-error-container font-semibold">
                  SEV-2
                </span>
                <span className="font-label-sm text-[12px] text-on-surface truncate">
                  Memory leak in worker
                </span>
              </div>
              <div className="w-5 h-5 rounded-full bg-primary-container text-on-primary text-[10px] flex items-center justify-center">
                DK
              </div>
            </div>
            <div className="bg-surface-container-lowest p-space-xs rounded flex items-center justify-between shadow-sm">
              <div className="flex items-center gap-space-xs">
                <span className="px-1.5 py-0.5 rounded font-label-xs text-[10px] bg-[#fffbeb] text-[#92400e] font-semibold">
                  SEV-3
                </span>
                <span className="font-label-sm text-[12px] text-on-surface truncate">
                  Latency in webhook event
                </span>
              </div>
              <div className="w-5 h-5 rounded-full bg-secondary-container text-on-secondary-container text-[10px] flex items-center justify-center">
                AL
              </div>
            </div>
          </div>
        </div>

        {/* Feature 4: Incident Management */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary mb-space-md">
              <span className="material-symbols-outlined text-[24px]">crisis_alert</span>
            </div>
            <h3 className="font-headline-md text-headline-md text-on-surface mb-space-xs">
              Incident Management
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant mb-space-md">
              Manage critical incidents with clear ownership, severity levels, updates and a complete resolution history.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-md rounded-lg flex items-center justify-between">
            <div className="flex flex-col">
              <span className="font-label-xs text-label-xs text-on-surface-variant">Core Network Gateway</span>
              <span className="font-headline-sm text-headline-sm text-on-surface font-bold">99.98% SLA</span>
            </div>
            <div className="flex items-center gap-1">
              <span className="px-1.5 py-0.5 rounded font-label-xs text-[10px] bg-error text-on-error font-semibold">
                SEV-1
              </span>
              <span className="px-1.5 py-0.5 rounded font-label-xs text-[10px] bg-surface-container text-on-surface-variant">
                Active
              </span>
            </div>
          </div>
        </div>

        {/* Feature 5: Real-Time Collaboration */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary mb-space-md">
              <span className="material-symbols-outlined text-[24px]">forum</span>
            </div>
            <h3 className="font-headline-md text-headline-md text-on-surface mb-space-xs">
              Real-Time Collaboration
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant mb-space-md">
              Keep everyone informed with notifications, comments and activity updates that help teams work together.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-md rounded-lg flex flex-col gap-space-xs">
            <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm flex items-start gap-space-xs text-[11px]">
              <div className="w-5 h-5 rounded-full bg-primary text-on-primary text-[10px] flex items-center justify-center shrink-0">
                AL
              </div>
              <div className="leading-tight">
                <span className="font-semibold text-on-surface">Alex Lin:</span>
                <span className="text-on-surface-variant">
                  {' '}
                  <span className="text-primary font-medium">@sarah</span> DB replication is synced. Ready for prod push.
                </span>
              </div>
            </div>
            <span className="text-[10px] text-outline self-end">Live sync enabled</span>
          </div>
        </div>

        {/* Feature 6: Analytics & Reports */}
        <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm hover:shadow-md transition-all flex flex-col justify-between">
          <div>
            <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary mb-space-md">
              <span className="material-symbols-outlined text-[24px]">analytics</span>
            </div>
            <h3 className="font-headline-md text-headline-md text-on-surface mb-space-xs">
              Analytics &amp; Reports
            </h3>
            <p className="font-body-md text-body-md text-on-surface-variant mb-space-md">
              Understand team performance, project completion, overdue tasks and issue trends through meaningful reports.
            </p>
          </div>
          <div className="bg-surface-container-low p-space-md rounded-lg flex items-center justify-between">
            <div className="flex flex-col">
              <span className="font-label-xs text-label-xs text-on-surface-variant">Sprint Velocity</span>
              <span className="font-headline-sm text-headline-sm text-on-surface font-bold">+18.4%</span>
            </div>
            <div className="flex items-end gap-1.5 h-8">
              <div className="w-2.5 bg-surface-container-highest rounded-t h-4"></div>
              <div className="w-2.5 bg-surface-container-highest rounded-t h-6"></div>
              <div className="w-2.5 bg-primary rounded-t h-8"></div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
