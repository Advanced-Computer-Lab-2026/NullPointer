import Joi from 'joi';

// REQ-006: pagination for the students list. Unknown query params are stripped by `validate`.
// REQ-007 (search) and REQ-008 (filters) add their params here.
export const listStudentsQuery = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});
