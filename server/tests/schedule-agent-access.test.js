import { describe, it, expect, vi, beforeEach } from 'vitest';
import Student from '../src/models/Student.js';
import AgentConversation from '../src/models/AgentConversation.js';
import { applyProposal } from '../src/agents/scheduleAgent/apply.js';
import * as service from '../src/services/scheduleAgent.service.js';
import { ROLES } from '../src/config/constants.js';

// Schedule agent (extra feature): who may use the agent for which student. The service and the access check
// (advisingStudentFor) are the real code; only the models are mocked, so nothing reaches a database.

vi.mock('../src/models/Student.js', () => ({ default: { findOne: vi.fn() } }));
vi.mock('../src/models/AgentConversation.js', () => ({
  default: { findOneAndUpdate: vi.fn(), findByIdAndUpdate: vi.fn() },
  MAX_SAVED_MESSAGES: 300,
}));
vi.mock('../src/services/termLookup.js', () => ({
  findOpenAdvisingTerm: vi.fn(async () => ({ _id: 't1', season: 'Spring' })),
  findTermById: vi.fn(),
  findLatestTerm: vi.fn(),
}));
vi.mock('../src/agents/scheduleAgent/apply.js', () => ({ applyProposal: vi.fn() }));

const assignedAdvisor = { _id: 'adv1', role: ROLES.ADVISOR };
const otherAdvisor = { _id: 'adv2', role: ROLES.ADVISOR };

// Student.findOne(...).populate(...).populate(...).lean() resolves to this student, advised by adv1.
const mockStudent = (student) => {
  const query = { populate: vi.fn(() => query), lean: vi.fn(async () => student) };
  Student.findOne.mockReturnValue(query);
};

beforeEach(() => {
  vi.clearAllMocks();
  mockStudent({
    _id: 'st1',
    studentId: '64-10001',
    user: { fullName: 'Test Student', role: ROLES.ADVISING_STUDENT },
    advisor: { _id: 'adv1', fullName: 'Assigned Advisor' },
  });
});

describe('schedule agent access', () => {
  it.each([
    ['opening the conversation', () => service.openConversation(otherAdvisor, '64-10001')],
    ['clearing the conversation', () => service.clearConversation(otherAdvisor, '64-10001')],
    ['building a draft automatically', () => service.autoBuild(otherAdvisor, '64-10001')],
    ['confirming a change', () => service.decideAction(otherAdvisor, '64-10001', 'a1', 'confirm')],
  ])(
    'refuses %s (403) to an advisor the advising student is not assigned to',
    async (_name, call) => {
      await expect(call()).rejects.toMatchObject({
        statusCode: 403,
        message: 'You can only work on schedules of advising students assigned to you',
      });
      expect(AgentConversation.findOneAndUpdate).not.toHaveBeenCalled();
      expect(AgentConversation.findByIdAndUpdate).not.toHaveBeenCalled();
      expect(applyProposal).not.toHaveBeenCalled();
    },
  );

  it('lets the assigned advisor open the conversation', async () => {
    AgentConversation.findOneAndUpdate.mockResolvedValue({
      _id: 'conv1',
      messages: [],
      pendingAction: null,
    });
    await expect(service.openConversation(assignedAdvisor, '64-10001')).resolves.toBeTruthy();
    expect(AgentConversation.findOneAndUpdate).toHaveBeenCalledTimes(1);
  });
});
