import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import * as controller from '../controllers/financialRecord.controller.js';
import { ROLES, SETTLEMENT_OPTION_VALUES, FINANCIAL_RECORD_STATUS_VALUES } from '../config/constants.js';

// Extra-hours financial records (REQ-098 to REQ-101, REQ-127). Mounted automatically at /api/financial-records.
// Owner: Omar Elhousseiny.
const router = Router();

const END_BEFORE_START = 'End date must be on or after the start date';

// Filters shared by the list and the export. Unknown query keys are rejected (400), not stripped.
const filterKeys = {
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
};

const listQuery = Joi.object({
  page: Joi.number().integer().min(1),
  limit: Joi.number().integer().min(1).max(100),
  ...filterKeys,
}).prefs({ stripUnknown: false });

// The export has no paging: page and limit are unknown keys here (400).
const exportQuery = Joi.object(filterKeys).prefs({ stripUnknown: false });

const idParams = Joi.object({
  id: Joi.string().hex().length(24).required().messages({ 'string.hex': 'Invalid financial record id', 'string.length': 'Invalid financial record id' }),
}).prefs({ stripUnknown: false });

router.use(authenticate);

const STAFF_READERS = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR];

// REQ-098/099/100: Coordinators and Administrators see every extra-hours financial record
router.get('/', authorize(...STAFF_READERS), validate(listQuery, 'query'), controller.list);
// REQ-127: the same filters as a CSV download (declared before /:id)
router.get('/export', authorize(...STAFF_READERS), validate(exportQuery, 'query'), controller.exportCsv);
// REQ-101: one record's details
router.get('/:id', authorize(...STAFF_READERS), validate(idParams, 'params'), controller.getById);

export default router;
