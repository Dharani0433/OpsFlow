import React, { useState } from 'react';

export default function FaqSection() {
  const [openIndex, setOpenIndex] = useState(null);

  const faqs = [
    {
      q: '1. What is OpsFlow?',
      a: 'OpsFlow is an all-in-one operations and workflow orchestration platform that connects project management, task tracking, bug tracking, and incident command into a single, intuitive workspace.',
    },
    {
      q: '2. Who can use OpsFlow?',
      a: 'OpsFlow is designed for software development teams, product managers, DevOps teams, and high-velocity engineering organizations that require deep operational clarity across concurrent technical initiatives.',
    },
    {
      q: '3. Can I manage multiple projects?',
      a: 'Yes! You can create and manage unlimited concurrent projects within workspaces, switch contexts instantly, and view rollup status reports across your entire portfolio from a single dashboard.',
    },
    {
      q: '4. Does OpsFlow support different user roles?',
      a: 'Yes, OpsFlow features granular role-based access control (RBAC), including Workspace Owners, Administrators, Team Leads, Contributors, and Guest/Read-only Stakeholder accounts.',
    },
    {
      q: '5. Can I track bugs and software issues?',
      a: 'Yes. Our native issue-tracking module lets you file bug tickets, categorize severity (SEV-1 through SEV-4), link commits and pull requests, and maintain end-to-end resolution records.',
    },
    {
      q: '6. Does OpsFlow provide real-time notifications?',
      a: 'Yes. In-app activity badges, instant mention notifications (@mentions), and optional bidirectional integrations with Slack and email keep all stakeholders aligned in real time.',
    },
    {
      q: '7. Can I monitor team and project performance?',
      a: 'OpsFlow includes automated velocity reporting, cycle time analytics, task completion tracking, and workload balancing heatmaps without requiring complex third-party BI setup.',
    },
    {
      q: '8. Is OpsFlow accessible on mobile devices?',
      a: 'Yes. OpsFlow is built with a responsive web architecture that adapts cleanly to mobile browsers and tablets, allowing on-call responders to review incidents and triage alerts on the go.',
    },
    {
      q: '9. How does OpsFlow handle data security?',
      a: 'We use industry-standard AES-256 encryption at rest and TLS 1.3 in transit. Enterprise accounts have access to single sign-on (SSO), audit logging, and custom retention configurations.',
    },
    {
      q: '10. How can I get started?',
      a: 'You can create your free account in under 60 seconds without a credit card. Choose the Free tier to explore or start a 14-day Pro trial with your entire engineering organization.',
    },
  ];

  const toggle = (idx) => {
    setOpenIndex(openIndex === idx ? null : idx);
  };

  return (
    <section className="w-full max-w-4xl mx-auto px-margin py-space-xl" id="faq">
      <div className="flex flex-col items-center text-center gap-space-xs mb-space-xl">
        <span className="px-space-md py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed-variant font-label-xs text-label-xs uppercase font-semibold">
          Got Questions?
        </span>
        <h2 className="font-headline-xl text-headline-xl text-on-surface">
          Frequently asked questions.
        </h2>
        <p className="font-body-md text-body-md text-on-surface-variant">
          Everything you need to know about getting up and running with OpsFlow.
        </p>
      </div>

      <div className="flex flex-col gap-space-sm" id="faq-accordion">
        {faqs.map((faq, idx) => {
          const isOpen = openIndex === idx;
          return (
            <div
              key={idx}
              className="bg-surface-container-lowest rounded-xl shadow-sm overflow-hidden"
            >
              <button
                className="w-full p-space-md flex items-center justify-between text-left font-headline-sm text-headline-sm text-on-surface hover:text-primary transition-colors"
                onClick={() => toggle(idx)}
                type="button"
                aria-expanded={isOpen}
              >
                <span>{faq.q}</span>
                <span
                  className={`material-symbols-outlined text-outline transition-transform duration-200 ${
                    isOpen ? 'rotate-180' : ''
                  }`}
                >
                  expand_more
                </span>
              </button>
              {isOpen && (
                <div className="px-space-md pb-space-md text-on-surface-variant font-body-md text-body-md">
                  {faq.a}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
