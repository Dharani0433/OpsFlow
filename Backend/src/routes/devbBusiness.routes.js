import { Router } from 'express';
import {
  authenticateSession as defaultAuthenticateSession,
  createAuthenticateSessionMiddleware,
  requireCsrfProtection as defaultRequireCsrfProtection,
} from '../middleware/auth.middleware.js';
import { createRequireWorkspaceAccessMiddleware } from '../contracts/workspaceAuth.contract.js';
import { validateRequest, requireJsonContentType } from '../middleware/validateRequest.js';
import {
  updateTeamMemberSchema,
  UPDATE_TEAM_MEMBER_VALIDATION_POLICY,
} from '../validators/team.validator.js';
import {
  createIssueSchema,
  CREATE_ISSUE_VALIDATION_POLICY,
  updateIssueSchema,
  UPDATE_ISSUE_VALIDATION_POLICY,
} from '../validators/issue.validator.js';
import {
  createIncidentSchema,
  CREATE_INCIDENT_VALIDATION_POLICY,
  updateIncidentSchema,
  UPDATE_INCIDENT_VALIDATION_POLICY,
} from '../validators/incident.validator.js';
import { createTeamControllers } from '../controllers/team.controller.js';
import { createIssueControllers } from '../controllers/issue.controller.js';
import { createIncidentControllers } from '../controllers/incident.controller.js';
import { createNotificationControllers } from '../controllers/notification.controller.js';
import { createDashboardControllers } from '../controllers/dashboard.controller.js';

/**
 * Factory creating OpsFlow's Developer B business router
 * (Team Management, Issues, Incidents, Persisted Notifications, Team Lead & Developer Dashboards).
 *
 * @param {Object} [dependencies]
 */
export function createDevbBusinessRouter(dependencies = {}) {
  const router = Router();

  const authMiddleware = dependencies.getAuthenticatedSessionFn
    ? createAuthenticateSessionMiddleware({
        getAuthenticatedSessionFn: dependencies.getAuthenticatedSessionFn,
      })
    : defaultAuthenticateSession;

  const csrfMiddleware = dependencies.csrfProtectionMiddleware || defaultRequireCsrfProtection;

  const workspaceAccessMiddleware = createRequireWorkspaceAccessMiddleware({
    resolveMembershipFn: dependencies.resolveMembershipFn,
  });

  const teamCtrl = createTeamControllers({ teamService: dependencies.teamService });
  const issueCtrl = createIssueControllers({ issueService: dependencies.issueService });
  const incidentCtrl = createIncidentControllers({
    incidentService: dependencies.incidentService,
  });
  const notificationCtrl = createNotificationControllers({
    notificationService: dependencies.notificationService,
  });
  const dashCtrl = createDashboardControllers({
    roleDashboardService: dependencies.roleDashboardService,
  });

  const protectRead = [authMiddleware, workspaceAccessMiddleware];
  const protectMutation = [csrfMiddleware, authMiddleware, workspaceAccessMiddleware];
  const protectJsonMutation = [
    csrfMiddleware,
    authMiddleware,
    workspaceAccessMiddleware,
    requireJsonContentType(),
  ];

  // Team Management
  router.get('/team/members', ...protectRead, teamCtrl.listTeamMembersController);
  router.get('/team/members/:membershipId', ...protectRead, teamCtrl.getTeamMemberDetailsController);
  router.patch(
    '/team/members/:membershipId',
    ...protectJsonMutation,
    validateRequest(updateTeamMemberSchema, UPDATE_TEAM_MEMBER_VALIDATION_POLICY),
    teamCtrl.updateTeamMemberController
  );

  // Issue & Bug Tracking
  router.get('/issues', ...protectRead, issueCtrl.listIssuesController);
  router.post(
    '/issues',
    ...protectJsonMutation,
    validateRequest(createIssueSchema, CREATE_ISSUE_VALIDATION_POLICY),
    issueCtrl.createIssueController
  );
  router.get('/issues/:issueId', ...protectRead, issueCtrl.getIssueDetailsController);
  router.patch(
    '/issues/:issueId',
    ...protectJsonMutation,
    validateRequest(updateIssueSchema, UPDATE_ISSUE_VALIDATION_POLICY),
    issueCtrl.updateIssueController
  );

  // Incident Management
  router.get('/incidents', ...protectRead, incidentCtrl.listIncidentsController);
  router.post(
    '/incidents',
    ...protectJsonMutation,
    validateRequest(createIncidentSchema, CREATE_INCIDENT_VALIDATION_POLICY),
    incidentCtrl.createIncidentController
  );
  router.get('/incidents/:incidentId', ...protectRead, incidentCtrl.getIncidentDetailsController);
  router.patch(
    '/incidents/:incidentId',
    ...protectJsonMutation,
    validateRequest(updateIncidentSchema, UPDATE_INCIDENT_VALIDATION_POLICY),
    incidentCtrl.updateIncidentController
  );

  // Persisted Notifications
  router.get('/notifications', ...protectRead, notificationCtrl.listNotificationsController);
  router.get(
    '/notifications/unread-count',
    ...protectRead,
    notificationCtrl.getUnreadCountController
  );
  router.post(
    '/notifications/:notificationId/read',
    ...protectMutation,
    notificationCtrl.markNotificationReadController
  );
  router.post(
    '/notifications/read-all',
    ...protectMutation,
    notificationCtrl.markAllNotificationsReadController
  );

  // TEAM_LEAD & DEVELOPER Role Dashboards
  router.get('/dashboards/team-lead', ...protectRead, dashCtrl.getTeamLeadDashboardController);
  router.get('/dashboards/developer', ...protectRead, dashCtrl.getDeveloperDashboardController);

  return router;
}

const devbBusinessRoutes = createDevbBusinessRouter();

export default devbBusinessRoutes;
