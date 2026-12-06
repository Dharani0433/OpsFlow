import React from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../../layouts/AppShell';
import { EmptyState } from '../../components/business/StatePanels';

/**
 * Clean integration placeholder for modules owned by Developer B
 * (Team Management, Issues, Incidents, Notifications).
 */
export default function ModulePlaceholderPage({ title, icon = 'extension', description }) {
  return (
    <AppShell breadcrumbs={[{ label: title }]}>
      <EmptyState
        icon={icon}
        title={`${title} — Developer B Integration Module`}
        description={
          description ||
          `The ${title} module is owned by Developer B and connects directly to the shared PostgreSQL tables created in this sprint.`
        }
        action={
          <Link
            to="/dashboard"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
          >
            Back to Dashboard
          </Link>
        }
      />
    </AppShell>
  );
}
