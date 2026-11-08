import { describe, it, expect } from 'vitest';
import * as constants from '../src/config/constants.js';
import { NOTIFICATION_TYPES } from '../src/config/constants.js';
import { NOTIFICATION_EVENTS } from '../src/config/notificationEvents.js';

describe('Sprint 2 shared constants', () => {
  it('lists every status exactly as the schema contract says', () => {
    expect(constants.SWAP_REQUEST_STATUS_VALUES).toEqual([
      'open',
      'completed',
      'withdrawn',
      'expired',
    ]);
    expect(constants.SLOT_CHANGE_STATUS_VALUES).toEqual([
      'pending',
      'approved',
      'rejected',
      'withdrawn',
    ]);
    expect(constants.MANDATORY_REMOVAL_STATUS_VALUES).toEqual(['pending', 'approved', 'rejected']);
    expect(constants.EXTRA_HOURS_DECISION_VALUES).toEqual([
      'pending',
      'approved',
      'rejected',
      'withdrawn',
    ]);
    expect(constants.SETTLEMENT_STATUS_VALUES).toEqual([
      'awaiting_payment_choice',
      'paid',
      'deferred_to_next_installment',
      'failed',
      'cancelled',
      'refunded',
    ]);
    expect(constants.FINANCIAL_RECORD_STATUS_VALUES).toEqual([
      'paid',
      'deferred',
      'failed',
      'cancelled',
      'refunded',
    ]);
    expect(constants.GRADUATION_PLAN_STATUS_VALUES).toEqual(['draft', 'submitted', 'accepted']);
    expect(constants.EXIT_EXAM_STATUS_VALUES).toEqual(['pending', 'approved', 'rejected']);
    expect(constants.SCHEDULE_ACTIVITY_ACTION_VALUES).toEqual(['processed', 'reopened']);
    expect(constants.CALENDAR_PROVIDER_VALUES).toEqual(['google', 'outlook']);
    expect(constants.SETTLEMENT_OPTION_VALUES).toEqual(['pay_now', 'next_installment']);
    expect(constants.PAYMENT_METHOD_VALUES).toEqual(['wallet', 'gateway']);
    expect(constants.MANDATORY_REMOVAL_REASON_VALUES).toEqual([
      'makeup_eligibility',
      'deferral_over_157_hours',
      'restricted_course_pair',
    ]);
  });

  it('keeps the extra-hours rates and credit-hour limits from the workbook', () => {
    expect(constants.EXTRA_HOURS_RATES).toEqual({
      REPEATED_COURSE_PER_HOUR: 1000,
      NEW_COURSE_PER_HOUR: 800,
    });
    expect(constants.CREDIT_HOUR_LIMITS.maximumHours).toBe(34);
    expect(constants.CREDIT_HOUR_LIMITS.allowanceBySemester.map((row) => row.hours)).toEqual([
      34, 30, 28, 24,
    ]);
    expect(constants.CREDIT_HOUR_LIMITS.extraHoursMaxNotGraduatingWithinYear).toBe(3);
  });

  it('is frozen, so nobody can change a rule at run time', () => {
    expect(Object.isFrozen(constants.EXTRA_HOURS_RATES)).toBe(true);
    expect(Object.isFrozen(constants.CREDIT_HOUR_LIMITS.allowanceBySemester[0])).toBe(true);
  });

  it('every notification event uses a known type', () => {
    for (const [key, event] of Object.entries(NOTIFICATION_EVENTS)) {
      expect(NOTIFICATION_TYPES, key).toContain(event.type);
      expect(typeof event.title({}), key).toBe('string');
      expect(typeof event.message({}), key).toBe('string');
    }
  });
});
