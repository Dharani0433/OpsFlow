import * as defaultDashboardService from '../services/dashboard.service.js';
import * as defaultAnalyticsService from '../services/analytics.service.js';
import * as defaultRoleDashboardService from '../services/roleDashboard.service.js';

export function createDashboardControllers(dependencies = {}) {
  const dashboardService = dependencies.dashboardService || defaultDashboardService;
  const analyticsService = dependencies.analyticsService || defaultAnalyticsService;
  const roleDashboardService =
    dependencies.roleDashboardService || defaultRoleDashboardService;

  return {
    async getDashboardOverviewController(req, res, next) {
      try {
        const data = await dashboardService.getDashboardOverview(req.workspace);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async getTeamLeadDashboardController(req, res, next) {
      try {
        const data = await roleDashboardService.getTeamLeadDashboard(req.workspace);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async getDeveloperDashboardController(req, res, next) {
      try {
        const data = await roleDashboardService.getDeveloperDashboard(req.workspace);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async getAnalyticsController(req, res, next) {
      try {
        const data = await analyticsService.getAnalytics(req.workspace, req.query);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },
  };
}
