import { ApiError } from './ApiError.js';

// Call with a stored term Date immediately before a mutation; the exact deadline is allowed.
export function assertDeadlineOpen(deadline, message = 'The deadline for this action has passed') {
  if (!(deadline instanceof Date) || Number.isNaN(deadline.getTime())) {
    throw new TypeError('A valid stored deadline Date is required');
  }
  if (Date.now() > deadline.getTime()) {
    throw ApiError.forbidden(message);
  }
}
