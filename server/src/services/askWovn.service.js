import { ROLES, BLOCKING_STEPS } from '../config/constants.js';
import { env } from '../config/env.js';
import { ApiError } from '../utils/ApiError.js';
import { getMyWeeklySchedule } from './schedule.service.js';
import { filterAdvisingStudents } from './advisingStudents.service.js';
import { getPendingWorkSummary, listPendingWorkStudents } from './dashboard.service.js';
import { listFinancialRecords } from './financialRecord.service.js';
import { listMyNotifications } from './notification.service.js';

const definitions = {
  my_schedule: {
    description: 'Read my visible weekly schedule and lab locations.',
    parameters: { type: 'object', properties: {} },
  },
  my_notifications: {
    description: 'Read my recent notifications.',
    parameters: { type: 'object', properties: {} },
  },
  my_students_payment: {
    description: 'List my assigned advising students waiting on payment choice or settlement.',
    parameters: { type: 'object', properties: {} },
  },
  pending_work: {
    description: 'Read coordinator pending work summary.',
    parameters: { type: 'object', properties: {} },
  },
  pending_students: {
    description: 'Read the first page of coordinator students awaiting action.',
    parameters: { type: 'object', properties: {} },
  },
  financial_records: {
    description: 'Read the first page of extra-hours financial records.',
    parameters: { type: 'object', properties: {} },
  },
};

const byRole = {
  [ROLES.NORMAL_STUDENT]: ['my_schedule', 'my_notifications'],
  [ROLES.ADVISING_STUDENT]: ['my_schedule', 'my_notifications'],
  [ROLES.ADVISOR]: ['my_students_payment', 'my_notifications'],
  [ROLES.COORDINATOR]: [
    'pending_work',
    'pending_students',
    'financial_records',
    'my_notifications',
  ],
  [ROLES.ADMINISTRATOR]: ['financial_records', 'my_notifications'],
};

// Return only source paths from the server's fixed allowlist, never model supplied links.
async function execute(name, user) {
  if (name === 'my_schedule')
    return { data: await getMyWeeklySchedule(user), source: '/my-schedule' };
  if (name === 'my_notifications') {
    return {
      data: await listMyNotifications(user._id, { limit: 10 }),
      source: '/?notifications=open',
    };
  }
  if (name === 'my_students_payment') {
    const steps = BLOCKING_STEPS.filter((step) =>
      ['Student payment choice', 'Awaiting settlement (next installment)'].includes(step),
    );
    const groups = await Promise.all(
      steps.map((blockingStep) =>
        filterAdvisingStudents({ advisor: String(user._id), blockingStep }),
      ),
    );
    return {
      data: groups.flat().map((student) => ({
        studentId: student.studentId,
        name: student.user?.fullName,
        blockingStep: student.blockingStep,
        path: `/advising-students/${student._id}`,
      })),
      source: '/advising-students',
    };
  }
  if (name === 'pending_work')
    return { data: await getPendingWorkSummary(), source: '/pending-work' };
  if (name === 'pending_students') {
    return {
      data: await listPendingWorkStudents({ awaiting: true }, { page: 1, limit: 20 }),
      source: '/pending-work',
    };
  }
  if (name === 'financial_records') {
    return {
      data: await listFinancialRecords({}, { page: 1, limit: 20 }),
      source: '/financial-records',
    };
  }
  throw ApiError.badRequest('Unknown Ask Wovn tool');
}

// Ask the Python model for one decision, with a short timeout and no credential forwarding.
async function decide(messages, tools, role) {
  let response;
  try {
    response = await fetch(`${env.aiUrl}/v1/turn`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, role, now: new Date().toISOString(), messages, tools }),
      signal: AbortSignal.timeout(15000),
    });
  } catch {
    throw new ApiError(503, 'Ask Wovn is unavailable');
  }
  if (!response.ok) throw new ApiError(503, 'Ask Wovn is unavailable');
  try {
    return await response.json();
  } catch {
    throw new ApiError(503, 'Ask Wovn returned an invalid response');
  }
}

// Run at most four read-only tool calls as the authenticated user.
export async function askWovn(user, question) {
  const allowed = byRole[user.role];
  if (!allowed) throw ApiError.forbidden();
  const tools = allowed.map((name) => ({ name, ...definitions[name] }));
  const messages = [{ type: 'user', content: question }];
  const sources = new Set();
  for (let step = 0; step < 5; step += 1) {
    const decision = await decide(messages, tools, user.role);
    if (decision.type === 'answer' && typeof decision.content === 'string') {
      return {
        answer: sources.size
          ? `${decision.content}\n\nSources: ${[...sources].map((path) => `[Open page](${path})`).join(', ')}`
          : 'I could not verify that from your available pages.',
        sources: [...sources],
      };
    }
    if (decision.type !== 'tool' || !allowed.includes(decision.name) || step === 4) {
      throw new ApiError(503, 'Ask Wovn could not complete this request');
    }
    const result = await execute(decision.name, user);
    sources.add(result.source);
    messages.push({ type: 'assistant', toolCall: { id: decision.id, name: decision.name } });
    messages.push({ type: 'tool', toolCallId: decision.id, content: JSON.stringify(result.data) });
  }
  throw new ApiError(503, 'Ask Wovn could not complete this request');
}
