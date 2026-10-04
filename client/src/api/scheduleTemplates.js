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
