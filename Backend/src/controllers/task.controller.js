import * as defaultTaskService from '../services/task.service.js';

export function createTaskControllers(dependencies = {}) {
  const taskService = dependencies.taskService || defaultTaskService;

  return {
    async listProjectTasksController(req, res, next) {
      try {
        const data = await taskService.listTasks(req.workspace, req.query, req.params.projectId);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async listWorkspaceTasksController(req, res, next) {
      try {
        const data = await taskService.listTasks(req.workspace, req.query, null);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async createTaskController(req, res, next) {
      try {
        const data = await taskService.createTask(
          req.workspace,
          req.params.projectId,
          req.validatedBody
        );
        return res.status(201).json({
          success: true,
          message: 'Task created successfully.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async getTaskDetailsController(req, res, next) {
      try {
        const data = await taskService.getTaskDetails(req.workspace, req.params.taskId);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async updateTaskController(req, res, next) {
      try {
        const data = await taskService.updateTask(
          req.workspace,
          req.params.taskId,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: 'Task updated successfully.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async transitionTaskController(req, res, next) {
      try {
        const data = await taskService.transitionTaskStatus(
          req.workspace,
          req.params.taskId,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: 'Task status updated.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },

    async addTaskCommentController(req, res, next) {
      try {
        const data = await taskService.addTaskComment(
          req.workspace,
          req.params.taskId,
          req.validatedBody
        );
        return res.status(201).json({
          success: true,
          message: 'Comment added.',
          data,
        });
      } catch (err) {
        return next(err);
      }
    },
  };
}
