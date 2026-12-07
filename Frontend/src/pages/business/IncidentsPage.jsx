import React, { useCallback, useEffect, useState } from 'react';
import AppShell from '../../layouts/AppShell';
import { useWorkspace, WORKSPACE_ROLES } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionCard,
  StatCard,
} from '../../components/business/StatePanels';
import { PriorityBadge } from '../../components/business/StatusBadges';

const INCIDENT_STATUS_OPTIONS = ['OPEN', 'INVESTIGATING', 'MITIGATED', 'RESOLVED'];
const PRIORITY_OPTIONS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

const ALLOWED_INCIDENT_TRANSITIONS = {
  OPEN: ['OPEN', 'INVESTIGATING', 'MITIGATED', 'RESOLVED'],
  INVESTIGATING: ['INVESTIGATING', 'OPEN', 'MITIGATED', 'RESOLVED'],
  MITIGATED: ['MITIGATED', 'INVESTIGATING', 'RESOLVED'],
  RESOLVED: ['RESOLVED', 'OPEN', 'INVESTIGATING'],
};

function formatApiError(err, fallback) {
  if (Array.isArray(err?.errors) && err.errors.length > 0 && err.errors[0]?.message) {
    return err.errors[0].message;
  }
  return err?.message || fallback;
}

const INCIDENT_STATUS_STYLES = {
  OPEN: 'bg-rose-50 text-rose-700 border-rose-200',
  INVESTIGATING: 'bg-amber-50 text-amber-700 border-amber-200',
  MITIGATED: 'bg-blue-50 text-blue-700 border-blue-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
};

