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

const ISSUE_STATUS_OPTIONS = ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'];
const PRIORITY_OPTIONS = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];

const ALLOWED_ISSUE_TRANSITIONS = {
  OPEN: ['OPEN', 'IN_PROGRESS', 'RESOLVED', 'CLOSED'],
  IN_PROGRESS: ['IN_PROGRESS', 'OPEN', 'RESOLVED', 'CLOSED'],
  RESOLVED: ['RESOLVED', 'OPEN', 'IN_PROGRESS', 'CLOSED'],
  CLOSED: ['CLOSED', 'OPEN', 'IN_PROGRESS'],
};

function formatApiError(err, fallback) {
  if (Array.isArray(err?.errors) && err.errors.length > 0 && err.errors[0]?.message) {
    return err.errors[0].message;
  }
  return err?.message || fallback;
}

const ISSUE_STATUS_STYLES = {
  OPEN: 'bg-rose-50 text-rose-700 border-rose-200',
  IN_PROGRESS: 'bg-blue-50 text-blue-700 border-blue-200',
  RESOLVED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  CLOSED: 'bg-slate-100 text-slate-600 border-slate-200',
};

export default function IssuesPage() {
  const { organizationId, role } = useWorkspace();
  const canAssign = role !== WORKSPACE_ROLES.DEVELOPER;

  const [issues, setIssues] = useState([]);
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

  // Create issue modal
  const [showCreate, setShowCreate] = useState(false);
  const [createTitle, setCreateTitle] = useState('');
  const [createDescription, setCreateDescription] = useState('');
  const [createProjectId, setCreateProjectId] = useState('');
  const [createPriority, setCreatePriority] = useState('MEDIUM');
  const [createAssigneeId, setCreateAssigneeId] = useState('');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);

  // Selected issue modal
  const [selectedIssue, setSelectedIssue] = useState(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDescription, setEditDescription] = useState('');
  const [editStatus, setEditStatus] = useState('OPEN');
  const [editPriority, setEditPriority] = useState('MEDIUM');
  const [editAssigneeId, setEditAssigneeId] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState(null);

  const loadReferenceData = useCallback(async () => {
    if (!organizationId) return;
    try {
      const [projRes, memRes] = await Promise.all([
        authApi.projects.list(organizationId, { limit: 50 }),
        canAssign
          ? authApi.projects.eligibleMembers(organizationId)
          : Promise.resolve({ data: { items: [] } }),
      ]);
      setProjects(projRes?.data?.items || []);
      setMembers(memRes?.data?.items || []);
    } catch {
      // Non-fatal: issue listing can still function without reference dropdowns.
    }
  }, [organizationId, canAssign]);

  const loadIssues = useCallback(
    async (page = 1) => {
      if (!organizationId) return;
      setLoading(true);
      setError(null);
      try {
        const res = await authApi.issues.list(organizationId, {
          search: search.trim() || undefined,
          status: statusFilter || undefined,
          priority: priorityFilter || undefined,
          projectId: projectFilter || undefined,
          page,
          limit: 25,
        });
        setIssues(res?.data?.items || []);
        setPagination(res?.data?.pagination || { page: 1, limit: 25, total: 0, totalPages: 0 });
      } catch (err) {
        setError(err?.message || 'Unable to load issues.');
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
    loadIssues(1);
  }, [loadIssues]);

  const handleCreateIssue = async (e) => {
    e.preventDefault();
    setCreating(true);
    setCreateError(null);
    try {
      await authApi.issues.create(organizationId, {
        title: createTitle.trim(),
        description: createDescription.trim() || undefined,
        projectId: createProjectId || undefined,
        priority: createPriority,
        assigneeMembershipId: createAssigneeId || undefined,
      });
      setShowCreate(false);
      setCreateTitle('');
      setCreateDescription('');
      setCreateProjectId('');
      setCreatePriority('MEDIUM');
      setCreateAssigneeId('');
      await loadIssues(1);
    } catch (err) {
      setCreateError(formatApiError(err, 'Unable to create issue.'));
    } finally {
      setCreating(false);
    }
  };

  const openIssueEditor = (issue) => {
    setSelectedIssue(issue);
    setEditTitle(issue.title);
    setEditDescription(issue.description || '');
    setEditStatus(issue.status);
    setEditPriority(issue.priority);
    setEditAssigneeId(issue.assignee?.membershipId || '');
    setEditError(null);
  };

  const handleSaveIssue = async (e) => {
    e.preventDefault();
    if (!selectedIssue) return;

    const payload = {};
    if (editTitle.trim() !== selectedIssue.title) payload.title = editTitle.trim();
    if ((editDescription.trim() || null) !== (selectedIssue.description || null)) {
      payload.description = editDescription.trim() || null;
    }
    if (editStatus !== selectedIssue.status) payload.status = editStatus;
    if (editPriority !== selectedIssue.priority) payload.priority = editPriority;
    const origAssignee = selectedIssue.assignee?.membershipId || '';
    if (editAssigneeId !== origAssignee) {
      payload.assigneeMembershipId = editAssigneeId || null;
    }

    if (Object.keys(payload).length === 0) {
      setSelectedIssue(null);
      return;
    }

    setSavingEdit(true);
    setEditError(null);
    try {
      await authApi.issues.update(organizationId, selectedIssue.id, payload);
      setSelectedIssue(null);
      await loadIssues(pagination.page);
    } catch (err) {
      setEditError(formatApiError(err, 'Unable to update issue.'));
    } finally {
      setSavingEdit(false);
    }
  };

  const openCount = issues.filter((i) => i.status === 'OPEN' || i.status === 'IN_PROGRESS').length;
  const criticalCount = issues.filter((i) => i.priority === 'CRITICAL' && i.status !== 'CLOSED').length;

  return (
    <AppShell breadcrumbs={[{ label: 'Issues & Bugs' }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Issues &amp; Bug Tracking</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Report bugs, assign engineers, and track resolution lifecycles across authorized projects.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setCreateError(null);
              setShowCreate(true);
            }}
            className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 self-start sm:self-auto"
          >
            Report Issue
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            label="Matching Issues"
            value={pagination.total}
            subtitle="Scoped to your authorized workspace access"
            icon="bug_report"
            accent="indigo"
          />
          <StatCard
            label="Active On Page"
            value={openCount}
            subtitle="Open or In Progress"
            icon="pending_actions"
            accent="amber"
          />
          <StatCard
            label="Critical Unclosed (On Page)"
            value={criticalCount}
            subtitle="Immediate engineering attention"
            icon="priority_high"
            accent="rose"
          />
        </div>

        <SectionCard title="Issue Queue" subtitle="Filter by project, status, priority, or keyword">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search issue title..."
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
              {ISSUE_STATUS_OPTIONS.map((st) => (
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
              <option value="">All Priorities</option>
              {PRIORITY_OPTIONS.map((pr) => (
                <option key={pr} value={pr}>
                  {pr}
                </option>
              ))}
            </select>
          </div>

          {loading ? (
            <LoadingState message="Loading workspace issues..." />
          ) : error ? (
            <ErrorState message={error} onRetry={() => loadIssues(pagination.page)} />
          ) : issues.length === 0 ? (
            <EmptyState
              icon="check_circle"
              title="No issues found"
              description="No bug reports match the active filters."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Issue</th>
                    <th className="py-2.5 px-3 font-semibold">Project</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Priority</th>
                    <th className="py-2.5 px-3 font-semibold">Assignee</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {issues.map((issue) => (
                    <tr key={issue.id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <p className="font-medium text-slate-900">{issue.title}</p>
                        <p className="text-xs text-slate-500">
                          Reported by {issue.reporter?.fullName || 'Team Member'} ·{' '}
                          {new Date(issue.createdAt).toLocaleDateString()}
                        </p>
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        {issue.project ? `${issue.project.code}` : 'Workspace'}
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                            ISSUE_STATUS_STYLES[issue.status] || 'bg-slate-100 text-slate-700'
                          }`}
                        >
                          {issue.status}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        <PriorityBadge priority={issue.priority} />
                      </td>
                      <td className="py-3 px-3 text-xs text-slate-700">
                        {issue.assignee?.fullName || <span className="text-slate-400">Unassigned</span>}
                      </td>
                      <td className="py-3 pl-3 text-right">
                        <button
                          type="button"
                          onClick={() => openIssueEditor(issue)}
                          className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-100"
                        >
                          View / Update
                        </button>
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
                  onClick={() => loadIssues(pagination.page - 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => loadIssues(pagination.page + 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </SectionCard>

        {/* Create Issue Modal */}
        {showCreate && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <h2 className="text-lg font-bold text-slate-900">Report New Issue</h2>
                <button
                  type="button"
                  onClick={() => setShowCreate(false)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
              <form onSubmit={handleCreateIssue} className="flex flex-col gap-3.5">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Title</label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={200}
                    value={createTitle}
                    onChange={(e) => setCreateTitle(e.target.value)}
                    placeholder="Concise bug or issue summary"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Description
                  </label>
                  <textarea
                    rows={3}
                    maxLength={4000}
                    value={createDescription}
                    onChange={(e) => setCreateDescription(e.target.value)}
                    placeholder="Steps to reproduce, impact, or technical notes..."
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
                      <option value="">Workspace-wide</option>
                      {projects.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.code} — {p.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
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
                {canAssign && (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Assignee (optional)
                    </label>
                    <select
                      value={createAssigneeId}
                      onChange={(e) => setCreateAssigneeId(e.target.value)}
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
                    className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-60"
                  >
                    {creating ? 'Submitting...' : 'Create Issue'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Update Issue Modal */}
        {selectedIssue && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 p-6">
              <div className="flex items-center justify-between mb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Update Issue</h2>
                  <p className="text-xs text-slate-500">
                    {selectedIssue.project ? `${selectedIssue.project.code} · ` : ''}
                    Reported by {selectedIssue.reporter?.fullName}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedIssue(null)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>
              <form onSubmit={handleSaveIssue} className="flex flex-col gap-3.5">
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
                    Description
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
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {(ALLOWED_ISSUE_TRANSITIONS[selectedIssue.status] || ISSUE_STATUS_OPTIONS)
                        .filter((st) => canAssign || st !== 'CLOSED' || st === selectedIssue.status)
                        .map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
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
                {canAssign ? (
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Assignee</label>
                    <select
                      value={editAssigneeId}
                      onChange={(e) => setEditAssigneeId(e.target.value)}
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
                    <span className="font-semibold text-slate-700">Assignee:</span>{' '}
                    {selectedIssue.assignee?.fullName || 'Unassigned'}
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
                    onClick={() => setSelectedIssue(null)}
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
