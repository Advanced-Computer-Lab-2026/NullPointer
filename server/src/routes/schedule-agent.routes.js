import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { ROLES } from '../config/constants.js';
import { env } from '../config/env.js';
import { authenticate } from '../middleware/authenticate.js';
import { authorize } from '../middleware/authorize.js';
import { validate } from '../middleware/validate.js';
import {
  agentActionParams,
  agentDecisionBody,
  agentMessageBody,
  agentStudentParams,
} from '../middleware/scheduleAgent.validation.js';
import * as controller from '../controllers/scheduleAgent.controller.js';

// Mounted automatically at /api/schedule-agent. Schedule agent (extra feature), Advisor only: the service also checks
// that the advisor is assigned to the student. Owner: Youssef Rafik.
const router = Router();

// AI calls cost time and money: at most 20 messages or automatic drafts a minute per advisor.
const agentLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 20,
  standardHeaders: true,
  legacyHeaders: false,
  skip: () => env.isTest,
  keyGenerator: (req) => String(req.user?._id ?? 'anonymous'),
  message: {
    success: false,
    message: 'Too many requests to the agent. Wait a minute and try again.',
  },
});

const advisorOnly = [authenticate, authorize(ROLES.ADVISOR)];

router.get(
  '/students/:studentId/conversation',
  ...advisorOnly,
  validate(agentStudentParams, 'params'),
  controller.openConversation,
);

router.delete(
  '/students/:studentId/conversation',
  ...advisorOnly,
  validate(agentStudentParams, 'params'),
  controller.clearConversation,
);

router.post(
  '/students/:studentId/auto-build',
  ...advisorOnly,
  agentLimiter,
  validate(agentStudentParams, 'params'),
  controller.autoBuild,
);

router.post(
  '/students/:studentId/messages',
  ...advisorOnly,
  agentLimiter,
  validate(agentStudentParams, 'params'),
  validate(agentMessageBody),
  controller.sendMessage,
);

router.post(
  '/students/:studentId/actions/:actionId',
  ...advisorOnly,
  validate(agentActionParams, 'params'),
  validate(agentDecisionBody),
  controller.decideAction,
);

export default router;
