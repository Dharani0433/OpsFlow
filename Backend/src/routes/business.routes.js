import { Router } from 'express';
import {
  authenticateSession as defaultAuthenticateSession,
  createAuthenticateSessionMiddleware,
  requireCsrfProtection as defaultRequireCsrfProtection,
} from '../middleware/auth.middleware.js';
import {
  createRequireWorkspaceAccessMiddleware,
} from '../contracts/workspaceAuth.contract.js';
import { validateRequest, requireJsonContentType } from '../middleware/validateRequest.js';
import {
  createProjectSchema,
  CREATE_PROJECT_VALIDATION_POLICY,
  updateProjectSchema,
  UPDATE_PROJECT_VALIDATION_POLICY,
  projectMemberSchema,
  PROJECT_MEMBER_VALIDATION_POLICY,
} from '../validators/project.validator.js';
import {
  createTaskSchema,
  CREATE_TASK_VALIDATION_POLICY,
  updateTaskSchema,
  UPDATE_TASK_VALIDATION_POLICY,
  transitionTaskSchema,
  TRANSITION_TASK_VALIDATION_POLICY,
  taskCommentSchema,
  TASK_COMMENT_VALIDATION_POLICY,
} from '../validators/task.validator.js';
import { createProjectControllers } from '../controllers/project.controller.js';
import { createTaskControllers } from '../controllers/task.controller.js';
import { createDashboardControllers } from '../controllers/dashboard.controller.js';

/**
 * Factory creating OpsFlow's core business router (Projects, Tasks, Dashboards, Analytics).
 *
 * Security pipeline:
 * - State-changing endpoints enforce `requireCsrfProtection` before session/workspace checks.
 * - Every endpoint enforces `authenticateSession` -> `requireWorkspaceAccess` (fail-closed DI contract).
 * - JSON body endpoints enforce `requireJsonContentType()` and `validateRequest` allowlists.
 *
 * @param {Object} [dependencies]
 */
export function createBusinessRouter(dependencies = {}) {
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

  const projectCtrl = createProjectControllers({
    projectService: dependencies.projectService,
  });
  const taskCtrl = createTaskControllers({
    taskService: dependencies.taskService,
  });
  const dashCtrl = createDashboardControllers({
    dashboardService: dependencies.dashboardService,
    analyticsService: dependencies.analyticsService,
  });

  // Shared read vs mutation guards
  const protectRead = [authMiddleware, workspaceAccessMiddleware];
  const protectMutation = [csrfMiddleware, authMiddleware, workspaceAccessMiddleware];
  const protectJsonMutation = [
    csrfMiddleware,
    authMiddleware,
    workspaceAccessMiddleware,
    requireJsonContentType(),
  ];

  // Projects
  router.get('/projects', ...protectRead, projectCtrl.listProjectsController);
  router.get('/projects/eligible-members', ...protectRead, projectCtrl.listEligibleMembersController);
  router.post(
    '/projects',
    ...protectJsonMutation,
    validateRequest(createProjectSchema, CREATE_PROJECT_VALIDATION_POLICY),
    projectCtrl.createProjectController
  );
  router.get('/projects/:projectId', ...protectRead, projectCtrl.getProjectDetailsController);
  router.patch(
    '/projects/:projectId',
    ...protectJsonMutation,
    validateRequest(updateProjectSchema, UPDATE_PROJECT_VALIDATION_POLICY),
    projectCtrl.updateProjectController
  );
  router.post('/projects/:projectId/archive', ...protectMutation, projectCtrl.archiveProjectController);
  router.post(
    '/projects/:projectId/members',
    ...protectJsonMutation,
    validateRequest(projectMemberSchema, PROJECT_MEMBER_VALIDATION_POLICY),
    projectCtrl.assignProjectMemberController
  );
  router.delete(
    '/projects/:projectId/members/:membershipId',
    ...protectMutation,
    projectCtrl.removeProjectMemberController
  );

  // Project-scoped and Workspace-scoped Tasks
  router.get('/projects/:projectId/tasks', ...protectRead, taskCtrl.listProjectTasksController);
  router.post(
    '/projects/:projectId/tasks',
    ...protectJsonMutation,
    validateRequest(createTaskSchema, CREATE_TASK_VALIDATION_POLICY),
    taskCtrl.createTaskController
  );
  router.get('/tasks', ...protectRead, taskCtrl.listWorkspaceTasksController);
  router.get('/tasks/:taskId', ...protectRead, taskCtrl.getTaskDetailsController);
  router.patch(
    '/tasks/:taskId',
    ...protectJsonMutation,
    validateRequest(updateTaskSchema, UPDATE_TASK_VALIDATION_POLICY),
    taskCtrl.updateTaskController
  );
  router.post(
    '/tasks/:taskId/transition',
    ...protectJsonMutation,
    validateRequest(transitionTaskSchema, TRANSITION_TASK_VALIDATION_POLICY),
    taskCtrl.transitionTaskController
  );
  router.post(
    '/tasks/:taskId/comments',
    ...protectJsonMutation,
    validateRequest(taskCommentSchema, TASK_COMMENT_VALIDATION_POLICY),
    taskCtrl.addTaskCommentController
  );

  // Owner & Project Manager Dashboards + Analytics
  router.get('/dashboards/overview', ...protectRead, dashCtrl.getDashboardOverviewController);
  router.get('/analytics', ...protectRead, dashCtrl.getAnalyticsController);

  return router;
}

const businessRoutes = createBusinessRouter();

export default businessRoutes;
