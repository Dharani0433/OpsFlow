import React, { useState } from 'react';
import { Link } from 'react-router-dom';

export default function Navbar() {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 w-full bg-surface-container-lowest/90 backdrop-blur-md shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
      <div className="h-16 max-w-7xl mx-auto px-margin flex items-center justify-between gap-space-md">
        {/* Logo */}
        <Link to="/" className="flex items-center gap-space-sm">
          <img
            alt="OpsFlow Logo"
            className="h-8 w-auto object-contain"
            src="/logo.png"
          />
          <span className="font-headline-md text-headline-md text-on-surface">
            OpsFlow
          </span>
        </Link>

        {/* Desktop Navigation */}
        <nav className="hidden md:flex items-center gap-space-lg">
          <a
            className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors"
            href="/#features"
          >
            Features
          </a>
          <a
            className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors"
            href="/#preview"
          >
            Solutions
          </a>
          <a
            className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors"
            href="/#how-it-works"
          >
            About Us
          </a>
          <a
            className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors"
            href="/#pricing"
          >
            Pricing
          </a>
          <a
            className="font-label-md text-label-md text-on-surface-variant hover:text-primary transition-colors"
            href="/#faq"
          >
            FAQ
          </a>
        </nav>

        {/* Action CTAs */}
        <div className="flex items-center gap-space-sm">
          <Link
            to="/login"
            className="hidden sm:inline-flex items-center px-space-md py-space-xs font-label-md text-label-md text-on-surface-variant hover:text-on-surface transition-colors"
          >
            Login
          </Link>
          <a
            href="/#pricing"
            className="inline-flex items-center justify-center px-space-lg py-space-xs rounded-full bg-primary-container text-on-primary font-label-md text-label-md hover:bg-primary transition-colors shadow-sm"
          >
            Get Started Free
          </a>
          <div className="w-8 h-8 rounded-full bg-primary flex items-center justify-center">
            <span className="material-symbols-outlined text-on-primary text-[18px]">
              person
            </span>
          </div>
          {/* Mobile menu trigger */}
          <button
            aria-label="Toggle Mobile Menu"
            className="md:hidden p-space-xs rounded-lg text-on-surface-variant hover:text-on-surface hover:bg-surface-container transition-colors"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            type="button"
          >
            <span className="material-symbols-outlined text-[24px]">
              {mobileMenuOpen ? 'close' : 'menu'}
            </span>
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden bg-surface-container-lowest px-margin py-space-md shadow-[0_4px_12px_rgba(0,0,0,0.06)]">
          <nav className="flex flex-col gap-space-sm">
            <a
              className="py-space-xs font-label-md text-label-md text-on-surface-variant hover:text-primary"
              href="/#features"
              onClick={() => setMobileMenuOpen(false)}
            >
              Features
            </a>
            <a
              className="py-space-xs font-label-md text-label-md text-on-surface-variant hover:text-primary"
              href="/#preview"
              onClick={() => setMobileMenuOpen(false)}
            >
              Solutions
            </a>
            <a
              className="py-space-xs font-label-md text-label-md text-on-surface-variant hover:text-primary"
              href="/#how-it-works"
              onClick={() => setMobileMenuOpen(false)}
            >
              About Us
            </a>
            <a
              className="py-space-xs font-label-md text-label-md text-on-surface-variant hover:text-primary"
              href="/#pricing"
              onClick={() => setMobileMenuOpen(false)}
            >
              Pricing
            </a>
            <a
              className="py-space-xs font-label-md text-label-md text-on-surface-variant hover:text-primary"
              href="/#faq"
              onClick={() => setMobileMenuOpen(false)}
            >
              FAQ
            </a>
            <div className="pt-space-sm mt-space-xs flex flex-col gap-space-sm border-t border-surface-container">
              <Link
                to="/login"
                className="font-label-md text-label-md text-on-surface-variant py-space-xs"
                onClick={() => setMobileMenuOpen(false)}
              >
                Login
              </Link>
            </div>
          </nav>
        </div>
      )}
    </header>
  );
}
