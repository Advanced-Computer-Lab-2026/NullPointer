import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import Joi from 'joi';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import { ROLE_VALUES } from '../config/constants.js';
import { env } from '../config/env.js';
import { ask, confirm } from '../controllers/ask-wovn.controller.js';

const router = Router();

// Correlate every Ask Wovn HTTP outcome, including middleware validation failures.
function traceRequest(_req, res, next) {
  const traceId = randomUUID();
  const started = Date.now();
  res.locals.askWovnTraceId = traceId;
  res.set('x-ask-wovn-trace-id', traceId);
  // Record the final HTTP status without logging the question or response body.
  function logCompletion() {
    if (!env.isTest)
      console.info(
        'Ask Wovn HTTP:',
        JSON.stringify({ traceId, status: res.statusCode, durationMs: Date.now() - started }),
      );
  }
  res.once('finish', logCompletion);
  next();
}

// Identify invalid fields even when Joi stops the request before the controller.
function traceRouteError(error, _req, res, next) {
  const fields = [];
  if (Array.isArray(error.details)) {
    for (const detail of error.details) fields.push(detail.path);
  }
  if (!env.isTest && error.statusCode === 400)
    console.warn(
      'Ask Wovn validation:',
      JSON.stringify({ traceId: res.locals.askWovnTraceId, fields }),
    );
  next(error);
}

const body = Joi.object({
  question: Joi.string().trim().min(1).max(1000).required(),
  history: Joi.array()
    .items(
      Joi.object({
        type: Joi.string().valid('user', 'assistant').required(),
        content: Joi.string().min(1).max(2000).required(),
      }).unknown(false),
    )
    .max(12)
    .default([]),
});
const confirmationBody = Joi.object({ token: Joi.string().trim().min(1).max(2000).required() });

router.use(traceRequest);
router.post('/', authenticate, authorize(...ROLE_VALUES), validate(body), ask);
router.post(
  '/confirm',
  authenticate,
  authorize(...ROLE_VALUES),
  validate(confirmationBody),
  confirm,
);
router.use(traceRouteError);

export default router;
