import { Router } from 'express';
import Joi from 'joi';
import { ROLES, GRADUATION_PLAN_STATUS_VALUES } from '../config/constants.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/graduationReview.controller.js';

const router = Router();
const STAFF = [ROLES.ADVISOR, ROLES.COORDINATOR];

// REQ-110 list, REQ-111 filters (status, advisor, submission date) and REQ-112 search text.
const listQuery = Joi.object({
  page: Joi.number().integer().min(1).optional(),
  limit: Joi.number().integer().min(1).max(100).optional(),
  status: Joi.string().valid(...GRADUATION_PLAN_STATUS_VALUES).optional(),
  advisor: Joi.string().hex().length(24).optional(),
  q: Joi.string().trim().max(100).optional(),
  submittedFrom: Joi.string().isoDate().optional(),
  submittedTo: Joi.string().isoDate().optional(),
});

const idParam = Joi.object({
  id: Joi.string().hex().length(24).required(),
});

router.get('/', authenticate, authorize(...STAFF), validate(listQuery, 'query'), controller.listReviews);
// Before /:id, so "advisors" is not read as an id. Only the Coordinator filters by advisor.
router.get('/advisors', authenticate, authorize(ROLES.COORDINATOR), controller.listAdvisors);
router.get('/:id', authenticate, authorize(...STAFF), validate(idParam, 'params'), controller.getReview);

export default router;