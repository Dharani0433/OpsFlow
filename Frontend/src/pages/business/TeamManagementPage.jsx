import React, { useCallback, useEffect, useMemo, useState } from 'react';
import AppShell from '../../layouts/AppShell';
import { useAuth } from '../../context/AuthContext';
import { useWorkspace, WORKSPACE_ROLES } from '../../context/WorkspaceContext';
import { authApi } from '../../services/apiClient';
import { validateEmail } from '../../utils/authValidation';
import {
  EmptyState,
  ErrorState,
  LoadingState,
  SectionCard,
  StatCard,
} from '../../components/business/StatePanels';
import { RoleBadge } from '../../components/business/StatusBadges';

function formatApiError(err, fallback) {
  if (Array.isArray(err?.errors) && err.errors.length > 0 && err.errors[0]?.message) {
    return err.errors[0].message;
  }
  return err?.message || fallback;
}

const ROLE_OPTIONS = [
  { value: '', label: 'All Roles' },
  { value: 'OWNER', label: 'Owner' },
  { value: 'PROJECT_MANAGER', label: 'Project Manager' },
  { value: 'TEAM_LEAD', label: 'Team Lead' },
  { value: 'DEVELOPER', label: 'Developer' },
];

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'SUSPENDED', label: 'Suspended' },
];

const INVITE_STATUS_STYLES = {
  PENDING: 'bg-amber-50 text-amber-700 border-amber-200',
  ACCEPTED: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  REVOKED: 'bg-slate-100 text-slate-600 border-slate-200',
  EXPIRED: 'bg-rose-50 text-rose-700 border-rose-200',
};

const MEMBER_STATUS_STYLES = {
  ACTIVE: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  SUSPENDED: 'bg-rose-50 text-rose-700 border-rose-200',
};

