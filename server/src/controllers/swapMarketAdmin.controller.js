import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as swapMarketAdminService from '../services/swapMarketAdmin.service.js';

// GET /api/swap-market/terms: the terms to pick from, newest first, with their swap deadlines (SM-08).
export const listTerms = asyncHandler(async (req, res) => {
  const data = await swapMarketAdminService.listSwapMarketTerms();
  res.json({ success: true, data });
});

// GET /api/swap-market/overview?term=: per-group demand and the term totals (SM-08).
export const getOverview = asyncHandler(async (req, res) => {
  const data = await swapMarketAdminService.getSwapMarketOverview(req.query.term);
  res.json({ success: true, data });
});

// GET /api/swap-market/matches?term=&status=&type=&page=&limit=: the term's matches, newest first (SM-08).
export const listMatches = asyncHandler(async (req, res) => {
  const { page, limit } = parsePage(req.query);
  const { items, meta } = await swapMarketAdminService.listSwapMatches(req.query.term, {
    status: req.query.status || undefined,
    type: req.query.type || undefined,
    page,
    limit,
  });
  res.json({ success: true, data: { items, meta } });
});

// POST /api/swap-market/run { term }: runs matching for the term now (SM-08).
export const runMatchingNow = asyncHandler(async (req, res) => {
  const data = await swapMarketAdminService.runSwapMatchingNow(req.body.term);
  res.json({ success: true, data });
});
