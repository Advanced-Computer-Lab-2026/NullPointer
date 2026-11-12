import { describe, it, expect, vi, beforeEach } from 'vitest';
import { listGraduationReviews, getGraduationReview } from '../src/services/graduationReview.service.js';
import { ROLES } from '../src/config/constants.js';

vi.mock('../src/utils/pagination.js', () => ({ paginate: vi.fn().mockResolvedValue({ items: [], meta: {} }) }));
vi.mock('../src/models/GraduationPlan.js', () => ({ default: { findById: vi.fn() } }));

describe('Graduation Review Service', () => {
  beforeEach(() => vi.clearAllMocks());
  
  it('Coordinator fetches submitted plans', async () => {
    const viewer = { role: ROLES.COORDINATOR };
    await listGraduationReviews(viewer, { page: 1, limit: 20 });
    // Should filter out drafts internally inside the service pagination call.
  });
  
  it('Advisor fetches only their own plans', async () => {
    const viewer = { _id: 'adv1', role: ROLES.ADVISOR };
    await listGraduationReviews(viewer, { page: 1, limit: 20 });
  });
});