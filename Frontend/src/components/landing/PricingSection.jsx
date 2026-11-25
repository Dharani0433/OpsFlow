import React, { useState } from 'react';
import { Link } from 'react-router-dom';

export default function PricingSection() {
  const [billingCycle, setBillingCycle] = useState('monthly');

  return (
    <section className="w-full bg-surface-container-low py-space-xl" id="pricing">
      <div className="max-w-7xl mx-auto px-margin">
        <div className="flex flex-col items-center text-center gap-space-xs max-w-2xl mx-auto mb-space-lg">
          <span className="px-space-md py-0.5 rounded-full bg-primary-fixed text-on-primary-fixed-variant font-label-xs text-label-xs uppercase font-semibold">
            Pricing Plans
          </span>
          <h2 className="font-headline-xl text-headline-xl text-on-surface">
            Simple plans for teams at every stage.
          </h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Start with the essentials and choose a plan that grows with your team.
          </p>

          {/* Billing Toggle */}
          <div className="flex items-center gap-space-sm mt-space-sm bg-surface-container p-1 rounded-full">
            <button
              className={`px-space-md py-1 rounded-full font-label-sm text-label-sm transition-all ${
                billingCycle === 'monthly'
                  ? 'bg-surface-container-lowest text-primary shadow-sm'
                  : 'text-on-surface-variant'
              }`}
              onClick={() => setBillingCycle('monthly')}
              type="button"
            >
              Monthly
            </button>
            <button
              className={`px-space-md py-1 rounded-full font-label-sm text-label-sm flex items-center gap-1 transition-all ${
                billingCycle === 'annual'
                  ? 'bg-surface-container-lowest text-primary shadow-sm'
                  : 'text-on-surface-variant'
              }`}
              onClick={() => setBillingCycle('annual')}
              type="button"
            >
              <span>Annual</span>
              <span className="px-1.5 py-0.2 bg-[#ecfdf5] text-[#065f46] rounded-full text-[10px] font-semibold">
                Save 20%
              </span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-gutter items-stretch">
          {/* Free Plan */}
          <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col justify-between">
            <div>
              <span className="font-headline-sm text-headline-sm text-on-surface">Free Plan</span>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                For small teams getting started.
              </p>
              <div className="my-space-md">
                <span className="font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface font-bold">
                  $0
                </span>
                <span className="font-body-md text-body-md text-outline">/ month</span>
              </div>
              <ul className="flex flex-col gap-space-xs font-body-md text-body-md text-on-surface mb-space-lg">
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Basic project management
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Task tracking
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Issue tracking
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Basic dashboard
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Up to 5 team members
                </li>
              </ul>
            </div>
            <Link
              to="/register"
              className="w-full py-2.5 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md text-center hover:bg-surface-container-highest transition-colors"
            >
              Get Started Free
            </Link>
          </div>

          {/* Pro Plan (Featured) */}
          <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-xl flex flex-col justify-between relative transform lg:-translate-y-2">
            <div className="absolute -top-3 left-1/2 -translate-x-1/2 px-space-md py-0.5 rounded-full bg-primary text-on-primary font-label-xs text-label-xs uppercase font-semibold tracking-wider">
              Most Popular
            </div>
            <div>
              <span className="font-headline-sm text-headline-sm text-primary">Pro Plan</span>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                For growing teams that need more visibility and control.
              </p>
              <div className="my-space-md">
                <span className="font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface font-bold">
                  {billingCycle === 'annual' ? '$9.60' : '$12'}
                </span>
                <span className="font-body-md text-body-md text-outline">/ user / month</span>
              </div>
              <ul className="flex flex-col gap-space-xs font-body-md text-body-md text-on-surface mb-space-lg">
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-primary">check_circle</span>
                  <strong>Everything in Free</strong>
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Advanced task management
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Real-time notifications
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Analytics &amp; reports
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Increased team capacity (Up to 50)
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Priority response SLA
                </li>
              </ul>
            </div>
            <Link
              to="/register"
              className="w-full py-2.5 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md text-center hover:bg-primary shadow transition-colors"
            >
              Choose Pro
            </Link>
          </div>

          {/* Enterprise Plan */}
          <div className="bg-surface-container-lowest p-space-lg rounded-xl shadow-sm flex flex-col justify-between">
            <div>
              <span className="font-headline-sm text-headline-sm text-on-surface">Enterprise Plan</span>
              <p className="font-body-sm text-body-sm text-on-surface-variant mt-1">
                For organizations managing multiple teams and complex workflows.
              </p>
              <div className="my-space-md">
                <span className="font-display-lg text-display-lg-mobile md:text-display-lg text-on-surface font-bold">
                  Custom
                </span>
                <span className="font-body-md text-body-md text-outline">/ annual</span>
              </div>
              <ul className="flex flex-col gap-space-xs font-body-md text-body-md text-on-surface mb-space-lg">
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-primary">check_circle</span>
                  <strong>Everything in Pro</strong>
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Advanced access controls &amp; SAML SSO
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Dedicated onboarding &amp; training
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  Custom integrations &amp; webhooks
                </li>
                <li className="flex items-center gap-space-xs">
                  <span className="material-symbols-outlined text-[18px] text-[#10b981]">check</span>
                  99.99% SLA &amp; 24/7 dedicated support
                </li>
              </ul>
            </div>
            <a
              href="#faq"
              className="w-full py-2.5 rounded-lg bg-surface-container text-on-surface font-label-md text-label-md text-center hover:bg-surface-container-highest transition-colors"
            >
              Contact Sales
            </a>
          </div>
        </div>

        <p className="text-center font-body-sm text-body-sm text-outline mt-space-md">
          *Proposed placeholder pricing subject to final product launch specifications.
        </p>
      </div>
    </section>
  );
}
