import * as defaultNotificationService from '../services/notification.service.js';

export function createNotificationControllers(dependencies = {}) {
  const notificationService =
    dependencies.notificationService || defaultNotificationService;

  return {
    async listNotificationsController(req, res, next) {
      try {
        const data = await notificationService.listNotifications(req.workspace, req.query);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async getUnreadCountController(req, res, next) {
      try {
        const data = await notificationService.getUnreadCount(req.workspace);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async markNotificationReadController(req, res, next) {
      try {
        const notification = await notificationService.markNotificationAsRead(
          req.workspace,
          req.params.notificationId
        );
        return res.status(200).json({ success: true, data: notification });
      } catch (err) {
        return next(err);
      }
    },

    async markAllNotificationsReadController(req, res, next) {
      try {
        const data = await notificationService.markAllNotificationsAsRead(req.workspace);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },
  };
}
