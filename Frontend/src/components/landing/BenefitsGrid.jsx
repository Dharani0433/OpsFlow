import React from 'react';

export default function BenefitsGrid() {
  const benefits = [
    {
      icon: 'database',
      title: 'One Source of Truth',
      desc: 'Keep projects, tasks, bugs and incidents organized in one centralized platform.',
    },
    {
      icon: 'badge',
      title: 'Clear Ownership',
      desc: 'Make responsibilities visible so everyone knows what needs to be done.',
    },
    {
      icon: 'visibility',
      title: 'Better Visibility',
      desc: 'Understand project progress, team workload and upcoming deadlines.',
    },
    {
      icon: 'bolt',
      title: 'Faster Issue Resolution',
      desc: 'Track bugs and incidents from reporting to resolution without context switching.',
    },
    {
      icon: 'query_stats',
      title: 'Informed Decisions',
      desc: 'Use real project data and analytics to understand performance trends.',
    },
    {
      icon: 'trending_up',
      title: 'Room to Grow',
      desc: 'Manage multiple projects and teams seamlessly as your organization expands.',
    },
  ];

  return (
    <section className="w-full bg-surface-container-low py-space-xl">
      <div className="max-w-7xl mx-auto px-margin">
        <div className="flex flex-col items-center text-center gap-space-xs max-w-2xl mx-auto mb-space-xl">
          <h2 className="font-headline-xl text-headline-xl text-on-surface">
            Give your team more clarity and fewer things to chase.
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Built from the ground up to reduce fragmentation and eliminate organizational silos.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-gutter">
          {benefits.map((benefit, index) => (
            <div
              key={index}
              className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex items-start gap-space-md"
            >
              <div className="w-10 h-10 rounded-lg bg-surface-container flex items-center justify-center text-primary shrink-0">
                <span className="material-symbols-outlined text-[22px]">{benefit.icon}</span>
              </div>
              <div className="flex flex-col gap-1">
                <h3 className="font-headline-sm text-headline-sm text-on-surface">
                  {benefit.title}
                </h3>
                <p className="font-body-md text-body-md text-on-surface-variant">
                  {benefit.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
