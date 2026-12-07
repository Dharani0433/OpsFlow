import * as defaultTeamService from '../services/team.service.js';

export function createTeamControllers(dependencies = {}) {
  const teamService = dependencies.teamService || defaultTeamService;

  return {
    async listTeamMembersController(req, res, next) {
      try {
        const data = await teamService.listTeamMembers(req.workspace, req.query);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async getTeamMemberDetailsController(req, res, next) {
      try {
        const member = await teamService.getTeamMemberDetails(
          req.workspace,
          req.params.membershipId
        );
        return res.status(200).json({ success: true, data: member });
      } catch (err) {
        return next(err);
      }
    },

    async updateTeamMemberController(req, res, next) {
      try {
        const member = await teamService.updateTeamMember(
          req.workspace,
          req.params.membershipId,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: 'Workspace member updated successfully.',
          data: member,
        });
      } catch (err) {
        return next(err);
      }
    },
  };
}
