import * as defaultIncidentService from '../services/incident.service.js';

export function createIncidentControllers(dependencies = {}) {
  const incidentService = dependencies.incidentService || defaultIncidentService;

  return {
    async listIncidentsController(req, res, next) {
      try {
        const data = await incidentService.listIncidents(req.workspace, req.query);
        return res.status(200).json({ success: true, data });
      } catch (err) {
        return next(err);
      }
    },

    async createIncidentController(req, res, next) {
      try {
        const incident = await incidentService.createIncident(req.workspace, req.validatedBody);
        return res.status(201).json({
          success: true,
          message: 'Incident declared successfully.',
          data: incident,
        });
      } catch (err) {
        return next(err);
      }
    },

    async getIncidentDetailsController(req, res, next) {
      try {
        const incident = await incidentService.getIncidentDetails(
          req.workspace,
          req.params.incidentId
        );
        return res.status(200).json({ success: true, data: incident });
      } catch (err) {
        return next(err);
      }
    },

    async updateIncidentController(req, res, next) {
      try {
        const incident = await incidentService.updateIncident(
          req.workspace,
          req.params.incidentId,
          req.validatedBody
        );
        return res.status(200).json({
          success: true,
          message: 'Incident updated successfully.',
          data: incident,
        });
      } catch (err) {
        return next(err);
      }
    },
  };
}
