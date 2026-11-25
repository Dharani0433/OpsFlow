import React from 'react';
import { Link } from 'react-router-dom';

export default function HeroSection() {
  return (
    <section className="relative w-full max-w-7xl mx-auto px-margin py-space-xl lg:py-24">
      {/* Background radial glow */}
      <div className="absolute -top-32 left-1/2 -translate-x-1/2 w-[720px] h-[360px] bg-gradient-to-tr from-primary/10 via-tertiary-container/10 to-transparent blur-3xl pointer-events-none -z-10"></div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-gutter lg:gap-space-xl items-center">
        {/* Left Column Copy */}
        <div className="lg:col-span-5 flex flex-col items-start gap-space-md">
          <div className="inline-flex items-center gap-space-xs px-space-md py-1 rounded-full bg-primary-fixed text-on-primary-fixed-variant font-label-sm text-label-sm shadow-sm">
            <span
              className="material-symbols-outlined text-[16px] text-primary"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              bolt
            </span>
            <span>One workspace. Complete control.</span>
          </div>

          <h1 className="font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface tracking-tight leading-[1.12]">
            Great teams build better when{' '}
            <span className="bg-gradient-to-r from-primary via-tertiary-container to-primary-container bg-clip-text text-transparent">
              everything works together
            </span>
            .
          </h1>

          <p className="font-body-lg text-body-lg text-on-surface-variant max-w-xl">
            OpsFlow brings your projects, people, and workflows together in one organized workspace. Give your team the clarity to focus on meaningful work and the tools to deliver it with confidence.
          </p>

          <div className="flex flex-wrap items-center gap-space-sm pt-space-xs w-full sm:w-auto">
            <Link
              to="/register"
              className="inline-flex items-center justify-center gap-space-xs px-space-lg py-3 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md hover:bg-primary shadow-sm hover:shadow transition-all group"
            >
              <span>Get Started Free</span>
              <span className="material-symbols-outlined text-[18px] group-hover:translate-x-0.5 transition-transform">
                arrow_forward
              </span>
            </Link>
            <a
              className="inline-flex items-center justify-center gap-space-xs px-space-lg py-3 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md hover:bg-surface-container-highest transition-colors"
              href="/#features"
            >
              <span className="material-symbols-outlined text-[18px] text-on-surface-variant">
                play_circle
              </span>
              <span>Explore Features</span>
            </a>
          </div>

          <div className="flex items-center gap-space-xs text-on-surface-variant font-body-sm text-body-sm pt-space-xs">
            <span className="material-symbols-outlined text-primary text-[18px]">
              verified
            </span>
            <span>Built for teams that take their work seriously · No credit card required</span>
          </div>
        </div>

        {/* Right Column Realistic Mockup in macOS Chrome Frame */}
        <div className="lg:col-span-7 w-full">
          <div className="rounded-xl bg-surface-container-lowest shadow-xl overflow-hidden">
            {/* macOS Window Titlebar - note fixed class 'py-space-sm' */}
            <div className="bg-surface-container-low px-space-md py-space-sm flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-full bg-error inline-block"></span>
                <span className="w-3 h-3 rounded-full bg-[#f59e0b] inline-block"></span>
                <span className="w-3 h-3 rounded-full bg-[#10b981] inline-block"></span>
              </div>
              <div className="flex items-center gap-space-xs bg-surface-container px-space-md py-0.5 rounded-full font-label-xs text-label-xs text-on-surface-variant w-64 justify-center">
                <span className="material-symbols-outlined text-[14px]">lock</span>
                <span className="truncate">app.opsflow.io/workspace/engineering</span>
              </div>
              <div className="flex items-center gap-space-xs text-on-surface-variant">
                <span className="material-symbols-outlined text-[16px]">sync</span>
                <span className="material-symbols-outlined text-[16px]">more_horiz</span>
              </div>
            </div>

            {/* Chrome Inner App Frame */}
            <div className="flex h-[420px] bg-surface">
              {/* Mini Compact Sidebar */}
              <div className="w-14 sm:w-44 bg-surface-container-low p-space-sm flex flex-col justify-between shrink-0">
                <div className="flex flex-col gap-space-xs">
                  <div className="hidden sm:flex items-center gap-space-xs px-space-xs py-space-xs">
                    <div className="w-6 h-6 rounded bg-primary flex items-center justify-center text-on-primary font-headline-sm text-headline-sm">
                      O
                    </div>
                    <span className="font-headline-sm text-headline-sm text-on-surface">
                      OpsFlow
                    </span>
                  </div>
                  <div className="mt-space-sm flex flex-col gap-1">
                    <div className="flex items-center gap-space-xs px-space-xs py-1.5 rounded-lg bg-secondary-container text-on-secondary-container font-label-xs text-label-xs">
                      <span className="material-symbols-outlined text-[16px]">dashboard</span>
                      <span className="hidden sm:inline">Dashboard</span>
                    </div>
                    <div className="flex items-center gap-space-xs px-space-xs py-1.5 rounded-lg text-on-surface-variant font-label-xs text-label-xs hover:bg-surface-container">
                      <span className="material-symbols-outlined text-[16px]">folder_copy</span>
                      <span className="hidden sm:inline">Projects</span>
                    </div>
                    <div className="flex items-center gap-space-xs px-space-xs py-1.5 rounded-lg text-on-surface-variant font-label-xs text-label-xs hover:bg-surface-container">
                      <span className="material-symbols-outlined text-[16px]">check_circle</span>
                      <span className="hidden sm:inline">Tasks</span>
                    </div>
                    <div className="flex items-center gap-space-xs px-space-xs py-1.5 rounded-lg text-on-surface-variant font-label-xs text-label-xs hover:bg-surface-container">
                      <span className="material-symbols-outlined text-[16px]">bug_report</span>
                      <span className="hidden sm:inline">Issues</span>
                    </div>
                    <div className="flex items-center gap-space-xs px-space-xs py-1.5 rounded-lg text-on-surface-variant font-label-xs text-label-xs hover:bg-surface-container">
                      <span className="material-symbols-outlined text-[16px]">emergency</span>
                      <span className="hidden sm:inline">Incidents</span>
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-space-xs px-space-xs py-space-xs text-on-surface-variant font-label-xs text-label-xs">
                  <span className="material-symbols-outlined text-[16px]">tune</span>
                  <span className="hidden sm:inline">Settings</span>
                </div>
              </div>

              {/* Main App Body */}
              <div className="flex-1 flex flex-col overflow-hidden bg-surface-container-lowest">
                {/* Top Navbar */}
                <div className="h-12 px-space-md flex items-center justify-between bg-surface-container-lowest shrink-0">
                  <div className="flex items-center gap-space-xs font-label-sm text-label-sm">
                    <span className="text-on-surface-variant">Workspaces</span>
                    <span className="text-outline">/</span>
                    <span className="text-on-surface font-semibold">Sprint 24 (Q2)</span>
                  </div>
                  <div className="flex items-center gap-space-sm">
                    <div className="relative flex items-center">
                      <span className="material-symbols-outlined text-outline text-[16px] absolute left-2">
                        search
                      </span>
                      <input
                        className="w-32 sm:w-44 pl-7 pr-space-xs py-1 bg-surface-container-low rounded text-[11px] text-on-surface focus:outline-none"
                        placeholder="Quick find..."
                        type="text"
                        readOnly
                      />
                    </div>
                    <div className="w-2 h-2 rounded-full bg-primary animate-pulse"></div>
                    <div className="relative">
                      <div className="w-6 h-6 rounded-full bg-primary-container text-on-primary flex items-center justify-center font-label-xs text-label-xs font-bold">
                        SM
                      </div>
                      <span className="absolute bottom-0 right-0 w-2 h-2 rounded-full bg-[#10b981]"></span>
                    </div>
                  </div>
                </div>

                {/* Metric Row */}
                <div className="p-space-sm grid grid-cols-2 sm:grid-cols-5 gap-space-xs bg-surface-container-low shrink-0">
                  <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm">
                    <p className="font-body-sm text-[10px] text-on-surface-variant">Total Projects</p>
                    <p className="font-headline-sm text-headline-sm text-on-surface leading-tight">
                      24 <span className="text-[10px] font-normal text-[#10b981]">+3</span>
                    </p>
                  </div>
                  <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm">
                    <p className="font-body-sm text-[10px] text-on-surface-variant">Active Tasks</p>
                    <p className="font-headline-sm text-headline-sm text-on-surface leading-tight">
                      86 <span className="text-[10px] font-normal text-on-surface-variant">18 due</span>
                    </p>
                  </div>
                  <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm">
                    <p className="font-body-sm text-[10px] text-on-surface-variant">Completed</p>
                    <p className="font-headline-sm text-headline-sm text-on-surface leading-tight">
                      142 <span className="text-[10px] font-normal text-[#10b981]">94%</span>
                    </p>
                  </div>
                  <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm">
                    <p className="font-body-sm text-[10px] text-on-surface-variant">Open Issues</p>
                    <p className="font-headline-sm text-headline-sm text-on-surface leading-tight">
                      12 <span className="text-[10px] font-normal text-error">4 high</span>
                    </p>
                  </div>
                  <div className="col-span-2 sm:col-span-1 bg-surface-container-lowest p-space-xs rounded-lg shadow-sm">
                    <p className="font-body-sm text-[10px] text-on-surface-variant">Incidents</p>
                    <p className="font-headline-sm text-headline-sm text-error leading-tight">
                      3{' '}
                      <span className="text-[10px] font-semibold bg-error-container text-on-error-container px-1 rounded">
                        SEV-1
                      </span>
                    </p>
                  </div>
                </div>

                {/* Split Content */}
                <div className="flex-1 p-space-sm grid grid-cols-1 sm:grid-cols-12 gap-space-sm overflow-hidden">
                  {/* Kanban & Progress */}
                  <div className="sm:col-span-7 flex flex-col gap-space-xs">
                    <div className="bg-surface-container-low p-space-xs rounded-lg flex items-center justify-between">
                      <span className="font-label-xs text-label-xs text-on-surface">Sprint Delivery: 78%</span>
                      <span className="font-label-xs text-label-xs text-primary font-semibold">12 Days Left</span>
                    </div>
                    <div className="w-full bg-surface-container-highest rounded-full h-1.5 overflow-hidden">
                      <div className="bg-primary h-full w-[78%] rounded-full"></div>
                    </div>
                    <div className="flex flex-col gap-space-xs mt-space-xs">
                      <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm flex items-center justify-between">
                        <div className="flex items-center gap-space-xs min-w-0">
                          <span className="w-2 h-2 rounded-full bg-primary"></span>
                          <p className="font-label-sm text-label-sm text-on-surface truncate">
                            Refactor Auth microservice
                          </p>
                        </div>
                        <span className="font-label-xs text-label-xs px-1.5 py-0.5 rounded bg-error-container text-on-error-container">
                          In Progress
                        </span>
                      </div>
                      <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm flex items-center justify-between">
                        <div className="flex items-center gap-space-xs min-w-0">
                          <span className="w-2 h-2 rounded-full bg-tertiary-container"></span>
                          <p className="font-label-sm text-label-sm text-on-surface truncate">
                            Kubernetes cluster migration
                          </p>
                        </div>
                        <span className="font-label-xs text-label-xs px-1.5 py-0.5 rounded bg-surface-container text-on-surface-variant">
                          Review
                        </span>
                      </div>
                      <div className="bg-surface-container-lowest p-space-xs rounded-lg shadow-sm flex items-center justify-between">
                        <div className="flex items-center gap-space-xs min-w-0">
                          <span className="w-2 h-2 rounded-full bg-[#10b981]"></span>
                          <p className="font-label-sm text-label-sm text-on-surface truncate">
                            Kafka cluster ingest scaling
                          </p>
                        </div>
                        <span className="font-label-xs text-label-xs px-1.5 py-0.5 rounded bg-secondary-container text-on-secondary-container">
                          Done
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* Feed & Telemetry */}
                  <div className="sm:col-span-5 flex flex-col gap-space-xs bg-surface-container-low p-space-xs rounded-lg">
                    <span className="font-label-xs text-label-xs text-on-surface-variant font-semibold">
                      Live Operational Feed
                    </span>
                    <div className="flex flex-col gap-space-xs text-[11px]">
                      <div className="p-space-xs rounded bg-surface-container-lowest flex items-start gap-space-xs shadow-sm">
                        <span className="material-symbols-outlined text-[14px] text-[#10b981]">
                          check_circle
                        </span>
                        <p className="leading-tight text-on-surface">
                          <span className="font-semibold">Sarah M.</span> closed SEC-402{' '}
                          <span className="text-outline text-[10px] block">12m ago</span>
                        </p>
                      </div>
                      <div className="p-space-xs rounded bg-surface-container-lowest flex items-start gap-space-xs shadow-sm">
                        <span className="material-symbols-outlined text-[14px] text-error">
                          priority_high
                        </span>
                        <p className="leading-tight text-on-surface">
                          <span className="font-semibold">David K.</span> resolved INC-89{' '}
                          <span className="text-outline text-[10px] block">45m ago</span>
                        </p>
                      </div>
                      <div className="p-space-xs rounded bg-surface-container-lowest flex items-start gap-space-xs shadow-sm">
                        <span className="material-symbols-outlined text-[14px] text-primary">
                          published_with_changes
                        </span>
                        <p className="leading-tight text-on-surface">
                          <span className="font-semibold">Release v2.7.9</span> deployed{' '}
                          <span className="text-outline text-[10px] block">1h ago</span>
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
