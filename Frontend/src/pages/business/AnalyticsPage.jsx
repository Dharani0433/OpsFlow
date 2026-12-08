import React, { useCallback, useEffect, useState } from 'react';
import {
  BarChart,
  Bar,
  PieChart,
  Pie,
  Cell,
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  Legend,
  ResponsiveContainer,
} from 'recharts';
import AppShell from '../../layouts/AppShell';
import { useWorkspace } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import {
  LoadingState,
  ErrorState,
  EmptyState,
  StatCard,
  SectionCard,
} from '../../components/business/StatePanels';

const STATUS_COLORS = ['#64748B', '#3B82F6', '#8B5CF6', '#10B981'];
const PRIORITY_COLORS = {
  LOW: '#94A3B8',
  MEDIUM: '#0EA5E9',
  HIGH: '#F59E0B',
  CRITICAL: '#EF4444',
};

export default function AnalyticsPage() {
  const { organizationId } = useWorkspace();
  const [projects, setProjects] = useState([]);
  const [projectId, setProjectId] = useState('');
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const loadData = useCallback(async () => {
    if (!organizationId) return;
    setLoading(true);
    setError(null);
    try {
      const [projRes, analyticsRes] = await Promise.all([
        authApi.projects.list(organizationId, { limit: 50 }),
        authApi.analytics.get(organizationId, { projectId }),
      ]);
      setProjects(projRes?.data?.items || []);
      setAnalytics(analyticsRes?.data || null);
    } catch (err) {
      setError(err?.message || 'Unable to load analytics.');
    } finally {
      setLoading(false);
    }
  }, [organizationId, projectId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  return (
    <AppShell breadcrumbs={[{ label: 'Analytics' }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Project &amp; Task Analytics</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Aggregated strictly from authorized workspace projects and task history.
            </p>
          </div>
          <select
            value={projectId}
            onChange={(e) => setProjectId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">All Authorized Projects</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.name}
              </option>
            ))}
          </select>
        </div>

        {loading ? (
          <LoadingState message="Computing analytics from PostgreSQL..." />
        ) : error ? (
          <ErrorState message={error} onRetry={loadData} />
        ) : !analytics || analytics.scope.totalTasks === 0 ? (
          <EmptyState
            icon="analytics"
            title="Insufficient task data for analytics"
            description="Create projects and tasks in this workspace to populate completion rates, workload balance, and delivery trends."
          />
        ) : (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <StatCard
                label="Authorized Projects"
                value={analytics.scope.authorizedProjectCount}
                icon="folder"
                accent="indigo"
              />
              <StatCard
                label="Active vs Overdue"
                value={`${analytics.overdueSummary.overdueCount} overdue`}
                subtitle={`${analytics.overdueSummary.onTrackCount} on track (${analytics.overdueSummary.activeTotal} open)`}
                icon="schedule"
                accent={analytics.overdueSummary.overdueCount > 0 ? 'rose' : 'emerald'}
              />
              <StatCard
                label="Total Tasks Analyzed"
                value={analytics.scope.totalTasks}
                icon="checklist"
                accent="indigo"
              />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <SectionCard title="Project Completion Rate (%)">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.projectCompletion}>
                      <XAxis dataKey="code" tick={{ fontSize: 12 }} />
                      <YAxis domain={[0, 100]} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="completionRate" name="Completion %" fill="#4F46E5" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </SectionCard>

              <SectionCard title="Task Status Distribution">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie
                        data={analytics.taskStatusDistribution}
                        dataKey="count"
                        nameKey="status"
                        cx="50%"
                        cy="50%"
                        outerRadius={80}
                        label
                      >
                        {analytics.taskStatusDistribution.map((entry, idx) => (
                          <Cell key={entry.status} fill={STATUS_COLORS[idx % STATUS_COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                      <Legend />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
              </SectionCard>

              <SectionCard title="Priority Breakdown">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={analytics.priorityDistribution}>
                      <XAxis dataKey="priority" tick={{ fontSize: 12 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
                      <Tooltip />
                      <Bar dataKey="count" name="Tasks" radius={[6, 6, 0, 0]}>
                        {analytics.priorityDistribution.map((entry) => (
                          <Cell
                            key={entry.priority}
                            fill={PRIORITY_COLORS[entry.priority] || '#4F46E5'}
                          />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </SectionCard>

              <SectionCard title="14-Day Task Creation vs Completion Trend">
                <div className="h-64 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={analytics.completionTrend}>
                      <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                      <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                      <Tooltip />
                      <Legend />
                      <Line type="monotone" dataKey="createdCount" name="Created" stroke="#4F46E5" strokeWidth={2} />
                      <Line type="monotone" dataKey="completedCount" name="Completed" stroke="#10B981" strokeWidth={2} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </SectionCard>
            </div>

            <SectionCard title="Workload by Assignee">
              {analytics.workloadByAssignee.length === 0 ? (
                <p className="text-xs text-slate-500">No assigned tasks found.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="text-xs text-slate-500 uppercase border-b border-slate-200">
                      <tr>
                        <th className="py-2 pr-4">Assignee</th>
                        <th className="py-2 px-3">Total Assigned</th>
                        <th className="py-2 px-3">Active</th>
                        <th className="py-2 px-3">Completed</th>
                        <th className="py-2 pl-3">Overdue</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {analytics.workloadByAssignee.map((row) => (
                        <tr key={row.membershipId}>
                          <td className="py-2.5 pr-4 font-semibold text-slate-900">{row.fullName}</td>
                          <td className="py-2.5 px-3">{row.totalAssigned}</td>
                          <td className="py-2.5 px-3">{row.activeCount}</td>
                          <td className="py-2.5 px-3 text-emerald-700 font-medium">{row.completedCount}</td>
                          <td className={`py-2.5 pl-3 font-medium ${row.overdueCount > 0 ? 'text-rose-600' : 'text-slate-500'}`}>
                            {row.overdueCount}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </SectionCard>
          </>
        )}
      </div>
    </AppShell>
  );
}
