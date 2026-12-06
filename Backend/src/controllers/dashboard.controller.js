import * as defaultDashboardService from '../services/dashboard.service.js';
import * as defaultAnalyticsService from '../services/analytics.service.js';

export function createDashboardControllers(dependencies = {}) {
  const dashboardService = dependencies.dashboardService || defaultDashboardService;
  const analyticsService = dependencies.analyticsService || defaultAnalyticsService;

  return {
    async getDashboardOverviewController(req, res, next) {
      try {
        const data = await dashboardService.getDashboardOverview(req.workspace);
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