export default function IncidentsPage() {
  const { organizationId, role, membership } = useWorkspace();
  const canAssignCommander = role !== WORKSPACE_ROLES.DEVELOPER;

  const [incidents, setIncidents] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 0 });
  const [projects, setProjects] = useState([]);
  const [members, setMembers] = useState([]);

  // Filters
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Declare incident modal
  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createProjectId, setCreateProjectId] = useState('');
  const [createPriority, setCreatePriority] = useState('HIGH');
  const [createCommanderId, setCreateCommanderId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);

  // Selected incident update modal
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStatus, setEditStatus] = useState('OPEN');
  const [editPriority, setEditPriority] = useState('HIGH');
  const [editCommanderId, setEditCommanderId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState(null);

  const loadReferenceData = useCallback(async () => {
    if (!organizationId) return;
    try {
      const [projRes, memRes] = await Promise.all([
        authApi.projects.list(organizationId, { limit: 50 }),
        canAssignCommander
          ? authApi.projects.eligibleMembers(organizationId)
          : Promise.resolve({ data: { items: [] } }),
      ]);
      setProjects(projRes?.data?.items || []);
      setMembers(memRes?.data?.items || []);
    } catch {
      // Non-fatal: incident listing still renders cleanly.
    }
  }, [organizationId, canAssignCommander]);

  const loadIncidents = useCallback(
    async (page = 1) => {
      if (!organizationId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await authApi.incidents.list(organizationId, {
          search: search.trim() || undefined,
          status: statusFilter || undefined,
          priority: priorityFilter || undefined,
          projectId: projectFilter || undefined,
          page,
          limit: 25,
        });
        setIncidents(res?.data?.items || []);
        setPagination(res?.data?.pagination || { page: 1, limit: 25, total: 0, totalPages: 0 });
      } catch (err) {
        setError(err?.message || 'Unable to load incidents.');
      } finally {
        setLoading(false);
      }
    },
    [organizationId, search, statusFilter, priorityFilter, projectFilter]
  );

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    loadIncidents(1);
  }, [loadIncidents]);

  const handleCreateIncident = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      await authApi.incidents.create(organizationId, {
        title: createTitle.trim(),
        description: createDescription.trim() || undefined,
        projectId: createProjectId || undefined,
        priority: createPriority,
        commanderMembershipId: createCommanderId || undefined,
      });
      setShowCreate(false);
      setCreateTitle('');
      setCreateDescription('');
      setCreateProjectId('');
      setCreatePriority('HIGH');
      setCreateCommanderId('');
      await loadIncidents(1);
    } catch (err) {
      setCreateError(formatApiError(err, 'Unable to declare incident.'));
    } finally {
      setCreating(false);
    }
  };

  const openIncidentEditor = (inc) => {
    setSelectedIncident(inc);
    setEditTitle(inc.title);
    setEditDescription(inc.description || '');
    setEditStatus(inc.status);
    setEditPriority(inc.priority);
    setEditCommanderId(inc.commander?.membershipId || '');
    setEditError(null);
  };

  const handleSaveIncident = async (e) => {
    e.preventDefault();
    if (!selectedIncident) return;

    const payload = {};
    if (editTitle.trim() !== selectedIncident.title) payload.title = editTitle.trim();
    if ((editDescription.trim() || null) !== (selectedIncident.description || null)) {
      payload.description = editDescription.trim() || null;
    }
    if (editStatus !== selectedIncident.status) payload.status = editStatus;
    if (editPriority !== selectedIncident.priority) payload.priority = editPriority;
    const origCommander = selectedIncident.commander?.membershipId || '';
    if (editCommanderId !== origCommander) {
      payload.commanderMembershipId = editCommanderId || null;
    }

    if (Object.keys(payload).length === 0) {
      setSelectedIncident(null);
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      await authApi.incidents.update(organizationId, selectedIncident.id, payload);
      setSelectedIncident(null);
      await loadIncidents(pagination.page);
    } catch (err) {
      setEditError(formatApiError(err, 'Unable to update incident.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const activeCount = incidents.filter((i) => i.status !== 'RESOLVED').length;
  const mitigatedCount = incidents.filter((i) => i.status === 'MITIGATED').length;

  return (
    <AppShell breadcrumbs={[{ label: 'Incidents' }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Incident Management</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Coordinate operational responses, assign commanders, and transition incidents through mitigation and resolution.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreate(true);
            }}
            className="px-4 py-2 rounded-lg bg-rose-600 text-white text-sm font-semibold hover:bg-rose-700 self-start sm:self-auto"
          >
            Declare Incident
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            label="Tracked Incidents"
            value={pagination.total}
            subtitle="Scoped to your authorized workspace access"
            icon="warning"
            accent="indigo"
          />
          <StatCard
            label="Unresolved On Page"
            value={activeCount}
            subtitle="Open, Investigating, or Mitigated"
            icon="crisis_alert"
            accent="rose"
          />
          <StatCard
            label="Mitigated (On Page)"
            value={mitigatedCount}
            subtitle="Awaiting final verification & resolution"
            icon="shield"
            accent="amber"
          />
        </div>

        <SectionCard title="Incident Log" subtitle="Filter by project, lifecycle stage, severity, or keyword">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search incident title..."
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#4F46E5] focus:outline-none"
            />
            <select
              value={projectFilter}
              onChange={(e) => setProjectFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">All Authorized Projects</option>
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.code} — {p.name}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">All Statuses</option>
              {INCIDENT_STATUS_OPTIONS.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
            <select
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
            >
              <option value="">All Severities</option>
              {PRIORITY_OPTIONS.map((pr) => (
                <option key={pr} value={pr}>
                  {pr}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <LoadingState message="Loading incidents..." />
          ) : error ? (
            <ErrorState message={error} onRetry={() => loadIncidents(pagination.page)} />
          ) : incidents.length === 0 ? (
            <EmptyState
              icon="verified_user"
              title="No incidents found"
              description="No operational incidents match the active filters."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Incident</th>
                    <th className="py-2.5 px-3 font-semibold">Project</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Severity</th>
                    <th className="py-2.5 px-3 font-semibold">Commander</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {incidents.map((inc) => (
                    <tr key={inc.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">{inc.title}</p>
                        <p className="text-xs text-slate-500">
                          Declared by {inc.reporter?.fullName || 'Team Member'} ·{' '}
                          {new Date(inc.createdAt).toLocaleDateString()}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        {inc.project ? inc.project.code : 'Organization'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                            INCIDENT_STATUS_STYLES[inc.status] || 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {inc.status}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <PriorityBadge priority={inc.priority} />
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        {inc.commander?.fullName || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        {canAssignCommander || inc.commander?.membershipId === membership?.id ? (
                          <button
                            type="button"
                            onClick={() => openIncidentEditor(inc)}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-100"
                          >
                            Manage
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">Read-only</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {pagination.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between text-xs text-slate-600">
              <span>
                Page {pagination.page} of {pagination.totalPages}
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={pagination.page <= 1}
                  onClick={() => loadIncidents(pagination.page - 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => loadIncidents(pagination.page + 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </SectionCard>

        {/* Declare Incident Modal */}
        {showCreate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-slate-900">Declare Operational Incident</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
              <form onSubmit={handleCreateIncident} className="flex flex-col gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={200}
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder="Concise incident headline"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Impact &amp; Details
                  </label>
                  <textarea
                    rows={3}
                    maxLength={4000}
                    value={createDescription}
                    onChange={(e) => setCreateDescription(e.target.value)}
                    placeholder="Affected systems, symptoms, and initial mitigation actions..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Project (optional)
                    </label>
                    <select
                      value={createProjectId}
                      onChange={(e) => setCreateProjectId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="">Organization-wide</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Severity</label>
                    <select
                      value={createPriority}
                      onChange={(e) => setCreatePriority(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {PRIORITY_OPTIONS.map((pr) => (
                        <option key={pr} value={pr}>
                          {pr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {canAssignCommander && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Incident Commander (optional)
                    </label>
                    <select
                      value={createCommanderId}
                      onChange={(e) => setCreateCommanderId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="">Unassigned</option>
                      {members.map((m) => (
                        <option key={m.membershipId || m.id} value={m.membershipId || m.id}>
                          {m.user?.fullName || m.fullName} ({m.role})
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {createError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    {createError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setShowCreate(false)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creating}
                    className="px-4 py-2 rounded-lg bg-rose-600 text-white text-xs font-semibold hover:bg-rose-700 disabled:opacity-60"
                  >
                    {creating ? 'Declaring...' : 'Declare Incident'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Update Incident Modal */}
        {selectedIncident && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Manage Incident</h2>
                  <p className="text-xs text-slate-500">
                    {selectedIncident.project ? `${selectedIncident.project.code} · ` : ''}
                    Declared by {selectedIncident.reporter?.fullName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIncident(null)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
              <form onSubmit={handleSaveIncident} className="flex flex-col gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={200}
                    value={editTitle}
                    onChange={(e) => setEditTitle(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Response Notes
                  </label>
                  <textarea
                    rows={3}
                    maxLength={4000}
                    value={editDescription}
                    onChange={(e) => setEditDescription(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Lifecycle Stage
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {(ALLOWED_INCIDENT_TRANSITIONS[selectedIncident.status] || INCIDENT_STATUS_OPTIONS).map(
                        (st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        )
                      )}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Severity</label>
                    <select
                      value={editPriority}
                      onChange={(e) => setEditPriority(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {PRIORITY_OPTIONS.map((pr) => (
                        <option key={pr} value={pr}>
                          {pr}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                {canAssignCommander ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Incident Commander
                    </label>
                    <select
                      value={editCommanderId}
                      onChange={(e) => setEditCommanderId(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="">Unassigned</option>
                      {members.map((m) => (
                        <option key={m.membershipId || m.id} value={m.membershipId || m.id}>
                          {m.user?.fullName || m.fullName} ({m.role})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="text-xs text-slate-600">
                    <span className="font-semibold text-slate-700">Commander:</span>{' '}
                    {selectedIncident.commander?.fullName || 'Unassigned'}
                  </div>
                )}

                {editError && (
                  <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                    {editError}
                  </div>
                )}

                <div className="flex justify-end gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => setSelectedIncident(null)}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {savingEdit ? 'Saving...' : 'Save Changes'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
