import { afterEach, expect, it, vi } from 'vitest';
import http from '../src/api/http';
import { getOffering, listOfferings } from '../src/api/offerings';

// Restore the authenticated transport after each isolated assertion.
afterEach(() => vi.restoreAllMocks());

// Preserve selected-term pagination and the server's response envelope.
it('reads a paginated offering list through the shared HTTP client', async () => {
  const data = [{ _id: 'offering' }];
  const meta = { page: 2, limit: 10, total: 11, pages: 2 };
  vi.spyOn(http, 'get').mockResolvedValue({ data: { data, meta } });
  expect(await listOfferings({ term: 'term', page: 2 })).toEqual({ offerings: data, meta });
  expect(http.get).toHaveBeenCalledWith('/offerings', { params: { term: 'term', page: 2, limit: 10 } });
});

// Selected IDs are safely encoded and full detail records remain intact.
it('reads full selected detail through its nested envelope', async () => {
  const offering = { _id: 'offering', slots: [{ remainingCapacity: 8 }] };
  vi.spyOn(http, 'get').mockResolvedValue({ data: { data: { offering } } });
  expect(await getOffering('offering')).toBe(offering);
  expect(http.get).toHaveBeenCalledWith('/offerings/offering');
});
