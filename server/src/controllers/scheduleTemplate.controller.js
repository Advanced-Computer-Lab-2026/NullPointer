import { asyncHandler } from '../utils/asyncHandler.js';
import * as scheduleTemplateService from '../services/scheduleTemplate.service.js';

export const listTerms = asyncHandler(async (_req, res) => {
  const terms = await scheduleTemplateService.listTerms();
  res.json({ success: true, data: terms });
});

export const getOptions = asyncHandler(async (req, res) => {
  const options = await scheduleTemplateService.getTemplateOptions(req.query);
  res.json({ success: true, data: options });
});

export const listTemplates = asyncHandler(async (req, res) => {
  const templates = await scheduleTemplateService.listTemplates(req.query);
  res.json({ success: true, data: templates });
});

export const createTemplate = asyncHandler(async (req, res) => {
  const template = await scheduleTemplateService.createTemplate(req.body, req.user._id);
  res.status(201).json({ success: true, data: template });
});

// GET /:id - one template with its picks and whether students already use it (REQ-029).
export const getTemplate = asyncHandler(async (req, res) => {
  const template = await scheduleTemplateService.getTemplate(req.params.id);
  res.json({ success: true, data: template });
});

// PATCH /:id - replaces the picks and sets draft or published status (REQ-029).
export const updateTemplate = asyncHandler(async (req, res) => {
  const template = await scheduleTemplateService.updateTemplate(req.params.id, req.body);
  res.json({ success: true, data: template });
});
