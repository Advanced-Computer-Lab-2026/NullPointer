import { asyncHandler } from '../utils/asyncHandler.js';
import * as calendarService from '../services/calendar.service.js';

// REQ-116: calendar connection and sync for Normal and Advising Students.

// GET /api/calendar: the student's calendar connections and whether a processed schedule can be synced.
export const getStatus = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await calendarService.getCalendarStatus(req.user) });
});

// GET /api/calendar/:provider/auth-url: the provider's sign-in page to send the student to.
export const getAuthUrl = asyncHandler(async (req, res) => {
  res.json({ success: true, data: calendarService.getAuthUrl(req.user, req.params.provider) });
});

// POST /api/calendar/:provider/connect: finishes the sign-in with the code the provider sent back.
export const connect = asyncHandler(async (req, res) => {
  const data = await calendarService.connectCalendar(req.user, req.params.provider, req.body);
  res.status(201).json({ success: true, data });
});

// POST /api/calendar/:provider/sync: puts the processed schedule into the calendar.
export const sync = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await calendarService.syncCalendar(req.user, req.params.provider) });
});

// DELETE /api/calendar/:provider: removes the synced events and the connection.
export const disconnect = asyncHandler(async (req, res) => {
  res.json({ success: true, data: await calendarService.disconnectCalendar(req.user, req.params.provider) });
});
