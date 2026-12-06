import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import AppShell from '../../layouts/AppShell';
import { useWorkspace } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import { LoadingState, ErrorState, SectionCard } from '../../components/business/StatePanels';
import { PriorityBadge, TaskStatusBadge } from '../../components/business/StatusBadges';

export default function TaskDetailPage() {
  const { taskId } = useParams();
  const { organizationId, membership } = useWorkspace();

  const [task, setTask] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionError, setActionError] = useState(null);
  const [commentBody, setCommentBody] = useState('');
  const [submittingComment, setSubmittingComment] = useState(false);

  const [editForm, setEditForm] = useState({ priority: 'MEDIUM', dueDate: '', assigneeMembershipId: '' });

  const loadTask = useCallback(async () => {
    if (!organizationId || !taskId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await authApi.tasks.get(organizationId, taskId);
      const t = res?.data;
      setTask(t);
      setEditForm({
        priority: t?.priority || 'MEDIUM',
        dueDate: t?.dueDate ? t.dueDate.slice(0, 10) : '',
        assigneeMembershipId: t?.assignee?.membershipId || '',
      });
      if (t?.projectId) {
        const projRes = await authApi.projects.get(organizationId, t.projectId);
        setMembers(projRes?.data?.members || []);
      }
    } catch (err) {
      setError(err?.message || 'Unable to load task details.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, taskId]);

  useEffect(() => {
    loadTask();
  }, [loadTask]);

  const handleTransition = async (targetStatus) => {
    setActionError(null);
    try {
      await authApi.tasks.transition(organizationId, taskId, { status: targetStatus });
      await loadTask();
    } catch (err) {
      setActionError(err?.message || 'Unable to transition task status.');
    }
  };

  const handleUpdateDetails = async (e) => {
    e.preventDefault();
    setActionError(null);
    try {
      await authApi.tasks.update(organizationId, taskId, {
        priority: editForm.priority,
        dueDate: editForm.dueDate ? new Date(`${editForm.dueDate}T23:59:59.000Z`).toISOString() : null,
        assigneeMembershipId: editForm.assigneeMembershipId || null,
      });
      await loadTask();
    } catch (err) {
      setActionError(err?.message || 'Unable to update task.');
    }
  };

  const handleAddComment = async (e) => {
    e.preventDefault();
    if (!commentBody.trim()) return;
    setActionError(null);
    setSubmittingComment(true);
    try {
      await authApi.tasks.addComment(organizationId, taskId, commentBody.trim());
      setCommentBody('');
      await loadTask();
    } catch (err) {
      setActionError(err?.message || 'Unable to post comment.');
    } finally {
      setSubmittingComment(false);
    }
  };

  const actorId = membership?.id;
  const isSelfAssignedOrSubmitted =
    task && (task.assignee?.membershipId === actorId || task.submittedBy?.membershipId === actorId);

  return (
    <AppShell
      breadcrumbs={[
        { label: 'Tasks', to: '/tasks' },
        { label: task?.project?.code || 'Detail' },
      ]}
    >
      {loading ? (
        <LoadingState message="Loading task details..." />
      ) : error ? (
        <ErrorState message={error} onRetry={loadTask} />
      ) : !task ? null : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left Main Column */}
          <div className="lg:col-span-2 flex flex-col gap-6">
            <div className="bg-white rounded-xl border border-slate-200 p-6 shadow-sm">
              <div className="flex flex-wrap items-center gap-2 mb-3">
                {task.project && (
                  <Link
                    to={`/projects/${task.project.id}`}
                    className="text-xs font-mono font-semibold text-[#4F46E5] bg-indigo-50 px-2.5 py-0.5 rounded hover:underline"
                  >
                    {task.project.code}
                  </Link>
                )}
                <PriorityBadge priority={task.priority} />
                <TaskStatusBadge status={task.status} />
              </div>

              <h1 className="text-xl sm:text-2xl font-bold text-slate-900">{task.title}</h1>
              {task.description && (
                <p className="text-sm text-slate-600 mt-3 whitespace-pre-wrap">{task.description}</p>
              )}

              {actionError && (
                <div className="mt-4 rounded-lg bg-rose-50 border border-rose-200 px-3 py-2 text-xs text-rose-800">
                  {actionError}
                </div>
              )}

              {/* Workflow Transition Actions */}
              <div className="mt-5 pt-4 border-t border-slate-100 flex flex-wrap gap-2 items-center">
                {task.status === 'TODO' &&
                  (task.permissions?.canTransitionAny || task.permissions?.canDeveloperTransition) && (
                    <button
                      type="button"
                      onClick={() => handleTransition('IN_PROGRESS')}
                      className="px-3.5 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                    >
                      Start Work
                    </button>
                  )}

                {task.status === 'IN_PROGRESS' &&
                  (task.permissions?.canTransitionAny || task.permissions?.canDeveloperTransition) && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleTransition('IN_REVIEW')}
                        className="px-3.5 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700"
                      >
                        Submit for Review
                      </button>
                      <button
                        type="button"
                        onClick={() => handleTransition('TODO')}
                        className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                      >
                        Move back to To Do
                      </button>
                    </>
                  )}

                {task.status === 'IN_REVIEW' && task.permissions?.canTransitionAny && (
                  <>
                    {task.permissions?.canApproveReview ? (
                      <button
                        type="button"
                        onClick={() => handleTransition('DONE')}
                        className="px-3.5 py-2 rounded-lg bg-emerald-600 text-white text-xs font-semibold hover:bg-emerald-700"
                      >
                        Approve &amp; Mark Done
                      </button>
                    ) : isSelfAssignedOrSubmitted ? (
                      <span className="text-xs text-amber-700 bg-amber-50 border border-amber-200 px-3 py-1.5 rounded-lg">
                        Anti-self-approval active: another authorized reviewer must approve this task.
                      </span>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => handleTransition('IN_PROGRESS')}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Request Changes
                    </button>
                  </>
                )}

                {task.status === 'DONE' && task.permissions?.canTransitionAny && (
                  <button
                    type="button"
                    onClick={() => handleTransition('IN_PROGRESS')}
                    className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Reopen Task
                  </button>
                )}
              </div>
            </div>

            {/* Comments Thread */}
            <SectionCard title="Comments" subtitle={`${task.comments.length} comments`}>
              <div className="flex flex-col gap-4">
                {task.comments.length === 0 ? (
                  <p className="text-xs text-slate-500">No comments yet.</p>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {task.comments.map((c) => (
                      <li key={c.id} className="py-3 first:pt-0 last:pb-0">
                        <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                          <span className="font-semibold text-slate-800">{c.author?.fullName}</span>
                          <span>{new Date(c.createdAt).toLocaleString()}</span>
                        </div>
                        <p className="text-sm text-slate-700 whitespace-pre-wrap">{c.body}</p>
                      </li>
                    ))}
                  </ul>
                )}

                <form onSubmit={handleAddComment} className="pt-3 border-t border-slate-100 flex flex-col gap-2">
                  <textarea
                    rows={2}
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                    placeholder="Add a technical note or review comment..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={submittingComment || !commentBody.trim()}
                      className="px-4 py-1.5 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {submittingComment ? 'Posting...' : 'Post Comment'}
                    </button>
                  </div>
                </form>
              </div>
            </SectionCard>
          </div>

          {/* Right Sidebar: Controls & Activity History */}
          <div className="flex flex-col gap-6">
            <SectionCard title="Assignment & Metadata">
              {task.permissions?.canEditTask ? (
                <form onSubmit={handleUpdateDetails} className="flex flex-col gap-3">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Assignee</label>
                    <select
                      value={editForm.assigneeMembershipId}
                      onChange={(e) => setEditForm({ ...editForm, assigneeMembershipId: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
                    >
                      <option value="">Unassigned</option>
                      {members.map((m) => (
                        <option key={m.membershipId} value={m.membershipId}>
                          {m.user.fullName} ({m.projectRole})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">Priority</label>
                    <select
                      value={editForm.priority}
                      onChange={(e) => setEditForm({ ...editForm, priority: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs bg-white"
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
                      value={editForm.dueDate}
                      onChange={(e) => setEditForm({ ...editForm, dueDate: e.target.value })}
                      className="w-full rounded-lg border border-slate-300 px-2.5 py-2 text-xs"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 rounded-lg bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800"
                  >
                    Update Task
                  </button>
                </form>
              ) : (
                <dl className="text-xs space-y-2.5">
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Assignee</dt>
                    <dd className="font-semibold text-slate-900">{task.assignee?.fullName || 'Unassigned'}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-slate-500">Due Date</dt>
                    <dd className="font-semibold text-slate-900">
                      {task.dueDate ? new Date(task.dueDate).toLocaleDateString() : 'None'}
                    </dd>
                  </div>
                  {task.approvedBy && (
                    <div className="flex justify-between">
                      <dt className="text-slate-500">Approved By</dt>
                      <dd className="font-semibold text-emerald-700">{task.approvedBy.fullName}</dd>
                    </div>
                  )}
                </dl>
              )}
            </SectionCard>

            <SectionCard title="Activity History" subtitle="Immutable audit trail">
              {task.activity.length === 0 ? (
                <p className="text-xs text-slate-500">No activity entries yet.</p>
              ) : (
                <ul className="space-y-3">
                  {task.activity.map((a) => (
                    <li key={a.id} className="text-xs border-l-2 border-indigo-200 pl-3">
                      <p className="text-slate-800 font-medium">{a.summary}</p>
                      <p className="text-slate-400 mt-0.5">
                        {a.actor?.fullName || 'System'} · {new Date(a.createdAt).toLocaleString()}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </SectionCard>
          </div>
        </div>
      )}
    </AppShell>
  );
}
