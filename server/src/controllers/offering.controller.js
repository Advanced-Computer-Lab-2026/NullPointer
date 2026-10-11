import { asyncHandler } from '../utils/asyncHandler.js';
import * as offeringService from '../services/offering.service.js';

// Creates the offering and returns its embedded slots, identifiers and calculated capacities.
export const createOffering = asyncHandler(async (req, res) => {
  const offering = await offeringService.createOffering(req.body);
  res.status(201).json({ success: true, data: { offering } });
});

// Returns the selected term's offerings using the project's paginated list envelope.
export const listOfferings = asyncHandler(async (req, res) => {
  const { offerings, meta } = await offeringService.listOfferings(req.query);
  res.json({ success: true, data: offerings, meta });
});

// Returns one selected offering with its course, academic term and every embedded slot.
export const getOffering = asyncHandler(async (req, res) => {
  const offering = await offeringService.getOffering(req.params.offeringId);
  res.json({ success: true, data: { offering } });
});

// Deletes an offering with all its slots.
export const deleteOffering = asyncHandler(async (req, res) => {
  const result = await offeringService.deleteOffering(req.params.offeringId);
  res.json({ success: true, data: result });
});

// Deletes one slot and returns the updated offering.
export const deleteSlot = asyncHandler(async (req, res) => {
  const offering = await offeringService.deleteSlot(req.params.offeringId, req.params.slotId);
  res.json({ success: true, data: { offering } });
});

// publishes or unpublishes an offering and returns it with its new status.
export const setPublication = asyncHandler(async (req, res) => {
  const offering = await offeringService.setPublication(
    req.params.offeringId,
    req.body.isPublished,
  );
  res.json({ success: true, data: { offering } });
});

// REQ-025: updates an offering's instructors and/or eligible groups and returns the updated offering.
export const updateOffering = asyncHandler(async (req, res) => {
  const offering = await offeringService.updateOffering(req.params.offeringId, req.body);
  res.json({ success: true, data: { offering } });
});

// REQ-025: updates one slot of an offering and returns the whole updated offering.
export const updateSlot = asyncHandler(async (req, res) => {
  const offering = await offeringService.updateSlot(
    req.params.offeringId,
    req.params.slotId,
    req.body,
  );
  res.json({ success: true, data: { offering } });
});

// REQ-025: adds one slot to an offering and returns the whole updated offering.
export const addSlot = asyncHandler(async (req, res) => {
  const offering = await offeringService.addSlot(req.params.offeringId, req.body);
  res.status(201).json({ success: true, data: { offering } });
});
