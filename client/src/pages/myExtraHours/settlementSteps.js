import { SETTLEMENT_STATUS } from '../../utils/constants';

// REQ-088: where an approved extra-hours request is in its flow, for the WorkflowStepper (UI_GUIDE checklist).
export const SETTLEMENT_STEPS = [
  'Requested by advisor',
  'Approved by Coordinator',
  'Payment choice',
  'Settled',
];

// Returns { activeStep, failed } for <WorkflowStepper />. activeStep = steps.length means every step is done.
export function settlementStep(status) {
  switch (status) {
    case SETTLEMENT_STATUS.PAID:
    case SETTLEMENT_STATUS.DEFERRED_TO_NEXT_INSTALLMENT:
      return { activeStep: SETTLEMENT_STEPS.length, failed: false };
    case SETTLEMENT_STATUS.FAILED:
      return { activeStep: 2, failed: true }; // a failed payment can be retried (REQ-093)
    case SETTLEMENT_STATUS.CANCELLED:
    case SETTLEMENT_STATUS.REFUNDED:
      return { activeStep: 3, failed: true }; // reversed (REQ-102)
    default:
      return { activeStep: 2, failed: false }; // awaiting the student's payment choice
  }
}
