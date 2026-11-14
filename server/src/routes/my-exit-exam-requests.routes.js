import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/myExitExam.controller.js';
import { ROLES, EXIT_EXAM_STATUS_VALUES } from '../config/constants.js';

// REQ-115: the student's view of their own exit-exam requests. Mounted automatically at /api/my-exit-exam-requests.
// Owner: Abdulrahman Mohamed.
const router = Router();

const idParams = Joi.object({
  id: Joi.string().hex().length(24).required().messages({
    'string.hex': 'id must be a valid id',
    'string.length': 'id must be a valid id',
  }),
});
const listQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  status: Joi.string().valid(...EXIT_EXAM_STATUS_VALUES),
});

router.use(authenticate, authorize(ROLES.ADVISING_STUDENT));

router.get('/', validate(listQuery, 'query'), controller.list);
router.get('/:id', validate(idParams, 'params'), controller.getOne);

export default router;
