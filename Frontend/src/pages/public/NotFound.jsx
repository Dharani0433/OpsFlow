import React from 'react';
import { Link } from 'react-router-dom';
import Logo from '../../components/common/Logo';
import Icon from '../../components/common/Icon';

export default function NotFound() {
  return (
    <div className="min-h-screen flex flex-col items-center justify-center p-6 bg-surface text-on-surface">
      <div className="w-full max-w-md mx-auto flex flex-col items-center text-center gap-4">
        <Logo size="lg" to="/" />

        <div className="w-16 h-16 rounded-full bg-error-container text-on-error-container flex items-center justify-center mt-4">
          <Icon name="error" size={32} />
        </div>

        <h1 className="font-headline-xl text-3xl font-bold text-on-surface">404 - Page Not Found</h1>
        <p className="font-body-md text-on-surface-variant">
          The page you are looking for does not exist or has been moved.
        </p>

        <Link
          to="/"
          className="inline-flex items-center gap-2 mt-2 px-6 py-2.5 rounded-lg bg-primary-container text-on-primary font-label-md hover:bg-primary shadow-sm transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <Icon name="arrow_back" size={18} />
          <span>Back to Home</span>
        </Link>
      </div>
    </div>
  );
}
