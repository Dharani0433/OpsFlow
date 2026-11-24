import React, { useState } from 'react';
import { Link } from 'react-router-dom';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('CEO / Super Admin');

  const handleSubmit = (e) => {
    e.preventDefault();
    alert(`OpsFlow Authentication preview for [${role}]: ${email}`);
  };

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-margin py-space-xl">
      <div className="w-full max-w-md bg-surface-container-lowest p-space-xl rounded-2xl shadow-xl border border-surface-container-high/40">
        <div className="flex flex-col items-center text-center gap-space-xs mb-space-lg">
          <Link to="/" className="flex items-center gap-space-sm mb-space-xs">
            <img alt="OpsFlow Logo" className="h-9 w-auto object-contain" src="/logo.png" />
            <span className="font-headline-md text-headline-md text-on-surface">OpsFlow</span>
          </Link>
          <h2 className="font-headline-xl text-headline-xl text-on-surface">Welcome back</h2>
          <p className="font-body-md text-body-md text-on-surface-variant">
            Enter your credentials to access your workspace
          </p>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-space-md">
          <div>
            <label className="block font-label-sm text-label-sm text-on-surface mb-1 font-medium">
              Work Email
            </label>
            <input
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="alex@company.com"
              className="w-full px-space-md py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/60 text-on-surface focus:outline-none focus:border-primary text-body-md transition-colors"
            />
          </div>

          <div>
            <label className="block font-label-sm text-label-sm text-on-surface mb-1 font-medium">
              Password
            </label>
            <input
              type="password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full px-space-md py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/60 text-on-surface focus:outline-none focus:border-primary text-body-md transition-colors"
            />
          </div>

          <div>
            <label className="block font-label-sm text-label-sm text-on-surface mb-1 font-medium">
              Role Simulation (For Testing Architecture)
            </label>
            <select
              value={role}
              onChange={(e) => setRole(e.target.value)}
              className="w-full px-space-md py-2.5 rounded-lg bg-surface-container-low border border-outline-variant/60 text-on-surface focus:outline-none focus:border-primary text-body-md transition-colors"
            >
              <option value="CEO / Super Admin">CEO / Super Admin</option>
              <option value="Project Manager">Project Manager</option>
              <option value="Team Lead">Team Lead</option>
              <option value="Developer">Developer</option>
              <option value="QA Engineer">QA Engineer</option>
            </select>
          </div>

          <div className="flex items-center justify-between text-label-xs font-label-xs">
            <label className="flex items-center gap-1.5 cursor-pointer text-on-surface-variant">
              <input type="checkbox" className="rounded text-primary focus:ring-0" />
              <span>Remember me</span>
            </label>
            <a href="#" className="text-primary hover:underline">
              Forgot password?
            </a>
          </div>

          <button
            type="submit"
            className="w-full py-3 rounded-lg bg-primary-container text-on-primary font-label-md text-label-md hover:bg-primary shadow-sm hover:shadow transition-all"
          >
            Sign In to OpsFlow
          </button>
        </form>

        <div className="mt-space-lg pt-space-md border-t border-surface-container text-center">
          <p className="font-body-sm text-body-sm text-on-surface-variant">
            Don't have an enterprise account?{' '}
            <Link to="/#pricing" className="text-primary font-medium hover:underline">
              Start Free Trial
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
