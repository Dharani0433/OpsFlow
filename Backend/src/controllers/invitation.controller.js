import * as defaultInvitationService from '../services/invitation.service.js';

/**
 * Factory creating HTTP controllers for employee invitation lifecycle endpoints.
 *
 * @param {Object} [dependencies]
 */
export function createInvitationControllers(dependencies = {}) {
  const invitationService = dependencies.invitationService || defaultInvitationService;

  return {
    async createInvitationController(req, res, next) {
      try {
        const result = await invitationService.createInvitation(req.workspace, req.validatedBody);
        return res.status(201).json({
          success: true,
          message: result.emailSent
            ? 'Invitation created and emailed successfully.'
            : 'Invitation created, but email delivery failed.',
          data: result,
        });
      } catch (err) {
        return next(err);
      }
    },

    async listInvitationsController(req, res, next) {
      try {
        const invitations = await invitationService.listInvitations(req.workspace, req.query);
        return res.status(200).json({
          success: true,
          data: { invitations },
        });
      } catch (err) {
        return next(err);
      }
    },

    async revokeInvitationController(req, res, next) {
      try {
        const result = await invitationService.revokeInvitation(
          req.workspace,
          req.params.invitationId
        );
        return res.status(200).json({
          success: true,
          message: 'Invitation revoked successfully.',
          data: result,
        });
      } catch (err) {
        return next(err);
      }
    },

    async previewInvitationController(req, res, next) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      try {
        const preview = await invitationService.previewInvitation(req.query?.token);
        return res.status(200).json({
          success: true,
          data: preview,
        });
      } catch (err) {
        return next(err);
      }
    },

    async acceptInvitationExistingController(req, res, next) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      try {
        const result = await invitationService.acceptInvitationAsAuthenticatedUser(
          req.auth?.user,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: `You have joined ${result.organization.name}.`,
          data: result,
        });
      } catch (err) {
        return next(err);
      }
    },

    async acceptInvitationNewUserController(req, res, next) {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      try {
        const result = await invitationService.acceptInvitationForNewUser(req.validatedBody);
        return res.status(201).json({
          success: true,
          message:
            result.verificationEmailSent === false
              ? 'Account created and invitation accepted, but verification email delivery failed. Please request a new verification email.'
              : 'Account created and invitation accepted. Please verify your email before signing in.',
          data: result,
        });
      } catch (err) {
        return next(err);
      }
    },
  };
}
