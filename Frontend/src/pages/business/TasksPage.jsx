import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import AppShell from '../../layouts/AppShell';
import { useWorkspace, WORKSPACE_ROLES } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import { LoadingState, ErrorState, EmptyState } from '../../components/business/StatePanels';
import { PriorityBadge, TaskStatusBadge } from '../../components/business/StatusBadges';

const KANBAN_COLUMNS = [
  { key: 'TODO', title: 'To Do', accent: 'border-slate-300' },
  { key: 'IN_PROGRESS', title: 'In Progress', accent: 'border-blue-400' },
  { key: 'IN_REVIEW', title: 'In Review', accent: 'border-violet-400' },
  { key: 'DONE', title: 'Done', accent: 'border-emerald-400' },
];

export default function TasksPage() {
  const [searchParams] = useSearchParams();
  const { organizationId, role, membership } = useWorkspace();
  const canCreateOrAssign = role !== WORKSPACE_ROLES.DEVELOPER;

  const [viewMode, setViewMode] = useState('board');
  const [projects, setProjects] = useState([]);
  const [tasks, setTasks] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);

  const [projectFilter, setProjectFilter] = useState(searchParams.get('projectId') || '');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [search, setSearch] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState(null);
  const [projectMembers, setProjectMembers] = useState([]);
  const [taskForm, setTaskForm] = useState({
    projectId: searchParams.get('projectId') || '',
    title: '',
    description: '',
    priority: 'MEDIUM',
    dueDate: '',
    assigneeMembershipId: '',
  });

  const loadTasksAndProjects = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    setError(null);
    try {
      const [projRes, taskRes] = await Promise.all([
        authApi.projects.list(organizationId, { limit: 50 }),
        authApi.tasks.listWorkspace(organizationId, {
          projectId: projectFilter,
          status: statusFilter,
          priority: priorityFilter,
          search: search.trim(),
          overdue: overdueOnly ? 'true' : '',
          limit: 100,
        }),
      ]);
      const loadedProjects = projRes?.data?.items || [];
      setProjects(loadedProjects);
      setTasks(taskRes?.data?.items || []);
      if (!taskForm.projectId && loadedProjects.length > 0) {
        setTaskForm((prev) => ({ ...prev, projectId: loadedProjects[0].id }));
      }
    } catch (err) {
      setError(err?.message || 'Unable to load workspace tasks.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, projectFilter, statusFilter, priorityFilter, search, overdueOnly]);

  useEffect(() => {
    loadTasksAndProjects();
  }, [loadTasksAndProjects]);

  useEffect(() => {
    if (!showCreateModal || !organizationId || !taskForm.projectId) return;
    authApi.projects
      .get(organizationId, taskForm.projectId)
      .then((res) => setProjectMembers(res?.data?.members || []))
      .catch(() => setProjectMembers([]));
  }, [showCreateModal, organizationId, taskForm.projectId]);

  const handleQuickTransition = async (taskId, targetStatus) => {
    setActionError(null);
    try {
      await authApi.tasks.transition(organizationId, taskId, { status: targetStatus });
      await loadTasksAndProjects();
    } catch (err) {
      setActionError(err?.message || 'Unable to change task status.');
    }
  };

  const handleCreateTask = async (e) => {
    e.preventDefault();
    if (!taskForm.projectId) return;
    setCreateError(null);
    setCreating(true);
    try {
      await authApi.tasks.create(organizationId, taskForm.projectId, {
        title: taskForm.title.trim(),
        description: taskForm.description.trim() || null,
        priority: taskForm.priority,
        dueDate: taskForm.dueDate ? new Date(`${taskForm.dueDate}T23:59:59.000Z`).toISOString() : null,
        assigneeMembershipId: taskForm.assigneeMembershipId || null,
      });
      setShowCreateModal(false);
      setTaskForm((prev) => ({
        ...prev,
        title: '',
        description: '',
        priority: 'MEDIUM',
        dueDate: '',
        assigneeMembershipId: '',
      }));
      await loadTasksAndProjects();
    } catch (err) {
      setCreateError(err?.errors?.[0]?.message || err?.message || 'Unable to create task.');
    } finally {
      setCreating(false);
    }
  };

  const renderQuickActions = (task) => {
    const isAssignee = task.assignee?.membershipId === membership?.id;
    const isManagerOrLead = role !== WORKSPACE_ROLES.DEVELOPER;
    const buttons = [];

    if (task.status === 'TODO' && (isManagerOrLead || isAssignee)) {
      buttons.push({ label: 'Start', status: 'IN_PROGRESS' });
    }
    if (task.status === 'IN_PROGRESS' && (isManagerOrLead || isAssignee)) {
      buttons.push({ label: 'Submit Review', status: 'IN_REVIEW' });
    }
    if (task.status === 'IN_REVIEW' && isManagerOrLead) {
      if (task.assignee?.membershipId !== membership?.id && task.submittedBy?.membershipId !== membership?.id) {
        buttons.push({ label: 'Approve', status: 'DONE' });
      }
      buttons.push({ label: 'Return', status: 'IN_PROGRESS' });
    }

    if (buttons.length === 0) return null;
    return (
      <div className="flex flex-wrap gap-1.5 mt-3 pt-2 border-t border-slate-100">
        {buttons.map((b) => (
          <button
            key={b.status}
            type="button"
            onClick={() => handleQuickTransition(task.id, b.status)}
            className="px-2 py-1 rounded text-[11px] font-semibold bg-slate-100 text-slate-700 hover:bg-[#4F46E5] hover:text-white transition-colors"
          >
            {b.label}
          </button>
        ))}
      </div>
    );
  };

  return (
    <AppShell breadcrumbs={[{ label: 'Tasks' }]}>
      <div className="flex flex-col gap-5">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Tasks</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Track work across Kanban workflow states with review approval enforcement.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('board')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                  viewMode === 'board' ? 'bg-[#4F46E5] text-white' : 'text-slate-600'
                }`}
              >
                Board
              </button>
              <button
                type="button"
                onClick={() => setViewMode('list')}
                className={`px-3 py-1.5 rounded-md text-xs font-semibold ${
                  viewMode === 'list' ? 'bg-[#4F46E5] text-white' : 'text-slate-600'
                }`}
              >
                List
              </button>
            </div>
            {canCreateOrAssign && projects.length > 0 && (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700"
              >
                <span className="material-symbols-outlined text-lg">add</span>
                New Task
              </button>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white border border-slate-200 rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 items-center">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tasks..."
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          />
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">All projects</option>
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
            <option value="">All statuses</option>
            <option value="TODO">To Do</option>
            <option value="IN_PROGRESS">In Progress</option>
            <option value="IN_REVIEW">In Review</option>
            <option value="DONE">Done</option>
          </select>
          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">All priorities</option>
            <option value="LOW">Low</option>
            <option value="MEDIUM">Medium</option>
            <option value="HIGH">High</option>
            <option value="CRITICAL">Critical</option>
          </select>
          <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 cursor-pointer">
            <input
              type="checkbox"
              checked={overdueOnly}
              onChange={(e) => setOverdueOnly(e.target.checked)}
              className="rounded border-slate-300 text-[#4F46E5]"
            />
            Overdue only
          </label>
        </div>

        {actionError && (
          <div className="rounded-lg bg-rose-50 border border-rose-200 px-4 py-2.5 text-xs text-rose-800">
            {actionError}
          </div>
        )}

        {loading ? (
          <LoadingState message="Loading tasks..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadTasksAndProjects} />
        ) : tasks.length === 0 ? (
          <EmptyState
            icon="checklist"
            title="No tasks match these filters"
            description="Adjust your filters or create a task inside an authorized project."
          />
        ) : viewMode === 'board' ? (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4 items-start">
            {KANBAN_COLUMNS.map((col) => {
              const colTasks = tasks.filter((t) => t.status === col.key);
              return (
                <div
                  key={col.key}
                  className={`rounded-xl bg-slate-100/80 border border-slate-200 border-t-4 ${col.accent} p-3 flex flex-col gap-3`}
                >
                  <div className="flex items-center justify-between px-1">
                    <h2 className="text-xs font-bold uppercase tracking-wider text-slate-700">
                      {col.title}
                    </h2>
                    <span className="text-xs font-semibold text-slate-600 bg-white px-2 py-0.5 rounded-full border border-slate-200">
                      {colTasks.length}
                    </span>
                  </div>

                  {colTasks.length === 0 ? (
                    <p className="text-xs text-slate-400 text-center py-6">No tasks</p>
                  ) : (
                    colTasks.map((task) => (
                      <div key={task.id} className="rounded-lg bg-white border border-slate-200 p-3.5 shadow-sm">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="text-[11px] font-mono text-slate-500">
                            {task.project?.code}
                          </span>
                          <PriorityBadge priority={task.priority} />
                        </div>
                        <Link
                          to={`/tasks/${task.id}`}
                          className="text-sm font-semibold text-slate-900 hover:text-[#4F46E5] block"
                        >
                          {task.title}
                        </Link>
                        <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                          <span className="truncate">{task.assignee?.fullName || 'Unassigned'}</span>
                          {task.dueDate && <span>{new Date(task.dueDate).toLocaleDateString()}</span>}
                        </div>
                        {renderQuickActions(task)}
                      </div>
                    ))
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto shadow-sm">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-xs text-slate-500 uppercase border-b border-slate-200">
                <tr>
                  <th className="py-3 px-4">Task</th>
                  <th className="py-3 px-4">Project</th>
                  <th className="py-3 px-4">Priority</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Assignee</th>
                  <th className="py-3 px-4">Due</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tasks.map((task) => (
                  <tr key={task.id} className="hover:bg-slate-50">
                    <td className="py-3 px-4 font-semibold text-slate-900">
                      <Link to={`/tasks/${task.id}`} className="hover:text-[#4F46E5]">
                        {task.title}
                      </Link>
                    </td>
                    <td className="py-3 px-4 font-mono text-xs text-slate-600">{task.project?.code}</td>
                    <td className="py-3 px-4"><PriorityBadge priority={task.priority} /></td>
                    <td className="py-3 px-4"><TaskStatusBadge status={task.status} /></td>
                    <td className="py-3 px-4 text-slate-600">{task.assignee?.fullName || 'Unassigned'}</td>
                    <td className="py-3 px-4 text-slate-500 text-xs">
                      {task.dueDate ? new Date(task.dueDate).toLocaleDateString() : '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create Task Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50">
          <div className="w-full max-w-lg rounded-xl bg-white shadow-xl border border-slate-200 p-6">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-lg font-bold text-slate-900">Create Task</h2>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-slate-400 hover:text-slate-700"
              >
                <span className="material-symbols-outlined">close</span>
              </button>
            </div>

            {createError && (
              <div className="mb-3 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                {createError}
              </div>
            )}

            <form onSubmit={handleCreateTask} className="flex flex-col gap-3.5">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Project *</label>
                <select
                  required
                  value={taskForm.projectId}
                  onChange={(e) => setTaskForm({ ...taskForm, projectId: e.target.value, assigneeMembershipId: '' })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                >
                  {projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.name}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Task Title *</label>
                <input
                  type="text"
                  required
                  value={taskForm.title}
                  onChange={(e) => setTaskForm({ ...taskForm, title: e.target.value })}
                  placeholder="Implement webhook retry policy"
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                <textarea
                  rows={3}
                  value={taskForm.description}
                  onChange={(e) => setTaskForm({ ...taskForm, description: e.target.value })}
                  className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                  <select
                    value={taskForm.priority}
                    onChange={(e) => setTaskForm({ ...taskForm, priority: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="LOW">Low</option>
                    <option value="MEDIUM">Medium</option>
                    <option value="HIGH">High</option>
                    <option value="CRITICAL">Critical</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={taskForm.dueDate}
                    onChange={(e) => setTaskForm({ ...taskForm, dueDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Assignee</label>
                  <select
                    value={taskForm.assigneeMembershipId}
                    onChange={(e) => setTaskForm({ ...taskForm, assigneeMembershipId: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="">Unassigned</option>
                    {projectMembers.map((m) => (
                      <option key={m.membershipId} value={m.membershipId}>
                        {m.user.fullName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60"
                >
                  {creating ? 'Creating...' : 'Create Task'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </AppShell>
  );
}
