import { asyncHandler } from '../utils/asyncHandler.js';
import * as swapEntryService from '../services/swapEntry.service.js';
import * as swapMatchService from '../services/swapMatch.service.js';

// Sprint 3, Smart Swap Marketplace: the normal student's routes (SM-01, SM-02, SM-04, SM-07).

// GET /api/swap-market/eligible-groups?term=: the groups the student may rank, and what blocks joining (SM-01).
export const getEligibleGroups = asyncHandler(async (req, res) => {
  const data = await swapEntryService.getEligibleGroups(req.user._id, req.query.term);
  res.json({ success: true, data });
});

// POST /api/swap-market/entries { term, preferences }: joins the marketplace; matching runs at once (SM-01).
export const createEntry = asyncHandler(async (req, res) => {
  const data = await swapEntryService.createEntry(req.user, req.body);
  res.status(201).json({ success: true, data });
});

// GET /api/swap-market/entries/me?term=: my entry with its status and timeline, or null (SM-07).
export const getMyEntry = asyncHandler(async (req, res) => {
  const data = await swapEntryService.getMyEntry(req.user._id, req.query);
  res.json({ success: true, data });
});

// PATCH /api/swap-market/entries/me { preferences }: edits my searching entry (SM-02).
export const updateMyEntry = asyncHandler(async (req, res) => {
  const data = await swapEntryService.updateMyEntry(req.user, req.body);
  res.json({ success: true, data });
});

// POST /api/swap-market/entries/me/withdraw: leaves the marketplace, cancelling a pending match (SM-02).
export const withdrawMyEntry = asyncHandler(async (req, res) => {
  const data = await swapEntryService.withdrawMyEntry(req.user, req.body ?? {});
  res.json({ success: true, data });
});

// GET /api/swap-market/matches/:id: one of my matches with both timetables (SM-04).
export const getMyMatch = asyncHandler(async (req, res) => {
  const data = await swapMatchService.getMyMatch(req.user, req.params.id);
  res.json({ success: true, data });
});

// POST /api/swap-market/matches/:id/confirm: confirms my part; the last confirmation moves everyone (SM-04, SM-05).
export const confirmMatch = asyncHandler(async (req, res) => {
  const data = await swapMatchService.confirmMatch(req.user, req.params.id);
  res.json({ success: true, data });
});

// POST /api/swap-market/matches/:id/decline { keepSearching }: cancels the match for everyone (SM-04, SM-06).
export const declineMatch = asyncHandler(async (req, res) => {
  const data = await swapMatchService.declineMatch(req.user, req.params.id, {
    keepSearching: Boolean(req.body?.keepSearching),
  });
  res.json({ success: true, data });
});