export default function TeamManagementPage() {
  const { user } = useAuth();
  const { organizationId, role } = useWorkspace();

  const isOwner = role === WORKSPACE_ROLES.OWNER;

  // Team directory state
  const [members, setMembers] = useState([]);
  const [pagination, setPagination] = useState({ page: 1, limit: 25, total: 0, totalPages: 0 });
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [loadingMembers, setLoadingMembers] = useState(true);
  const [membersError, setMembersError] = useState(null);

  // Selected member edit drawer/modal
  const [selectedMember, setSelectedMember] = useState(null);
  const [memberDetailLoading, setMemberDetailLoading] = useState(false);
  const [editRole, setEditRole] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [savingMember, setSavingMember] = useState(false);
  const [editMemberError, setEditMemberError] = useState(null);

  // Invitations state
  const [invitations, setInvitations] = useState([]);
  const [loadingInvites, setLoadingInvites] = useState(true);
  const [invitesError, setInvitesError] = useState(null);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState('DEVELOPER');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [inviteFeedback, setInviteFeedback] = useState(null);
  const [revokingId, setRevokingId] = useState(null);

  const invitableRoles = useMemo(() => {
    const base = [
      { value: 'TEAM_LEAD', label: 'Team Lead' },
      { value: 'DEVELOPER', label: 'Developer' },
    ];
    if (isOwner) {
      return [{ value: 'PROJECT_MANAGER', label: 'Project Manager' }, ...base];
    }
    return base;
  }, [isOwner]);

  const editableRoles = invitableRoles;

  const loadMembers = useCallback(
    async (page = 1) => {
      if (!organizationId) return;
      setLoadingMembers(true);
      setMembersError(null);
      try {
        const res = await authApi.team.list(organizationId, {
          search: search.trim() || undefined,
          role: roleFilter || undefined,
          status: statusFilter || undefined,
          page,
          limit: 25,
        });
        setMembers(res?.data?.items || []);
        setPagination(res?.data?.pagination || { page: 1, limit: 25, total: 0, totalPages: 0 });
      } catch (err) {
        setMembersError(err?.message || 'Unable to load workspace members.');
      } finally {
        setLoadingMembers(false);
      }
    },
    [organizationId, search, roleFilter, statusFilter]
  );

  const loadInvitations = useCallback(async () => {
    if (!organizationId) return;
    setLoadingInvites(true);
    setInvitesError(null);
    try {
      const res = await authApi.invitations.list(organizationId);
      setInvitations(res?.data?.invitations || []);
    } catch (err) {
      setInvitesError(err?.message || 'Unable to load workspace invitations.');
    } finally {
      setLoadingInvites(false);
    }
  }, [organizationId]);

  useEffect(() => {
    loadMembers(1);
  }, [loadMembers]);

  useEffect(() => {
    loadInvitations();
  }, [loadInvitations]);

  const canManageMember = (target) => {
    if (!target) return false;
    if (target.userId === user?.id) return false;
    if (target.role === WORKSPACE_ROLES.OWNER) return false;
    if (!isOwner && target.role === WORKSPACE_ROLES.PROJECT_MANAGER) return false;
    return true;
  };

  const openMemberEditor = async (member) => {
    setSelectedMember(member);
    setEditRole(member.role);
    setEditStatus(member.status);
    setEditMemberError(null);
    setMemberDetailLoading(true);
    try {
      const res = await authApi.team.get(organizationId, member.id);
      if (res?.data) {
        setSelectedMember(res.data);
        setEditRole(res.data.role);
        setEditStatus(res.data.status);
      }
    } catch (err) {
      setEditMemberError(err?.message || 'Could not load full employee profile.');
    } finally {
      setMemberDetailLoading(false);
    }
  };

  const handleSaveMember = async (e) => {
    e.preventDefault();
    if (!selectedMember) return;

    const payload = {};
    if (editRole !== selectedMember.role) payload.role = editRole;
    if (editStatus !== selectedMember.status) payload.status = editStatus;

    if (Object.keys(payload).length === 0) {
      setSelectedMember(null);
      return;
    }

    setSavingMember(true);
    setEditMemberError(null);
    try {
      await authApi.team.update(organizationId, selectedMember.id, payload);
      setSelectedMember(null);
      await loadMembers(pagination.page);
    } catch (err) {
      setEditMemberError(formatApiError(err, 'Failed to update team member.'));
    } finally {
      setSavingMember(false);
    }
  };

  const handleCreateInvitation = async (e) => {
    e.preventDefault();
    const trimmedEmail = inviteEmail.trim();
    const emailErr = validateEmail(trimmedEmail);
    if (emailErr) {
      setInviteFeedback({ type: 'error', text: emailErr });
      return;
    }

    setCreatingInvite(true);
    setInviteFeedback(null);
    try {
      const res = await authApi.invitations.create(organizationId, {
        email: trimmedEmail,
        role: inviteRole,
      });
      setInviteEmail('');
      const emailSent = res?.data?.emailSent;
      setInviteFeedback({
        type: emailSent ? 'success' : 'warning',
        text: emailSent
          ? `Invitation created and email queued for ${trimmedEmail}.`
          : `Invitation created for ${trimmedEmail}, but email delivery could not be confirmed.`,
      });
      await loadInvitations();
    } catch (err) {
      setInviteFeedback({
        type: 'error',
        text: formatApiError(err, 'Unable to send invitation.'),
      });
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvitation = async (invitationId) => {
    setRevokingId(invitationId);
    setInviteFeedback(null);
    try {
      await authApi.invitations.revoke(organizationId, invitationId);
      setInviteFeedback({ type: 'success', text: 'Invitation revoked.' });
      await loadInvitations();
    } catch (err) {
      setInviteFeedback({ type: 'error', text: err?.message || 'Unable to revoke invitation.' });
    } finally {
      setRevokingId(null);
    }
  };

  const activeCount = members.filter((m) => m.status === 'ACTIVE').length;
  const pendingInvitesCount = invitations.filter((inv) => inv.status === 'PENDING').length;

  return (
    <AppShell breadcrumbs={[{ label: 'Team & Employees' }]}>
      <div className="flex flex-col gap-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900">Team &amp; Employee Management</h1>
            <p className="text-sm text-slate-500 mt-0.5">
              Manage workspace employee roles, membership status, and pending onboarding invitations.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            label="Visible Employees"
            value={pagination.total}
            subtitle={`${activeCount} active on this page`}
            icon="group"
            accent="indigo"
          />
          <StatCard
            label="Pending Invitations"
            value={pendingInvitesCount}
            subtitle="Single-use expiring invites"
            icon="mail"
            accent="amber"
          />
          <StatCard
            label="Your Access Scope"
            value={isOwner ? 'Owner' : 'Project Manager'}
            subtitle={
              isOwner
                ? 'Can manage PM, Team Lead, and Developer roles'
                : 'Can invite and manage Team Lead and Developer roles'
            }
            icon="admin_panel_settings"
            accent="emerald"
          />
        </div>

        {/* Employee Directory */}
        <SectionCard
          title="Employee Directory"
          subtitle="Search employees, review project coverage, and update authorized roles or access status"
        >
          <div className="flex flex-col md:flex-row gap-3 mb-4">
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search by employee name or email..."
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            />
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#4F46E5] focus:outline-none"
            >
              {ROLE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#4F46E5] focus:outline-none"
            >
              {STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          {loadingMembers ? (
            <LoadingState message="Loading employee directory..." />
          ) : membersError ? (
            <ErrorState message={membersError} onRetry={() => loadMembers(pagination.page)} />
          ) : members.length === 0 ? (
            <EmptyState
              icon="person_search"
              title="No matching employees"
              description="Adjust your search term or filter criteria, or invite a new employee below."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Employee</th>
                    <th className="py-2.5 px-3 font-semibold">Role</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Projects</th>
                    <th className="py-2.5 px-3 font-semibold">Joined</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {members.map((member) => {
                    const editable = canManageMember(member);
                    const isSelf = member.userId === user?.id;
                    return (
                      <tr key={member.id} className="hover:bg-slate-50/70">
                        <td className="py-3 pr-4">
                          <div className="font-medium text-slate-900">
                            {member.user?.fullName}
                            {isSelf && (
                              <span className="ml-2 text-[11px] font-semibold text-indigo-600 bg-indigo-50 px-1.5 py-0.5 rounded">
                                You
                              </span>
                            )}
                          </div>
                          <div className="text-xs text-slate-500">{member.user?.email}</div>
                        </td>
                        <td className="py-3 px-3">
                          <RoleBadge role={member.role} />
                        </td>
                        <td className="py-3 px-3">
                          <span
                            className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                              MEMBER_STATUS_STYLES[member.status] || 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {member.status}
                          </span>
                        </td>
                        <td className="py-3 px-3 text-slate-600">{member.projectCount ?? 0}</td>
                        <td className="py-3 px-3 text-xs text-slate-500">
                          {new Date(member.joinedAt).toLocaleDateString()}
                        </td>
                        <td className="py-3 pl-3 text-right">
                          <button
                            type="button"
                            onClick={() => openMemberEditor(member)}
                            disabled={!editable}
                            className="px-3 py-1.5 rounded-lg text-xs font-semibold border border-slate-300 text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed"
                            title={
                              editable
                                ? 'Edit member role or access status'
                                : 'Protected or outside your management scope'
                            }
                          >
                            Manage
                          </button>
                        </td>
                      </tr>
                    );
                  })}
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
                  onClick={() => loadMembers(pagination.page - 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Previous
                </button>
                <button
                  type="button"
                  disabled={pagination.page >= pagination.totalPages}
                  onClick={() => loadMembers(pagination.page + 1)}
                  className="px-2.5 py-1 rounded border border-slate-300 disabled:opacity-40"
                >
                  Next
                </button>
              </div>
            </div>
          )}
        </SectionCard>

        {/* Invite Employee & Pending Invitations */}
        <SectionCard
          title="Employee Invitations"
          subtitle="Send secure single-use workspace invitations. Owner memberships cannot be created via invitation."
        >
          <form onSubmit={handleCreateInvitation} className="flex flex-col md:flex-row gap-3 mb-4">
            <input
              type="email"
              required
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              placeholder="colleague@company.com"
              className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-[#4F46E5] focus:outline-none focus:ring-2 focus:ring-[#4F46E5]/20"
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value)}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white focus:border-[#4F46E5] focus:outline-none"
            >
              {invitableRoles.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={creatingInvite}
              className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-sm font-semibold hover:bg-indigo-700 disabled:opacity-60"
            >
              {creatingInvite ? 'Sending...' : 'Send Invitation'}
            </button>
          </form>

          {inviteFeedback && (
            <div
              className={`mb-4 px-3.5 py-2.5 rounded-lg text-sm border ${
                inviteFeedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                  : inviteFeedback.type === 'warning'
                  ? 'bg-amber-50 border-amber-200 text-amber-800'
                  : 'bg-rose-50 border-rose-200 text-rose-800'
              }`}
            >
              {inviteFeedback.text}
            </div>
          )}

          {loadingInvites ? (
            <LoadingState message="Loading invitations..." />
          ) : invitesError ? (
            <ErrorState message={invitesError} onRetry={loadInvitations} />
          ) : invitations.length === 0 ? (
            <EmptyState
              icon="outgoing_mail"
              title="No invitations yet"
              description="Send an invitation above to onboard a new employee into this workspace."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2.5 pr-4 font-semibold">Invited Email</th>
                    <th className="py-2.5 px-3 font-semibold">Assigned Role</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Invited By</th>
                    <th className="py-2.5 px-3 font-semibold">Expires</th>
                    <th className="py-2.5 pl-3 text-right font-semibold">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {invitations.map((inv) => (
                    <tr key={inv.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 pr-4 font-medium text-slate-900">{inv.email}</td>
                      <td className="py-2.5 px-3">
                        <RoleBadge role={inv.role} />
                      </td>
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium border ${
                            INVITE_STATUS_STYLES[inv.status] || 'bg-slate-100 text-slate-600 border-slate-200'
                          }`}
                        >
                          {inv.status}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-600">
                        {inv.invitedBy?.fullName || 'Workspace Admin'}
                      </td>
                      <td className="py-2.5 px-3 text-xs text-slate-500">
                        {new Date(inv.expiresAt).toLocaleString()}
                      </td>
                      <td className="py-2.5 pl-3 text-right">
                        {inv.status === 'PENDING' ? (
                          <button
                            type="button"
                            disabled={revokingId === inv.id}
                            onClick={() => handleRevokeInvitation(inv.id)}
                            className="px-3 py-1 rounded-lg text-xs font-semibold border border-rose-200 text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                          >
                            {revokingId === inv.id ? 'Revoking...' : 'Revoke'}
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </SectionCard>

        {/* Edit Member Modal */}
        {selectedMember && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
            <div className="w-full max-w-md rounded-xl bg-white shadow-xl border border-slate-200 p-6">
              <div className="flex items-start justify-between gap-3 mb-4">
                <div>
                  <h2 className="text-lg font-bold text-slate-900">Manage Employee</h2>
                  <p className="text-xs text-slate-500">
                    {selectedMember.user?.fullName} ({selectedMember.user?.email})
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedMember(null)}
                  className="p-1 text-slate-400 hover:text-slate-600"
                >
                  <span className="material-symbols-outlined text-[20px]">close</span>
                </button>
              </div>

              {memberDetailLoading ? (
                <LoadingState message="Loading employee details..." />
              ) : (
                <form onSubmit={handleSaveMember} className="flex flex-col gap-4">
                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Workspace Role
                    </label>
                    <select
                      value={editRole}
                      onChange={(e) => setEditRole(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      {editableRoles.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-slate-700 mb-1">
                      Membership Status
                    </label>
                    <select
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
                    >
                      <option value="ACTIVE">ACTIVE</option>
                      <option value="SUSPENDED">SUSPENDED</option>
                    </select>
                  </div>

                  {Array.isArray(selectedMember.projects) && selectedMember.projects.length > 0 && (
                    <div>
                      <p className="text-xs font-semibold text-slate-700 mb-1.5">
                        Assigned Projects ({selectedMember.projects.length})
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {selectedMember.projects.map((p) => (
                          <span
                            key={p.projectMembershipId}
                            className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-xs font-medium"
                          >
                            {p.code}: {p.name}
                          </span>
                        ))}
                      </div>
                    </div>
                  )}

                  {editMemberError && (
                    <div className="px-3 py-2 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-700">
                      {editMemberError}
                    </div>
                  )}

                  <div className="flex justify-end gap-2 pt-2">
                    <button
                      type="button"
                      onClick={() => setSelectedMember(null)}
                      className="px-3.5 py-2 rounded-lg border border-slate-300 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingMember}
                      className="px-4 py-2 rounded-lg bg-[#4F46E5] text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-60"
                    >
                      {savingMember ? 'Saving...' : 'Save Changes'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    </AppShell>
  );
}
