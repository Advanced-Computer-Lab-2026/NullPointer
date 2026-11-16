import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import { sendCsv } from '../utils/csvExport.js';
import * as service from '../services/scheduleActivity.service.js';

// GET /api/schedule-activity (REQ-123/124/125): one page of processing and reopening history
export const list = asyncHandler(async (req, res) => {
  const data = await service.listScheduleActivity(req.query, parsePage(req.query));
  res.json({ success: true, data }); // { items, meta, student? }
});

// GET /api/schedule-activity/export (REQ-126): the filtered history as a CSV download
export const exportCsv = asyncHandler(async (req, res) => {
  const { fileName, csv } = await service.exportScheduleActivity(req.query);
  sendCsv(res, fileName, csv);
});
