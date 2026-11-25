import React from 'react';
import Icon from '../common/Icon';

/**
 * Reusable Right-Side Product Preview Panel
 *
 * Full fidelity implementation matching login.png and register.png:
 * - Pure React markup with dark navy/violet gradient styling (#0d1222 to #151c33).
 * - Full visibility without arbitrary height collapse or clipping.
 * - Distinct, faithful mockup structures for login vs register.
 * - Clearly identifies all dashboard statistics and metrics as sample preview data.
 * - Removes unverified region codes, fake synchronization states, and version numbers.
 */
export default function ProductPreview({ mode = 'login' }) {
  const isRegister = mode === 'register';

  return (
    <div className="relative w-full min-h-screen bg-gradient-to-br from-[#0d1222] via-[#10172b] to-[#161d36] text-white p-6 sm:p-8 lg:p-10 xl:p-12 flex flex-col justify-between select-none">
      {/* Background ambient radial glow accents */}
      <div className="absolute -top-24 -right-24 w-96 h-96 bg-primary/20 rounded-full blur-3xl pointer-events-none" />
      <div className="absolute -bottom-24 -left-24 w-96 h-96 bg-primary-fixed/15 rounded-full blur-3xl pointer-events-none" />

      {/* Top Banner Tagline & Features */}
      <div className="flex flex-col items-start gap-3.5 z-10 max-w-xl">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/10 text-slate-300 font-label-xs text-xs font-medium backdrop-blur-md border border-white/5 shadow-xs">
          <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
          <span>{isRegister ? 'WORKSPACE ONBOARDING' : 'YOUR WORK, CONNECTED'}</span>
        </div>

        <h2 className="font-headline-xl text-2xl lg:text-3xl xl:text-4xl font-bold tracking-tight text-white leading-tight">
          {isRegister
            ? 'Build something great, together.'
            : 'Great work starts with a connected team.'}
        </h2>

        <p className="text-slate-300/80 text-xs sm:text-sm lg:text-base leading-relaxed">
          {isRegister
            ? 'Create a dedicated workspace where your team can manage projects, track tasks, resolve issues and deliver with confidence.'
            : 'Manage projects, resolve production incidents, and coordinate multi-disciplinary squads — all from one synchronized workspace.'}
        </p>

        {/* Feature Cards (Register only - 3 cards in one row on desktop) */}
        {isRegister && (
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 w-full pt-1">
            <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2.5 backdrop-blur-xs">
              <div className="w-8 h-8 rounded-lg bg-primary/20 text-primary-fixed flex items-center justify-center shrink-0">
                <Icon name="workspaces" size={18} />
              </div>
              <span className="text-xs font-semibold text-slate-200 leading-snug">
                One dedicated workspace
              </span>
            </div>

            <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2.5 backdrop-blur-xs">
              <div className="w-8 h-8 rounded-lg bg-[#10b981]/20 text-[#10b981] flex items-center justify-center shrink-0">
                <Icon name="verified_user" size={18} />
              </div>
              <span className="text-xs font-semibold text-slate-200 leading-snug">
                Clear roles &amp; permissions
              </span>
            </div>

            <div className="p-3 rounded-xl bg-white/5 border border-white/10 flex items-center gap-2.5 backdrop-blur-xs">
              <div className="w-8 h-8 rounded-lg bg-amber-400/20 text-amber-300 flex items-center justify-center shrink-0">
                <Icon name="splitscreen" size={18} />
              </div>
              <span className="text-xs font-semibold text-slate-200 leading-snug">
                Projects, tasks &amp; issues
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Realistic Browser Mockup Frame */}
      <div className="my-6 z-10 w-full max-w-xl self-center rounded-2xl bg-[#151c30]/95 border border-slate-700/60 shadow-2xl backdrop-blur-md">
        {/* Browser Top Window Bar */}
        <div className="bg-[#0f1424] px-4 py-2.5 rounded-t-2xl flex items-center justify-between border-b border-slate-700/50">
          <div className="flex items-center gap-1.5 shrink-0">
            <span className="w-2.5 h-2.5 rounded-full bg-[#ef4444] inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#f59e0b] inline-block" />
            <span className="w-2.5 h-2.5 rounded-full bg-[#10b981] inline-block" />
          </div>

          <div className="flex items-center gap-1.5 bg-[#1b233a] px-3 py-1 rounded-full text-[11px] text-slate-300 font-mono border border-slate-700/40 truncate max-w-[240px] sm:max-w-xs">
            <Icon name="lock" size={12} className="text-slate-400 shrink-0" />
            <span className="truncate">
              {isRegister
                ? 'opsflow.app/acme-tech/overview'
                : 'opsflow.app/workspace/global-infrastructure'}
            </span>
          </div>

          <div className="shrink-0">
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-primary/20 text-primary-fixed border border-primary/30">
              Sample Preview
            </span>
          </div>
        </div>

        {/* Mockup Body Content */}
        <div className="p-4 sm:p-5 flex flex-col gap-4">
          {/* Header row for Register mockup */}
          {isRegister ? (
            <div className="flex items-center justify-between pb-3 border-b border-slate-700/40">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary text-white font-bold flex items-center justify-center text-sm shadow-sm">
                  A
                </div>
                <div>
                  <div className="text-sm font-semibold text-white">
                    Acme Technologies Workspace
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Product Preview with Sample Data
                  </div>
                </div>
              </div>

              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#10b981]/15 text-[#10b981] text-[11px] font-semibold border border-[#10b981]/30">
                <span className="w-1.5 h-1.5 rounded-full bg-[#10b981] animate-pulse" />
                <span>Sample Data</span>
              </div>
            </div>
          ) : null}

          {/* 3 Metric Cards Grid */}
          <div className="grid grid-cols-3 gap-2.5">
            {isRegister ? (
              <>
                <div className="p-3 rounded-xl bg-[#1a233b]/70 border border-slate-700/50 flex flex-col justify-between">
                  <span className="text-[11px] text-slate-400 font-medium">Active Projects</span>
                  <div className="text-xl font-bold text-white my-0.5">12</div>
                  <span className="text-[10px] text-[#10b981] font-semibold">↗ +3 this sprint</span>
                </div>

                <div className="p-3 rounded-xl bg-[#1a233b]/70 border border-slate-700/50 flex flex-col justify-between">
                  <span className="text-[11px] text-slate-400 font-medium">Sprint Progress</span>
                  <div className="text-xl font-bold text-white my-0.5">88%</div>
                  <span className="text-[10px] text-primary-fixed font-semibold">✓ on schedule</span>
                </div>

                <div className="p-3 rounded-xl bg-[#1a233b]/70 border border-slate-700/50 flex flex-col justify-between">
                  <span className="text-[11px] text-slate-400 font-medium">Open Issues</span>
                  <div className="text-xl font-bold text-white my-0.5">4</div>
                  <span className="text-[10px] text-amber-400 font-semibold">! 1 high priority</span>
                </div>
              </>
            ) : (
              <>
                <div className="p-3 rounded-xl bg-[#1a233b]/70 border border-slate-700/50 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Project Progress</span>
                    <span className="font-semibold text-slate-300">78%</span>
                  </div>
                  <div className="text-xl font-bold text-white my-1">24 Active</div>
                  <div className="w-full bg-slate-700 h-1.5 rounded-full overflow-hidden">
                    <div className="bg-primary h-full w-[78%] rounded-full" />
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-[#1a233b]/70 border border-slate-700/50 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px] text-slate-400">
                    <span>Active Tasks</span>
                    <span className="text-slate-400">86 total</span>
                  </div>
                  <div className="text-xl font-bold text-white my-0.5">86 in progress</div>
                  <span className="text-[10px] text-slate-400 font-medium">• Across 5 squads</span>
                </div>

                <div className="p-3 rounded-xl bg-[#1a233b]/70 border border-slate-700/50 flex flex-col justify-between">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-slate-400">Open Issues</span>
                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-error/20 text-error">
                      4 URGENT
                    </span>
                  </div>
                  <div className="text-xl font-bold text-white my-0.5">12 Open</div>
                  <span className="text-[10px] text-slate-400 font-medium">• 8 triage / 4 urgent</span>
                </div>
              </>
            )}
          </div>

          {/* Activity / Pipeline Section */}
          <div className="flex flex-col gap-2 pt-1">
            <div className="flex items-center justify-between text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
              <span>{isRegister ? 'WORKFLOW PIPELINE' : 'CRITICAL PATH DISPATCH'}</span>
              <span className="text-slate-500 font-normal normal-case">
                {isRegister ? 'STATUS' : 'Sample operational feed'}
              </span>
            </div>

            {isRegister ? (
              <>
                <div className="p-2.5 rounded-xl bg-[#1a233b]/50 border border-slate-700/40 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-2 h-2 rounded-full bg-primary-fixed shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate">
                        Core Authentication &amp; Multi-tenancy
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Sprint 14 • 8 tasks remaining
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-primary/20 text-primary-fixed border border-primary/30 shrink-0">
                    In Progress
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-[#1a233b]/50 border border-slate-700/40 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-2 h-2 rounded-full bg-[#10b981] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate">
                        Automated CI/CD Workflow Engine
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Lead: Sarah Chen • All checks passed
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#10b981]/20 text-[#10b981] border border-[#10b981]/30 shrink-0">
                    Ready for Review
                  </span>
                </div>
              </>
            ) : (
              <>
                <div className="p-2.5 rounded-xl bg-[#1a233b]/50 border border-slate-700/40 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-2 h-2 rounded-full bg-primary-fixed shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate">
                        Refactor Auth Microservice &amp; Token Broker
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Core Infra Squad • Assigned to Sarah M.
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-primary/20 text-primary-fixed border border-primary/30 shrink-0">
                    In Review
                  </span>
                </div>

                <div className="p-2.5 rounded-xl bg-[#1a233b]/50 border border-slate-700/40 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="w-2 h-2 rounded-full bg-[#10b981] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-200 truncate">
                        Webhook idempotency check &amp; fallback ledger
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Payments Engine • Assigned to David K.
                      </div>
                    </div>
                  </div>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-medium bg-[#10b981]/20 text-[#10b981] border border-[#10b981]/30 shrink-0">
                    Completed
                  </span>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {/* Bottom Subtitle / Disclaimers */}
      <div className="flex items-center justify-between text-xs text-slate-400/70 z-10 pt-2 border-t border-slate-800/80">
        <span>Sample data preview · Illustrative development mockup</span>
        <span>OpsFlow Operations Platform</span>
      </div>
    </div>
  );
}
