import { asyncHandler } from '../utils/asyncHandler.js';
import { parsePage } from '../utils/pagination.js';
import * as service from '../services/financialRecord.service.js';

// GET /api/financial-records (REQ-098/099/100): one page of extra-hours financial records
export const list = asyncHandler(async (req, res) => {
  const data = await service.listFinancialRecords(req.query, parsePage(req.query));
  res.json({ success: true, data }); // { items, meta }
});
