import React from 'react';

export default function Testimonials() {
  const testimonials = [
    {
      quote:
        'OpsFlow eliminated the fragmented chaos of using four different tools for sprints, bugs, and release coordination.',
      name: 'Sarah C.',
      role: 'Lead Project Manager',
      initials: 'SC',
      avatarBg: 'bg-primary-fixed text-on-primary-fixed',
    },
    {
      quote:
        'Incident triage time dropped by 40% in our first two weeks with OpsFlow’s integrated alerts and clear severity levels.',
      name: 'Marcus R.',
      role: 'Engineering Team Lead',
      initials: 'MR',
      avatarBg: 'bg-secondary-fixed text-on-secondary-fixed',
    },
    {
      quote:
        'Having bugs and sprint tasks in one place with frictionless Git links means I spend time coding instead of updating Jira tickets.',
      name: 'Jason T.',
      role: 'Senior Software Engineer',
      initials: 'JT',
      avatarBg: 'bg-tertiary-fixed text-on-tertiary-fixed',
    },
  ];

  return (
    <section className="w-full max-w-7xl mx-auto px-margin py-space-xl">
      <div className="flex flex-col items-center text-center gap-space-xs max-w-2xl mx-auto mb-space-xl">
        <span className="px-space-md py-0.5 rounded-full bg-surface-container text-on-surface-variant font-label-xs text-label-xs uppercase font-semibold">
          Sample Testimonials · Preview Concept
        </span>
        <h2 className="font-headline-xl text-headline-xl text-on-surface">
          Built to make teamwork feel simpler.
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Read how modern software teams leverage OpsFlow for daily alignment.
        </p>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-gutter">
        {testimonials.map((item, idx) => (
          <div
            key={idx}
            className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col justify-between"
          >
            <div className="flex flex-col gap-space-sm">
              <div className="flex text-amber-500">
                {[...Array(5)].map((_, i) => (
                  <span
                    key={i}
                    className="material-symbols-outlined text-[18px]"
                    style={{ fontVariationSettings: "'FILL' 1" }}
                  >
                    star
                  </span>
                ))}
              </div>
              <p className="font-body-md text-body-md text-on-surface italic">
                "{item.quote}"
              </p>
            </div>
            <div className="flex items-center gap-space-sm mt-space-md pt-space-sm">
              <div
                className={`w-10 h-10 rounded-full flex items-center justify-center font-headline-sm text-headline-sm ${item.avatarBg}`}
              >
                {item.initials}
              </div>
              <div className="flex flex-col">
                <span className="font-label-md text-label-md text-on-surface">
                  {item.name}
                </span>
                <span className="font-body-sm text-body-sm text-outline">
                  {item.role}
                </span>
              </div>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
