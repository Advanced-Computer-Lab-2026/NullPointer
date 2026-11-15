import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/financialRecord.controller.js';
import { ROLES, SETTLEMENT_OPTION_VALUES, FINANCIAL_RECORD_STATUS_VALUES } from '../config/constants.js';

// Extra-hours financial records (REQ-098/099/100). Mounted automatically at /api/financial-records.
// Owner: Omar Elhousseiny.
const router = Router();

const END_BEFORE_START = 'End date must be on or after the start date';

// Unknown query keys are rejected (400), not stripped.
const listQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  q: Joi.string().trim().allow('').max(100).messages({ 'string.max': 'Search must be at most 100 characters' }),
  option: Joi.string()
    .valid(...SETTLEMENT_OPTION_VALUES)
    .messages({ 'any.only': 'Settlement option must be pay_now or next_installment' }),
  status: Joi.string()
    .valid(...FINANCIAL_RECORD_STATUS_VALUES)
    .messages({ 'any.only': `Status must be one of ${FINANCIAL_RECORD_STATUS_VALUES.join(', ')}` }),
  from: Joi.date().iso().messages({ 'date.format': 'Start date must be a valid date', 'date.base': 'Start date must be a valid date' }),
  to: Joi.date()
    .iso()
    .when('from', { is: Joi.exist(), then: Joi.date().min(Joi.ref('from')).messages({ 'date.min': END_BEFORE_START }) })
    .messages({ 'date.format': 'End date must be a valid date', 'date.base': 'End date must be a valid date', 'date.min': END_BEFORE_START }),
}).prefs({ stripUnknown: false });

router.use(authenticate);

// REQ-098/099/100: Coordinators and Administrators see every extra-hours financial record
router.get('/', authorize(ROLES.COORDINATOR, ROLES.ADMINISTRATOR), validate(listQuery, 'query'), controller.list);

export default router;
