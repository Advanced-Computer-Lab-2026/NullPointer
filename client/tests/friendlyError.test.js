import { describe, expect, it } from 'vitest';
import { AxiosError } from 'axios';
import { friendlyError } from '../src/utils/friendlyError';

const axiosError = (status, message) =>
  new AxiosError('failed', 'ERR', {}, {}, status ? { status, data: { message } } : undefined);

describe('friendlyError', () => {
  it('replaces a missing route with plain words', () => {
    const text = friendlyError(axiosError(404, 'Route not found: GET /api/swap-requests/eligible'));
    expect(text).not.toMatch(/Route not found|\/api/);
    expect(text).toMatch(/not available yet/);
  });

  it('says the server could not be reached when there is no response', () => {
    expect(friendlyError(axiosError(0))).toMatch(/Could not reach the server/);
  });

  it('hides server failures behind a short message', () => {
    expect(friendlyError(axiosError(500, 'stack trace here'))).toBe(
      'The server had a problem. Try again in a moment.',
    );
  });

  it("keeps the server's own message for ordinary errors", () => {
    expect(friendlyError(axiosError(400, 'The deadline has passed'))).toBe(
      'The deadline has passed',
    );
  });
});
