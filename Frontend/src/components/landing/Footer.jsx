import React from 'react';
import { Link } from 'react-router-dom';

export default function Footer() {
  return (
    <footer className="w-full bg-inverse-surface text-inverse-on-surface">
      <div className="max-w-7xl mx-auto px-margin pt-space-xl pb-space-lg">
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-gutter lg:gap-space-xl">
          {/* Logo & Info */}
          <div className="lg:col-span-2 flex flex-col gap-space-md">
            <div className="flex items-center gap-space-sm">
              <img
                alt="OpsFlow Logo"
                className="h-8 w-auto object-contain"
                src="/logo.png"
              />
              <span className="font-headline-md text-headline-md text-inverse-on-surface">
                OpsFlow
              </span>
            </div>
            <p className="font-body-md text-body-md text-outline-variant max-w-sm">
              Your work, connected. Manage projects, coordinate teams and keep everything moving with OpsFlow.
            </p>
          </div>

          {/* Column 1: Product */}
          <div className="flex flex-col gap-space-sm">
            <span className="font-label-md text-label-md text-inverse-on-surface font-semibold">
              Product
            </span>
            <ul className="flex flex-col gap-space-xs">
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#features">
                  Features
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#preview">
                  Solutions
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#pricing">
                  Pricing
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <Link className="text-outline-variant hover:text-inverse-on-surface transition-colors" to="/login">
                  Login
                </Link>
              </li>
            </ul>
          </div>

          {/* Column 2: Company */}
          <div className="flex flex-col gap-space-sm">
            <span className="font-label-md text-label-md text-inverse-on-surface font-semibold">
              Company
            </span>
            <ul className="flex flex-col gap-space-xs">
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#how-it-works">
                  About Us
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#faq">
                  Contact
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#faq">
                  Careers
                </a>
              </li>
            </ul>
          </div>

          {/* Column 3: Resources */}
          <div className="flex flex-col gap-space-sm">
            <span className="font-label-md text-label-md text-inverse-on-surface font-semibold">
              Resources
            </span>
            <ul className="flex flex-col gap-space-xs">
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#faq">
                  Help Center
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#faq">
                  Documentation
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="/#faq">
                  FAQ
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="#">
                  Privacy Policy
                </a>
              </li>
              <li className="font-body-md text-body-md">
                <a className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="#">
                  Terms of Service
                </a>
              </li>
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-space-xl pt-space-md flex flex-col sm:flex-row items-center justify-between gap-space-md text-outline-variant border-t border-surface-container-high/10">
          <p className="font-body-sm text-body-sm">© 2026 OpsFlow. All rights reserved.</p>
          <div className="flex items-center gap-space-md">
            <a aria-label="Global Community" className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="#">
              <span className="material-symbols-outlined text-[20px]">public</span>
            </a>
            <a aria-label="Discussions" className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="#">
              <span className="material-symbols-outlined text-[20px]">forum</span>
            </a>
            <a aria-label="Share" className="text-outline-variant hover:text-inverse-on-surface transition-colors" href="#">
              <span className="material-symbols-outlined text-[20px]">share</span>
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
