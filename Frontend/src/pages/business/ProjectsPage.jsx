import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import AppShell from '../../layouts/AppShell';
import { useWorkspace, WORKSPACE_ROLES } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import { LoadingState, ErrorState, EmptyState } from '../../components/business/StatePanels';
import { ProjectStatusBadge, ProgressBar } from '../../components/business/StatusBadges';

export default function ProjectsPage() {
  const { organizationId, role } = useWorkspace();
  const canCreateProject =
    role === WORKSPACE_ROLES.OWNER || role === WORKSPACE_ROLES.PROJECT_MANAGER;

  const [projects, setProjects] = useState([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [form, setForm] = useState({
    name: '',
    code: '',
    description: '',
    status: 'PLANNED',
    startDate: '',
    dueDate: '',
  });

  const loadProjects = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authApi.projects.list(organizationId, {
        search: search.trim(),
        status: statusFilter,
        includeArchived: includeArchived ? 'true' : 'false',
      });
      setProjects(res?.data?.items || []);
    } catch (err) {
      setError(err?.message || 'Unable to load projects.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, search, statusFilter, includeArchived]);

  useEffect(() => {
    loadProjects();
  }, [loadProjects]);

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      await authApi.projects.create(organizationId, {
        name: form.name.trim(),
        code: form.code.trim().toUpperCase(),
        description: form.description.trim() || null,
        status: form.status,
        startDate: form.startDate ? new Date(`${form.startDate}T00:00:00.000Z`).toISOString() : null,
        dueDate: form.dueDate ? new Date(`${form.dueDate}T23:59:59.000Z`).toISOString() : null,
      });
      setShowCreateModal(false);
      setForm({ name: '', code: '', description: '', status: 'PLANNED', startDate: '', dueDate: '' });
      await loadProjects();
    } catch (err) {
      setCreateError(err?.errors?.[0]?.message || err?.message || 'Unable to create project.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <AppShell breadcrumbs={[{ label: 'Projects' }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Projects</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Authorized initiatives with live completion calculated from actual project tasks.
            </p>
          </div>
          {canCreateProject && (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 transition-colors"
            >
              <span className="material-symbols-outlined text-lg">add</span>
              New Project
            </button>
          )}
        </div>

        {/* Filters */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row gap-3 items-stretch sm:items-center">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by project name or code..."
            className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-[#4F46E5]"
          >
            <option value="">All active statuses</option>
            <option value="PLANNED">Planned</option>
            <option value="ACTIVE">Active</option>
            <option value="ON_HOLD">On Hold</option>
            <option value="COMPLETED">Completed</option>
            <option value="ARCHIVED">Archived</option>
          </select>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => setIncludeArchived(e.target.checked)}
              className="rounded border-slate-300 text-[#4F46E5]"
            />
            Include archived
          </label>
        </div>

        {loading ? (
          <LoadingState message="Loading projects..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadProjects} />
        ) : projects.length === 0 ? (
          <EmptyState
            icon="folder_open"
            title="No matching projects found"
            description={
              canCreateProject
                ? 'Create your first project or adjust your search filters.'
                : 'No projects are assigned to your membership yet.'
            }
          />
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {projects.map((proj) => (
              <Link
                key={proj.id}
                to={`/projects/${proj.id}`}
                className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm hover:border-[#4F46E5] transition-colors flex flex-col justify-between gap-4"
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-mono font-semibold text-[#4F46E5] bg-indigo-50 px-2 py-0.5 rounded">
                      {proj.code}
                    </span>
                    <ProjectStatusBadge status={proj.status} />
                  </div>
                  <h2 className="text-base font-bold text-slate-900 mt-2.5">{proj.name}</h2>
                  {proj.description && (
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2">{proj.description}</p>
                  )}
                </div>

                <div className="flex flex-col gap-3">
                  <ProgressBar
                    percent={proj.progress.progressPercent}
                    label={`${proj.progress.completedTasks}/${proj.progress.totalTasks} tasks`}
                  />
                  <div className="flex items-center justify-between text-xs text-slate-500 pt-2 border-t border-slate-100">
                    <span>{proj.memberCount} members</span>
                    <span>
                      {proj.dueDate ? `Due ${new Date(proj.dueDate).toLocaleDateString()}` : 'No due date'}
                    </span>
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {/* Create Project Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">Create Project</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {createError && (
              <div className="mb-4 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateSubmit} className="flex flex-col gap-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Project Name *</label>
                  <input
                    type="text"
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Enterprise Reliability"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Code *</label>
                  <input
                    type="text"
                    required
                    value={form.code}
                    onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })}
                    placeholder="OPS-1"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm uppercase font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Initial Status</label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="PLANNED">Planned</option>
                    <option value="ACTIVE">Active</option>
                    <option value="ON_HOLD">On Hold</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Start Date</label>
                  <input
                    type="date"
                    value={form.startDate}
                    onChange={(e) => setForm({ ...form, startDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={form.dueDate}
                    onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60"
                >
                  {creating ? 'Creating...' : 'Create Project'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
