import * as defaultProjectService from '../services/project.service.js';

export function createProjectControllers(dependencies = {}) {
  const projectService = dependencies.projectService || defaultProjectService;

  return {
    async listProjectsController(req, res, next) {
      try {
        const data = await projectService.listProjects(req.workspace, req.query);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async createProjectController(req, res, next) {
      try {
        const data = await projectService.createProject(req.workspace, req.validatedBody);
        return res.status(201).json({
          success: true,
          message: 'Project created successfully.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async getProjectDetailsController(req, res, next) {
      try {
        const data = await projectService.getProjectDetails(req.workspace, req.params.projectId);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async updateProjectController(req, res, next) {
      try {
        const data = await projectService.updateProject(
          req.workspace,
          req.params.projectId,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: 'Project updated successfully.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async archiveProjectController(req, res, next) {
      try {
        const data = await projectService.archiveProject(req.workspace, req.params.projectId);
        return res.status(200).json({
          success: true,
          message: 'Project archived successfully.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async assignProjectMemberController(req, res, next) {
      try {
        const data = await projectService.assignProjectMember(
          req.workspace,
          req.params.projectId,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: 'Project member updated successfully.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async removeProjectMemberController(req, res, next) {
      try {
        const data = await projectService.removeProjectMember(
          req.workspace,
          req.params.projectId,
          req.params.membershipId
        );
        return res.status(200).json({
          success: true,
          message: 'Project member removed.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async listEligibleMembersController(req, res, next) {
      try {
        const items = await projectService.listEligibleWorkspaceMembers(req.workspace);
        return res.status(200).json({
          success: true,
          data: { items },
        });
      } catch (err) {
        return next(err);
      }
    },
  };
}
