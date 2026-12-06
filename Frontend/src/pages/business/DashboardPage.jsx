import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import AppShell from '../../layouts/AppShell';
import { useWorkspace, WORKSPACE_ROLES } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import {
  LoadingState,
  ErrorState,
  EmptyState,
  StatCard,
  SectionCard,
} from '../../components/business/StatePanels';
import {
  ProjectStatusBadge,
  TaskStatusBadge,
  PriorityBadge,
  ProgressBar,
} from '../../components/business/StatusBadges';

const TASK_BAR_COLORS = {
  TODO: '#64748B',
  IN_PROGRESS: '#3B82F6',
  IN_REVIEW: '#8B5CF6',
  DONE: '#10B981',
};

export default function DashboardPage() {
  const { organizationId, organization, role } = useWorkspace();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const isOwnerOrPm =
    role === WORKSPACE_ROLES.OWNER || role === WORKSPACE_ROLES.PROJECT_MANAGER;

  const loadDashboard = useCallback(async () => {
    if (!organizationId || !isOwnerOrPm) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await authApi.dashboard.getOverview(organizationId);
      setData(res?.data || null);
    } catch (err) {
      setError(err?.message || 'Unable to load dashboard metrics.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, isOwnerOrPm]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  if (!isOwnerOrPm) {
    return (
      <AppShell breadcrumbs={[{ label: 'Dashboard' }]}>
        <EmptyState
          icon="workspaces"
          title="Role Dashboard Assigned to Developer B"
          description="Your Team Lead / Developer workspace dashboard will appear here once connected. You can manage authorized projects and tasks directly from the navigation menu."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Link
                to="/projects"
                className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700"
              >
                View Projects
              </Link>
              <Link
                to="/tasks"
                className="px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-semibold hover:bg-slate-50"
              >
                Open Tasks
              </Link>
            </div>
          }
        />
      </AppShell>
    );
  }

  return (
    <AppShell breadcrumbs={[{ label: 'Dashboard' }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
              {role === WORKSPACE_ROLES.OWNER
                ? `${organization?.name || 'Organization'} Overview`
                : 'Project Manager Command Center'}
            </h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Live database metrics scoped to your authorized {role === WORKSPACE_ROLES.OWNER ? 'organization' : 'projects'}.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Link
              to="/projects"
              className="px-3.5 py-2 rounded-lg bg-[#4F46E5] text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700"
            >
              Manage Projects
            </Link>
            <Link
              to="/analytics"
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50"
            >
              Analytics
            </Link>
          </div>
        </div>

        {loading ? (
          <LoadingState message="Calculating real-time metrics..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadDashboard} />
        ) : !data ? (
          <EmptyState title="No dashboard data" description="Unable to retrieve workspace metrics." />
        ) : (
          <>
            {/* Top KPI Cards */}
            {data.role === WORKSPACE_ROLES.OWNER ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                  label="Projects"
                  value={data.summary.totalProjects}
                  subtitle={`${data.summary.activeProjects} active · ${data.summary.completedProjects} completed`}
                  icon="folder"
                  accent="indigo"
                />
                <StatCard
                  label="Task Completion"
                  value={`${data.summary.taskCompletionRate}%`}
                  subtitle={`${data.summary.completedTasks} of ${data.summary.totalTasks} tasks done`}
                  icon="task_alt"
                  accent="emerald"
                />
                <StatCard
                  label="Overdue Tasks"
                  value={data.summary.overdueTasks}
                  subtitle="Incomplete past due date"
                  icon="schedule"
                  accent={data.summary.overdueTasks > 0 ? 'rose' : 'slate'}
                />
                <StatCard
                  label="Active Members"
                  value={data.summary.activeTeamMembers}
                  subtitle={`${data.summary.openIssues} open issues · ${data.summary.openIncidents} active incidents`}
                  icon="group"
                  accent="amber"
                />
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <StatCard
                  label="Authorized Projects"
                  value={data.summary.authorizedProjects}
                  subtitle={`${data.summary.activeProjects} active`}
                  icon="folder"
                  accent="indigo"
                />
                <StatCard
                  label="Task Completion"
                  value={`${data.summary.taskCompletionRate}%`}
                  subtitle={`${data.summary.completedTasks} of ${data.summary.totalTasks} tasks done`}
                  icon="task_alt"
                  accent="emerald"
                />
                <StatCard
                  label="In Review"
                  value={data.summary.inReviewTasks}
                  subtitle="Awaiting review decision"
                  icon="rate_review"
                  accent="amber"
                />
                <StatCard
                  label="Overdue Work"
                  value={data.summary.overdueTasks}
                  subtitle="Requires immediate attention"
                  icon="schedule"
                  accent={data.summary.overdueTasks > 0 ? 'rose' : 'slate'}
                />
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Project Progress Overview */}
              <SectionCard
                title="Project Progress Overview"
                subtitle="Calculated strictly from actual task completion"
                className="lg:col-span-2"
                action={
                  <Link to="/projects" className="text-xs font-semibold text-[#4F46E5] hover:underline">
                    All projects &rarr;
                  </Link>
                }
              >
                {data.projectsOverview.length === 0 ? (
                  <EmptyState
                    icon="folder_open"
                    title="No active projects yet"
                    description="Create a project to begin tracking milestones, assignments, and task velocity."
                  />
                ) : (
                  <div className="flex flex-col divide-y divide-slate-100">
                    {data.projectsOverview.map((proj) => (
                      <div key={proj.id} className="py-3 first:pt-0 last:pb-0 flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-3">
                          <Link
                            to={`/projects/${proj.id}`}
                            className="font-semibold text-sm text-slate-900 hover:text-[#4F46E5] truncate"
                          >
                            <span className="text-xs font-mono text-slate-500 mr-2">{proj.code}</span>
                            {proj.name}
                          </Link>
                          <div className="flex items-center gap-2 shrink-0">
                            <ProjectStatusBadge status={proj.status} />
                          </div>
                        </div>
                        <ProgressBar
                          percent={proj.progressPercent}
                          label={`${proj.completedTasks} / ${proj.totalTasks} tasks${proj.overdueTasks > 0 ? ` · ${proj.overdueTasks} overdue` : ''}`}
                        />
                      </div>
                    ))}
                  </div>
                )}
              </SectionCard>

              {/* Task Status Distribution Chart */}
              <SectionCard title="Task Status Distribution" subtitle="Authorized task pipeline">
                {data.summary.totalTasks === 0 ? (
                  <EmptyState
                    icon="checklist"
                    title="No tasks recorded"
                    description="Tasks added to authorized projects will populate this chart."
                  />
                ) : (
                  <div className="h-60 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={data.taskDistribution} margin={{ top: 8, right: 8, left: -16, bottom: 0 }}>
                        <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                        <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                        <Tooltip />
                        <Bar dataKey="count" radius={[6, 6, 0, 0]}>
                          {data.taskDistribution.map((entry) => (
                            <Cell key={entry.status} fill={TASK_BAR_COLORS[entry.status] || '#4F46E5'} />
                          ))}
                        </Bar>
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
              </SectionCard>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Role-specific mid panels */}
              {data.role === WORKSPACE_ROLES.OWNER ? (
                <SectionCard
                  title="Issues & Incidents Summary"
                  subtitle="Organization-wide counts from issues & incidents tables"
                >
                  <div className="grid grid-cols-2 gap-4">
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-4">
                      <p className="text-xs font-semibold text-slate-500 uppercase">Issues</p>
                      <p className="text-2xl font-bold text-slate-900 mt-1">{data.issueSummary.total}</p>
                      <div className="text-xs text-slate-600 mt-2 space-y-1">
                        <div>Open: {data.issueSummary.byStatus.OPEN}</div>
                        <div>In Progress: {data.issueSummary.byStatus.IN_PROGRESS}</div>
                        <div>Resolved/Closed: {data.issueSummary.byStatus.RESOLVED + data.issueSummary.byStatus.CLOSED}</div>
                      </div>
                    </div>
                    <div className="rounded-lg bg-slate-50 border border-slate-200 p-4">
                      <p className="text-xs font-semibold text-slate-500 uppercase">Incidents</p>
                      <p className="text-2xl font-bold text-slate-900 mt-1">{data.incidentSummary.total}</p>
                      <div className="text-xs text-slate-600 mt-2 space-y-1">
                        <div>Open: {data.incidentSummary.byStatus.OPEN}</div>
                        <div>Investigating/Mitigated: {data.incidentSummary.byStatus.INVESTIGATING + data.incidentSummary.byStatus.MITIGATED}</div>
                        <div className={data.incidentSummary.criticalActive > 0 ? 'text-rose-700 font-semibold' : ''}>
                          Critical Active: {data.incidentSummary.criticalActive}
                        </div>
                      </div>
                    </div>
                  </div>
                </SectionCard>
              ) : (
                <SectionCard title="Team Workload" subtitle="Assigned work across authorized projects">
                  {data.teamWorkload.length === 0 ? (
                    <EmptyState
                      icon="group"
                      title="No assigned tasks yet"
                      description="Assign project members to tasks to track workload distribution."
                    />
                  ) : (
                    <div className="overflow-x-auto">
                      <table className="w-full text-sm text-left">
                        <thead className="text-xs text-slate-500 uppercase border-b border-slate-200">
                          <tr>
                            <th className="py-2 pr-3">Member</th>
                            <th className="py-2 px-2">Active</th>
                            <th className="py-2 px-2">Review</th>
                            <th className="py-2 px-2">Done</th>
                            <th className="py-2 pl-2">Overdue</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {data.teamWorkload.map((member) => (
                            <tr key={member.membershipId}>
                              <td className="py-2.5 pr-3 font-medium text-slate-900">{member.fullName}</td>
                              <td className="py-2.5 px-2">{member.activeTasks}</td>
                              <td className="py-2.5 px-2">{member.inReviewTasks}</td>
                              <td className="py-2.5 px-2 text-emerald-700 font-medium">{member.completedTasks}</td>
                              <td className={`py-2.5 pl-2 font-medium ${member.overdueTasks > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                                {member.overdueTasks}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </SectionCard>
              )}

              {/* Overdue Work & Recent Activity */}
              <SectionCard title="Recent Authorized Activity" subtitle="Latest verified audit trail entries">
                {data.recentActivity.length === 0 ? (
                  <EmptyState
                    icon="history"
                    title="No recent activity"
                    description="Activity events are recorded automatically when projects, memberships, and tasks change."
                  />
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.recentActivity.slice(0, 8).map((item) => (
                      <li key={item.id} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm text-slate-800">{item.summary}</p>
                          <p className="text-xs text-slate-500 mt-0.5">
                            {item.actor?.fullName || 'System'}
                            {item.project ? ` · ${item.project.code}` : ''}
                          </p>
                        </div>
                        <span className="text-[11px] text-slate-400 shrink-0">
                          {new Date(item.createdAt).toLocaleDateString()}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            </div>

            {data.overdueTasksList?.length > 0 && (
              <SectionCard title="Overdue Tasks" subtitle="Incomplete tasks past their due date">
                <div className="divide-y divide-slate-100">
                  {data.overdueTasksList.map((task) => (
                    <div key={task.id} className="py-2.5 flex items-center justify-between gap-4">
                      <div className="min-w-0">
                        <Link to={`/tasks/${task.id}`} className="text-sm font-medium text-slate-900 hover:text-[#4F46E5]">
                          {task.title}
                        </Link>
                        <p className="text-xs text-slate-500">
                          {task.project?.code} · Due {new Date(task.dueDate).toLocaleDateString()}
                          {task.assigneeName ? ` · ${task.assigneeName}` : ' · Unassigned'}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0">
                        <PriorityBadge priority={task.priority} />
                        <TaskStatusBadge status={task.status} />
                      </div>
                    </div>
                  ))}
                </div>
              </SectionCard>
            )}
          </>
        )}
      </div>
    </AppShell>
  );
}
