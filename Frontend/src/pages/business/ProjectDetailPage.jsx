import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AppShell from '../../layouts/AppShell';
import { useWorkspace, WORKSPACE_ROLES } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import {
  LoadingState,
  ErrorState,
  EmptyState,
  SectionCard,
} from '../../components/business/StatePanels';
import {
  ProjectStatusBadge,
  TaskStatusBadge,
  PriorityBadge,
  RoleBadge,
  ProgressBar,
} from '../../components/business/StatusBadges';

export default function ProjectDetailPage() {
  const { projectId } = useParams();
  const { organizationId, role } = useWorkspace();

  const [project, setProject] = useState(null);
  const [tasks, setTasks] = useState([]);
  const [eligibleMembers, setEligibleMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionMsg, setActionMsg] = useState(null);

  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState({ name: '', description: '', status: 'ACTIVE', dueDate: '' });
  const [memberForm, setMemberForm] = useState({ membershipId: '', role: 'DEVELOPER' });

  const loadAll = useCallback(async () => {
    if (!organizationId || !projectId) return;
    setLoading(true);
    setError(null);
    try {
      const [projRes, tasksRes] = await Promise.all([
        authApi.projects.get(organizationId, projectId),
        authApi.tasks.listByProject(organizationId, projectId, { limit: 25 }),
      ]);
      const p = projRes?.data;
      setProject(p);
      setTasks(tasksRes?.data?.items || []);
      setEditForm({
        name: p?.name || '',
        description: p?.description || '',
        status: p?.status || 'ACTIVE',
        dueDate: p?.dueDate ? p.dueDate.slice(0, 10) : '',
      });

      if (p?.permissions?.canManageProject) {
        const memRes = await authApi.projects.eligibleMembers(organizationId);
        setEligibleMembers(memRes?.data?.items || []);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load project details.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, projectId]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleUpdateProject = async (e) => {
    e.preventDefault();
    setActionMsg(null);
    try {
      await authApi.projects.update(organizationId, projectId, {
        name: editForm.name.trim(),
        description: editForm.description.trim() || null,
        status: editForm.status,
        dueDate: editForm.dueDate ? new Date(`${editForm.dueDate}T23:59:59.000Z`).toISOString() : null,
      });
      setEditing(false);
      await loadAll();
    } catch (err) {
      setActionMsg(err?.message || 'Unable to update project.');
    }
  };

  const handleArchive = async () => {
    setActionMsg(null);
    try {
      await authApi.projects.archive(organizationId, projectId);
      await loadAll();
    } catch (err) {
      setActionMsg(err?.message || 'Unable to archive project.');
    }
  };

  const handleAssignMember = async (e) => {
    e.preventDefault();
    if (!memberForm.membershipId) return;
    setActionMsg(null);
    try {
      await authApi.projects.assignMember(organizationId, projectId, memberForm);
      setMemberForm({ membershipId: '', role: 'DEVELOPER' });
      await loadAll();
    } catch (err) {
      setActionMsg(err?.message || 'Unable to update project member.');
    }
  };

  const handleRemoveMember = async (membershipId) => {
    setActionMsg(null);
    try {
      await authApi.projects.removeMember(organizationId, projectId, membershipId);
      await loadAll();
    } catch (err) {
      setActionMsg(err?.message || 'Unable to remove project member.');
    }
  };

  return (
    <AppShell breadcrumbs={[{ label: 'Projects', to: '/projects' }, { label: project?.code || 'Detail' }]}>
      {loading ? (
        <LoadingState message="Loading project workspace..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadAll} />
      ) : !project ? (
        <EmptyState title="Project not found" />
      ) : (
        <div className="flex flex-col gap-6">
          {/* Header */}
          <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span className="text-xs font-mono font-semibold text-[#4F46E5] bg-indigo-50 px-2.5 py-0.5 rounded">
                    {project.code}
                  </span>
                  <ProjectStatusBadge status={project.status} />
                </div>
                <h1 className="text-2xl font-bold text-slate-900 mt-2">{project.name}</h1>
                {project.description && (
                  <p className="text-sm text-slate-600 mt-1 max-w-2xl">{project.description}</p>
                )}
              </div>

              {project.permissions?.canManageProject && project.status !== 'ARCHIVED' && (
                <div className="flex flex-wrap gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => setEditing((v) => !v)}
                    className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {editing ? 'Cancel Edit' : 'Edit Project'}
                  </button>
                  <button
                    type="button"
                    onClick={handleArchive}
                    className="px-3 py-1.5 rounded-lg border border-rose-300 text-xs font-semibold text-rose-700 hover:bg-rose-50"
                  >
                    Archive Project
                  </button>
                </div>
              )}
            </div>

            {actionMsg && (
              <div className="mt-4 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                {actionMsg}
              </div>
            )}

            {editing && (
              <form onSubmit={handleUpdateProject} className="mt-5 pt-5 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Project Name</label>
                  <input
                    type="text"
                    required
                    value={editForm.name}
                    onChange={(e) => setEditForm({ ...editForm, name: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Status</label>
                  <select
                    value={editForm.status}
                    onChange={(e) => setEditForm({ ...editForm, status: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                  >
                    <option value="PLANNED">Planned</option>
                    <option value="ACTIVE">Active</option>
                    <option value="ON_HOLD">On Hold</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Description</label>
                  <textarea
                    rows={2}
                    value={editForm.description}
                    onChange={(e) => setEditForm({ ...editForm, description: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">Due Date</label>
                  <input
                    type="date"
                    value={editForm.dueDate}
                    onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })}
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                </div>
                <div className="flex items-end justify-end">
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
                  >
                    Save Changes
                  </button>
                </div>
              </form>
            )}

            <div className="mt-5 pt-4 border-t border-slate-100">
              <ProgressBar
                percent={project.progress.progressPercent}
                label={`Project completion: ${project.progress.completedTasks} of ${project.progress.totalTasks} tasks completed`}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Project Tasks */}
            <SectionCard
              title="Project Tasks"
              subtitle={`${project.progress.totalTasks} tasks tracked`}
              className="lg:col-span-2"
              action={
                <Link
                  to={`/tasks?projectId=${project.id}`}
                  className="text-xs font-semibold text-[#4F46E5] hover:underline"
                >
                  Open Task Board &rarr;
                </Link>
              }
            >
              {tasks.length === 0 ? (
                <EmptyState
                  icon="checklist"
                  title="No tasks in this project"
                  description="Open the task board to create and assign tasks for this project."
                />
              ) : (
                <div className="divide-y divide-slate-100">
                  {tasks.map((task) => (
                    <div key={task.id} className="py-3 first:pt-0 last:pb-0 flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          to={`/tasks/${task.id}`}
                          className="text-sm font-semibold text-slate-900 hover:text-[#4F46E5]"
                        >
                          {task.title}
                        </Link>
                        <p className="text-xs text-slate-500 mt-0.5">
                          {task.assignee ? `Assigned to ${task.assignee.fullName}` : 'Unassigned'}
                          {task.dueDate ? ` · Due ${new Date(task.dueDate).toLocaleDateString()}` : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <PriorityBadge priority={task.priority} />
                        <TaskStatusBadge status={task.status} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </SectionCard>

            {/* Project Membership */}
            <SectionCard title="Project Team" subtitle={`${project.members.length} authorized members`}>
              <div className="flex flex-col gap-4">
                <ul className="divide-y divide-slate-100">
                  {project.members.map((m) => (
                    <li key={m.id} className="py-2.5 first:pt-0 last:pb-0 flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-slate-900 truncate">{m.user.fullName}</p>
                        <p className="text-xs text-slate-500 truncate">{m.user.email}</p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <RoleBadge role={m.projectRole} />
                        {project.permissions?.canManageProject && project.status !== 'ARCHIVED' && (
                          <button
                            type="button"
                            onClick={() => handleRemoveMember(m.membershipId)}
                            className="text-xs text-slate-400 hover:text-rose-600"
                            title="Remove from project"
                          >
                            <span className="material-symbols-outlined text-base">person_remove</span>
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>

                {project.permissions?.canManageProject && project.status !== 'ARCHIVED' && (
                  <form onSubmit={handleAssignMember} className="pt-3 border-t border-slate-100 flex flex-col gap-2">
                    <p className="text-xs font-semibold text-slate-700">Assign Workspace Member</p>
                    <select
                      value={memberForm.membershipId}
                      onChange={(e) => setMemberForm({ ...memberForm, membershipId: e.target.value })}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                      required
                    >
                      <option value="">Select active member...</option>
                      {eligibleMembers.map((em) => (
                        <option key={em.membershipId} value={em.membershipId}>
                          {em.user.fullName} ({em.role})
                        </option>
                      ))}
                    </select>
                    <select
                      value={memberForm.role}
                      onChange={(e) => setMemberForm({ ...memberForm, role: e.target.value })}
                      className="rounded-lg border border-slate-300 px-2.5 py-1.5 text-xs bg-white"
                    >
                      {role === WORKSPACE_ROLES.OWNER && <option value="OWNER">Owner</option>}
                      <option value="PROJECT_MANAGER">Project Manager</option>
                      <option value="TEAM_LEAD">Team Lead</option>
                      <option value="DEVELOPER">Developer</option>
                    </select>
                    <button
                      type="submit"
                      className="w-full py-1.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                    >
                      Save Member Assignment
                    </button>
                  </form>
                )}
              </div>
            </SectionCard>
          </div>
        </div>
      )}
    </AppShell>
  );
}
