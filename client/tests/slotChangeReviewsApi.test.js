import { beforeEach, describe, expect, it, vi } from 'vitest';
import http from '../src/api/http';
import { listSlotChangeReviewCourses, listSlotChangeReviews } from '../src/api/slotChangeReviews';

vi.mock('../src/api/http', () => ({ default: { get: vi.fn() } }));

describe('listSlotChangeReviews', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    http.get.mockResolvedValue({ data: { data: { items: [], meta: {} } } });
  });

  it('omits blank optional filters from the request', async () => {
    await listSlotChangeReviews({
      q: '',
      status: '',
      advisorId: '',
      courseCode: '',
      submittedFrom: '',
      submittedTo: '',
      page: 1,
    });

    expect(http.get).toHaveBeenCalledWith('/slot-change-reviews', { params: { page: 1 } });
  });

  it('keeps filters the user selected', async () => {
    await listSlotChangeReviews({ status: 'pending', advisorId: 'advisor-1', page: 2 });

    expect(http.get).toHaveBeenCalledWith('/slot-change-reviews', {
      params: { status: 'pending', advisorId: 'advisor-1', page: 2 },
    });
  });

  it('loads Course dropdown options from the authorized review endpoint', async () => {
    http.get.mockResolvedValue({ data: { data: { courses: ['CSEN 704'] } } });

    await expect(listSlotChangeReviewCourses()).resolves.toEqual(['CSEN 704']);
    expect(http.get).toHaveBeenCalledWith('/slot-change-reviews/filter-options');
  });
});
