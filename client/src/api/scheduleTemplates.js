import http from './http';

// GET /api/schedule-templates/terms -> terms to build templates for (REQ-028)
export const getTemplateTerms = () =>
  http.get('/schedule-templates/terms').then((res) => res.data.data);

// GET /api/schedule-templates/options?term&major&semester -> courses, session plans and slots (REQ-028)
export const getTemplateOptions = (params) =>
  http.get('/schedule-templates/options', { params }).then((res) => res.data.data);

// GET /api/schedule-templates?term -> templates of a term (REQ-028)
export const getScheduleTemplates = (params) =>
  http.get('/schedule-templates', { params }).then((res) => res.data.data);

// POST /api/schedule-templates -> create a draft or published template (REQ-028)
export const createScheduleTemplate = (body) =>
  http.post('/schedule-templates', body).then((res) => res.data.data);

// GET /api/schedule-templates/:id -> one template with its picks and inUse flag (REQ-029)
export const getScheduleTemplate = (id) =>
  http.get(`/schedule-templates/${id}`).then((res) => res.data.data);

// PATCH /api/schedule-templates/:id -> change the picks and draft/published status (REQ-029)
export const updateScheduleTemplate = (id, body) =>
  http.patch(`/schedule-templates/${id}`, body).then((res) => res.data.data);
