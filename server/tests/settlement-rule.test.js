import { describe, it, expect, vi, beforeEach } from 'vitest';
import mongoose from 'mongoose';
import AdvisingSchedule from '../src/models/AdvisingSchedule.js';
import ExtraHoursRequest from '../src/models/ExtraHoursRequest.js';
import rule from '../src/services/workflowRules/settlement.rule.js';
import {
  ADVISING_SCHEDULE_STATUS,
  ADVISING_WORKFLOW_STATUSES,
  ROLES,
} from '../src/config/constants.js';

// REQ-090, 092: settlement.rule.js on its own (docs/SERVER_HELPERS.md, "Test your rule file on its own").

vi.mock('../src/models/AdvisingSchedule.js', () => ({ default: { find: vi.fn() } }));
vi.mock('../src/models/ExtraHoursRequest.js', () => ({
  default: { exists: vi.fn(), find: vi.fn() },
}));

const id = (n) => new mongoose.Types.ObjectId(n.toString(16).padStart(24, '0'));
const student = { _id: id(0x501) };
const TERM_ID = id(0x101);
const lean = (value) => ({ lean: vi.fn(async () => value) });

// exists() answers per settlement status, like the database would.
const existsFor = (statuses) =>
  ExtraHoursRequest.exists.mockImplementation(async (filter) =>
    statuses.includes(filter['settlement.status']) ? { _id: id(1) } : null,
  );

beforeEach(() => {
  vi.clearAllMocks();
  ExtraHoursRequest.exists.mockResolvedValue(null);
  ExtraHoursRequest.find.mockReturnValue(lean([]));
  AdvisingSchedule.find.mockReturnValue(lean([]));
});

describe('settlement.rule.js', () => {
  it('does not apply to other roles', async () => {
    expect(await rule.evaluate({ student, role: ROLES.NORMAL_STUDENT })).toBeNull();
    expect(ExtraHoursRequest.exists).not.toHaveBeenCalled();
  });

  it('does not apply without an approved request to settle', async () => {
    expect(await rule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).toBeNull();
    expect(ExtraHoursRequest.find).not.toHaveBeenCalled();
  });

  it('is "Awaiting Payment Choice" while an approved request waits for the choice', async () => {
    existsFor(['awaiting_payment_choice']);
    expect(await rule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).toEqual({
      workflowStatus: ADVISING_WORKFLOW_STATUSES.AWAITING_PAYMENT_CHOICE,
      blockingStep: 'Student payment choice',
    });
  });

  it('is "Deferred to Next Installment" after a deferral while the term schedule is a draft or not started', async () => {
    existsFor(['deferred_to_next_installment']);
    ExtraHoursRequest.find.mockReturnValue(lean([{ term: TERM_ID }]));
    expect(await rule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).toEqual({
      workflowStatus: ADVISING_WORKFLOW_STATUSES.DEFERRED_TO_NEXT_INSTALLMENT,
      blockingStep: 'Awaiting settlement (next installment)',
    });
  });

  it('only steps aside for a schedule that is ready for review or processed, never for a draft', async () => {
    existsFor(['deferred_to_next_installment']);
    ExtraHoursRequest.find.mockReturnValue(lean([{ term: TERM_ID }]));
    await rule.evaluate({ student, role: ROLES.ADVISING_STUDENT });
    const [filter] = AdvisingSchedule.find.mock.calls[0];
    expect(filter.status).toEqual({
      $in: [ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW, ADVISING_SCHEDULE_STATUS.PROCESSED],
    });
    expect(filter.status.$in).not.toContain(ADVISING_SCHEDULE_STATUS.DRAFT);
  });

  it.each([ADVISING_SCHEDULE_STATUS.READY_FOR_REVIEW, ADVISING_SCHEDULE_STATUS.PROCESSED])(
    'lets the schedule and slot-change rules decide once the deferred term schedule is %s',
    async (status) => {
      existsFor(['deferred_to_next_installment']);
      ExtraHoursRequest.find.mockReturnValue(lean([{ term: TERM_ID }]));
      AdvisingSchedule.find.mockReturnValue(lean([{ term: TERM_ID, status }]));
      expect(await rule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).toBeNull();
    },
  );

  it('stays "Deferred" while another deferred term has not moved on', async () => {
    const OTHER_TERM = id(0x102);
    existsFor(['deferred_to_next_installment']);
    ExtraHoursRequest.find.mockReturnValue(lean([{ term: TERM_ID }, { term: OTHER_TERM }]));
    AdvisingSchedule.find.mockReturnValue(lean([{ term: TERM_ID }]));
    expect((await rule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).workflowStatus).toBe(
      ADVISING_WORKFLOW_STATUSES.DEFERRED_TO_NEXT_INSTALLMENT,
    );
  });

  it('puts "Awaiting Payment Choice" before a deferral', async () => {
    existsFor(['awaiting_payment_choice', 'deferred_to_next_installment']);
    expect((await rule.evaluate({ student, role: ROLES.ADVISING_STUDENT })).workflowStatus).toBe(
      ADVISING_WORKFLOW_STATUSES.AWAITING_PAYMENT_CHOICE,
    );
  });

  it('uses only values the workflow service accepts', async () => {
    const { BLOCKING_STEPS, WORKFLOW_STATUS_VALUES } = await import('../src/config/constants.js');
    expect(WORKFLOW_STATUS_VALUES).toContain(ADVISING_WORKFLOW_STATUSES.AWAITING_PAYMENT_CHOICE);
    expect(WORKFLOW_STATUS_VALUES).toContain(
      ADVISING_WORKFLOW_STATUSES.DEFERRED_TO_NEXT_INSTALLMENT,
    );
    expect(BLOCKING_STEPS).toContain('Student payment choice');
    expect(BLOCKING_STEPS).toContain('Awaiting settlement (next installment)');
  });
});
