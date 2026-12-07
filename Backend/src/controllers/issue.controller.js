import * as defaultIssueService from '../services/issue.service.js';

export function createIssueControllers(dependencies = {}) {
  const issueService = dependencies.issueService || defaultIssueService;

  return {
    async listIssuesController(req, res, next) {
      try {
        const data = await issueService.listIssues(req.workspace, req.query);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async createIssueController(req, res, next) {
      try {
        const issue = await issueService.createIssue(req.workspace, req.validatedBody);
        return res.status(201).json({
          success: true,
          message: 'Issue logged successfully.',
          data: issue,
        });
      } catch (err) {
        return next(err);
      }
    },

    async getIssueDetailsController(req, res, next) {
      try {
        const issue = await issueService.getIssueDetails(req.workspace, req.params.issueId);
        return res.status(200).json({ success: true, data: issue });
      } catch (err) {
        return next(err);
      }
    },

    async updateIssueController(req, res, next) {
      try {
        const issue = await issueService.updateIssue(
          req.workspace,
          req.params.issueId,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: 'Issue updated successfully.',
          data: issue,
        });
      } catch (err) {
        return next(err);
      }
    },
  };
}
