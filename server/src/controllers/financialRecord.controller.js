import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import { sendCsv } from '../utils/csvExport.js';
import * as service from '../services/financialRecord.service.js';

// GET /api/financial-records (REQ-098/099/100): one page of extra-hours financial records
export const list = asyncHandler(async (req, res) => {
  const data = await service.listFinancialRecords(req.query, parsePage(req.query));
  res.json({ success: true, data }); // { items, meta }
});

// GET /api/financial-records/export (REQ-127): the filtered records as a CSV download
export const exportCsv = asyncHandler(async (req, res) => {
  const { fileName, csv } = await service.exportFinancialRecords(req.query);
  sendCsv(res, fileName, csv);
});

// GET /api/financial-records/:id (REQ-101): one record's details
export const getById = asyncHandler(async (req, res) => {
  const record = await service.getFinancialRecord(req.params.id);
  res.json({ success: true, data: { record } });
});
