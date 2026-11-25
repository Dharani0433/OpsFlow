import React, { useState } from 'react';

export default function ProductPreview() {
  const [activeTab, setActiveTab] = useState('workspaces');

  const tabs = [
    { id: 'workspaces', label: 'All Workspaces' },
    { id: 'velocity', label: 'Sprint Velocity' },
    { id: 'incident', label: 'Incident Command' },
    { id: 'workload', label: 'Workload Balancing' },
  ];

  return (
    <section className="w-full bg-surface-container-low py-space-xl" id="preview">
      <div className="max-w-7xl mx-auto px-margin">
        <div className="flex flex-col items-center text-center gap-space-xs max-w-2xl mx-auto mb-space-lg">
          <h2 className="font-headline-xl text-headline-xl text-on-surface">
            Your entire workflow, at a glance.
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            From the first project plan to the final delivery, OpsFlow gives you a clear picture of what's happening across your team.
          </p>
        </div>

        {/* Tab Switcher */}
        <div className="flex justify-center mb-space-md overflow-x-auto pb-space-xs">
          <div className="inline-flex p-1 bg-surface-container rounded-xl gap-1">
            {tabs.map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`px-space-md py-1.5 rounded-lg font-label-md text-label-md transition-all ${
                  activeTab === tab.id
                    ? 'bg-surface-container-lowest text-primary shadow-sm'
                    : 'text-on-surface-variant hover:text-on-surface'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {/* Workspace Container Frame */}
        <div className="w-full bg-surface-container-lowest rounded-xl shadow-xl overflow-hidden p-space-md md:p-space-lg">
          {activeTab === 'workspaces' && (
            <div className="flex flex-col gap-space-lg">
              {/* Workspace Overview Banner */}
              <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-space-md bg-surface-container-low p-space-lg rounded-xl">
                <div className="flex items-center gap-space-md">
                  <div className="w-12 h-12 rounded-xl bg-primary flex items-center justify-center text-on-primary">
                    <span className="material-symbols-outlined text-[28px]">rocket_launch</span>
                  </div>
                  <div className="flex flex-col">
                    <span className="font-headline-md text-headline-md text-on-surface">
                      Core Infrastructure v2.8.0
                    </span>
                    <span className="font-body-md text-body-md text-on-surface-variant">
                      Scheduled release in 3 days · 28 team members active
                    </span>
                  </div>
                </div>
                <div className="flex items-center gap-space-lg w-full lg:w-auto justify-between lg:justify-end">
                  <div className="flex flex-col">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      Sprint Completion
                    </span>
                    <span className="font-headline-md text-headline-md text-primary font-bold">
                      84%
                    </span>
                  </div>
                  <div className="h-10 w-[1px] bg-outline-variant hidden sm:block"></div>
                  <div className="flex flex-col">
                    <span className="font-label-sm text-label-sm text-on-surface-variant">
                      Active Blockers
                    </span>
                    <span className="font-headline-md text-headline-md text-error font-bold">
                      0 Critical
                    </span>
                  </div>
                </div>
              </div>

              {/* Team Member Workload Distribution */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-space-md">
                <div className="bg-surface-container-low p-space-md rounded-xl flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-space-sm">
                    <div className="flex items-center gap-space-xs">
                      <div className="w-7 h-7 rounded-full bg-primary-container text-on-primary flex items-center justify-center font-label-xs text-label-xs">
                        SM
                      </div>
                      <span className="font-label-md text-label-md text-on-surface">Sarah Miller</span>
                    </div>
                    <span className="font-label-xs text-label-xs text-on-surface-variant font-medium">
                      92% Load
                    </span>
                  </div>
                  <div className="w-full bg-surface-container-highest h-2 rounded-full overflow-hidden">
                    <div className="bg-primary h-full w-[92%] rounded-full"></div>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline mt-2">6 Active Tasks</span>
                </div>

                <div className="bg-surface-container-low p-space-md rounded-xl flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-space-sm">
                    <div className="flex items-center gap-space-xs">
                      <div className="w-7 h-7 rounded-full bg-tertiary-container text-on-tertiary flex items-center justify-center font-label-xs text-label-xs">
                        DK
                      </div>
                      <span className="font-label-md text-label-md text-on-surface">David Kim</span>
                    </div>
                    <span className="font-label-xs text-label-xs text-on-surface-variant font-medium">
                      68% Load
                    </span>
                  </div>
                  <div className="w-full bg-surface-container-highest h-2 rounded-full overflow-hidden">
                    <div className="bg-primary h-full w-[68%] rounded-full"></div>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline mt-2">4 Active Tasks</span>
                </div>

                <div className="bg-surface-container-low p-space-md rounded-xl flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-space-sm">
                    <div className="flex items-center gap-space-xs">
                      <div className="w-7 h-7 rounded-full bg-secondary text-on-secondary flex items-center justify-center font-label-xs text-label-xs">
                        AL
                      </div>
                      <span className="font-label-md text-label-md text-on-surface">Alex Lin</span>
                    </div>
                    <span className="font-label-xs text-label-xs text-on-surface-variant font-medium">
                      45% Load
                    </span>
                  </div>
                  <div className="w-full bg-surface-container-highest h-2 rounded-full overflow-hidden">
                    <div className="bg-primary h-full w-[45%] rounded-full"></div>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline mt-2">3 Active Tasks</span>
                </div>

                <div className="bg-surface-container-low p-space-md rounded-xl flex flex-col justify-between">
                  <div className="flex items-center justify-between mb-space-sm">
                    <div className="flex items-center gap-space-xs">
                      <div className="w-7 h-7 rounded-full bg-surface-container-highest text-on-surface flex items-center justify-center font-label-xs text-label-xs">
                        EV
                      </div>
                      <span className="font-label-md text-label-md text-on-surface">Elena Vance</span>
                    </div>
                    <span className="font-label-xs text-label-xs text-on-surface-variant font-medium">
                      78% Load
                    </span>
                  </div>
                  <div className="w-full bg-surface-container-highest h-2 rounded-full overflow-hidden">
                    <div className="bg-primary h-full w-[78%] rounded-full"></div>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline mt-2">5 Active Tasks</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'velocity' && (
            <div className="bg-surface-container-low p-space-lg rounded-xl flex flex-col gap-space-md">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-headline-md text-headline-md text-on-surface">
                    Sprint Velocity Trends (Last 6 Sprints)
                  </h4>
                  <p className="font-body-md text-body-md text-on-surface-variant">
                    Consistent delivery velocity trending 18% above target.
                  </p>
                </div>
                <span className="px-space-md py-1 rounded bg-[#ecfdf5] text-[#065f46] font-label-sm text-label-sm font-semibold">
                  Healthy Velocity
                </span>
              </div>
              <div className="grid grid-cols-6 gap-space-sm items-end h-40 pt-space-md">
                <div className="flex flex-col items-center gap-1">
                  <div className="w-full bg-surface-container-highest rounded h-20"></div>
                  <span className="text-[11px] text-outline">S19 (42)</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <div className="w-full bg-surface-container-highest rounded h-24"></div>
                  <span className="text-[11px] text-outline">S20 (48)</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <div className="w-full bg-surface-container-highest rounded h-22"></div>
                  <span className="text-[11px] text-outline">S21 (44)</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <div className="w-full bg-surface-container-highest rounded h-28"></div>
                  <span className="text-[11px] text-outline">S22 (56)</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <div className="w-full bg-surface-container-highest rounded h-32"></div>
                  <span className="text-[11px] text-outline">S23 (64)</span>
                </div>
                <div className="flex flex-col items-center gap-1">
                  <div className="w-full bg-primary rounded h-36"></div>
                  <span className="text-[11px] font-bold text-primary">S24 (72)</span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'incident' && (
            <div className="bg-surface-container-low p-space-lg rounded-xl flex flex-col gap-space-md">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-headline-md text-headline-md text-on-surface">
                    Incident Command Center
                  </h4>
                  <p className="font-body-md text-body-md text-on-surface-variant">
                    Real-time status of critical infrastructure alerts.
                  </p>
                </div>
                <span className="px-space-md py-1 rounded bg-error-container text-on-error-container font-label-sm text-label-sm font-semibold">
                  1 Active Alert
                </span>
              </div>
              <div className="flex flex-col gap-space-xs">
                <div className="p-space-md rounded-lg bg-surface-container-lowest flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-space-sm">
                    <span className="px-2 py-0.5 rounded font-label-xs text-label-xs bg-error text-on-error font-bold">
                      SEV-1
                    </span>
                    <span className="font-label-md text-label-md text-on-surface">
                      Primary Payment Webhook Latency
                    </span>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline">
                    Commander: David K. (Triage in progress)
                  </span>
                </div>
                <div className="p-space-md rounded-lg bg-surface-container-lowest flex items-center justify-between shadow-sm">
                  <div className="flex items-center gap-space-sm">
                    <span className="px-2 py-0.5 rounded font-label-xs text-label-xs bg-[#ecfdf5] text-[#065f46] font-bold">
                      RESOLVED
                    </span>
                    <span className="font-label-md text-label-md text-on-surface">
                      Redis Read-Replica Failover
                    </span>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline">
                    Resolved in 14m by Sarah M.
                  </span>
                </div>
              </div>
            </div>
          )}

          {activeTab === 'workload' && (
            <div className="bg-surface-container-low p-space-lg rounded-xl flex flex-col gap-space-md">
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="font-headline-md text-headline-md text-on-surface">
                    Team Capacity &amp; Workload Balancing
                  </h4>
                  <p className="font-body-md text-body-md text-on-surface-variant">
                    Prevent burnout by balancing task allocations dynamically.
                  </p>
                </div>
                <span className="px-space-md py-1 rounded bg-primary-fixed text-on-primary-fixed font-label-sm text-label-sm font-semibold">
                  Optimal Distribution
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-space-md">
                <div className="p-space-md bg-surface-container-lowest rounded-lg shadow-sm">
                  <span className="font-label-md text-label-md text-on-surface">Backend Core Team</span>
                  <div className="w-full bg-surface-container-highest h-2 rounded-full mt-2 overflow-hidden">
                    <div className="bg-primary h-full w-[74%]"></div>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline mt-1 block">
                    74% Capacity Allocated
                  </span>
                </div>
                <div className="p-space-md bg-surface-container-lowest rounded-lg shadow-sm">
                  <span className="font-label-md text-label-md text-on-surface">Frontend Platforms</span>
                  <div className="w-full bg-surface-container-highest h-2 rounded-full mt-2 overflow-hidden">
                    <div className="bg-[#10b981] h-full w-[62%]"></div>
                  </div>
                  <span className="font-body-sm text-body-sm text-outline mt-1 block">
                    62% Capacity Allocated
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
        <p className="text-center text-xs text-on-surface-variant mt-4 font-medium">
          Illustrative product preview. All metrics, team members, and telemetry represent sample preview data.
        </p>
      </div>
    </section>
  );
}
