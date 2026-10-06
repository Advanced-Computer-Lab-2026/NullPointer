import { expect, it, vi } from 'vitest';
import http from '../src/api/http';
import { createOffering } from '../src/api/offerings';

// Verify the shared authenticated transport and nested response envelope at the API boundary.
it('posts the writable payload and returns the actual offering envelope', async () => {
  const offering = { _id: 'actual-server-id' };
  const spy = vi.spyOn(http, 'post').mockResolvedValue({ data: { success: true, data: { offering } } });
  expect(await createOffering({ course: '64b000000000000000000002' })).toBe(offering);
  expect(spy).toHaveBeenCalledWith('/offerings', { course: '64b000000000000000000002' });
  spy.mockRestore();
});
