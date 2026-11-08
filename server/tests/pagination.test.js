import { describe, it, expect, vi } from 'vitest';
import { buildMeta, paginate, parsePage } from '../src/utils/pagination.js';

describe('parsePage', () => {
  it('defaults to page 1 and 20 per page', () => {
    expect(parsePage({})).toEqual({ page: 1, limit: 20, skip: 0 });
  });
  it('reads page and limit and computes skip', () => {
    expect(parsePage({ page: '3', limit: '10' })).toEqual({ page: 3, limit: 10, skip: 20 });
  });
  it('ignores bad values and caps the limit', () => {
    expect(parsePage({ page: '-2', limit: 'abc' })).toEqual({ page: 1, limit: 20, skip: 0 });
    expect(parsePage({ limit: '5000' }).limit).toBe(100);
  });
});

describe('buildMeta', () => {
  it('counts pages', () => {
    expect(buildMeta({ page: 1, limit: 20, total: 41 })).toEqual({
      page: 1,
      limit: 20,
      total: 41,
      pages: 3,
    });
    expect(buildMeta({ page: 1, limit: 20, total: 0 }).pages).toBe(0);
  });
});

describe('paginate', () => {
  it('runs the page query and the count', async () => {
    const chain = {};
    for (const name of ['sort', 'select', 'populate', 'skip', 'limit'])
      chain[name] = vi.fn().mockReturnValue(chain);
    chain.lean = vi.fn().mockResolvedValue([{ _id: 1 }]);
    const Model = {
      find: vi.fn().mockReturnValue(chain),
      countDocuments: vi.fn().mockResolvedValue(21),
    };

    const result = await paginate(
      Model,
      { status: 'open' },
      { page: 2, limit: 10, sort: { createdAt: -1 } },
    );

    expect(Model.find).toHaveBeenCalledWith({ status: 'open' });
    expect(chain.skip).toHaveBeenCalledWith(10);
    expect(chain.limit).toHaveBeenCalledWith(10);
    expect(Model.countDocuments).toHaveBeenCalledWith({ status: 'open' });
    expect(result).toEqual({
      items: [{ _id: 1 }],
      meta: { page: 2, limit: 10, total: 21, pages: 3 },
    });
  });
});
