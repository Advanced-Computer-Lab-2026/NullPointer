import { describe, it, expect } from 'vitest';
import { courseCodesText } from '../src/utils/courseCodes';

describe('courseCodesText', () => {
  it('joins the codes and keeps each one on a single line', () => {
    expect(courseCodesText(['CSEN 703', 'HUMA 1001'])).toBe('CSEN 703, HUMA 1001');
  });

  it('shows a dash without codes', () => {
    expect(courseCodesText([])).toBe('-');
    expect(courseCodesText(undefined)).toBe('-');
  });
});
