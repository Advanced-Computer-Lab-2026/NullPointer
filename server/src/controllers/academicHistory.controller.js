import { asyncHandler } from '../utils/asyncHandler.js';
import * as academicHistoryService from '../services/academicHistory.service.js';
import { buildTranscriptPdf } from '../services/transcriptPdf.service.js';

// REQ-054
export const getHistory = asyncHandler(async (req, res) => {
  const history = await academicHistoryService.getAcademicHistory(req.user, req.params.ref);
  res.json({ success: true, data: history });
});

// REQ-055
export const getTranscript = asyncHandler(async (req, res) => {
  const transcript = await academicHistoryService.getTranscript(
    req.user,
    req.params.ref,
    req.query.academicYear,
  );
  res.json({ success: true, data: transcript });
});

// REQ-056: the same transcript, as a PDF file.
export const downloadTranscriptPdf = asyncHandler(async (req, res) => {
  const transcript = await academicHistoryService.getTranscript(
    req.user,
    req.params.ref,
    req.query.academicYear,
  );
  const pdf = await buildTranscriptPdf(transcript);
  const filename = `transcript-${transcript.student.studentId}-${transcript.academicYear.replace('/', '-')}.pdf`;
  res.set({
    'Content-Type': 'application/pdf',
    'Content-Disposition': `attachment; filename="${filename}"`,
    'Content-Length': pdf.length,
  });
  res.send(pdf);
});

// REQ-061
export const getMandatoryCandidates = asyncHandler(async (req, res) => {
  const result = await academicHistoryService.getMandatoryCandidates(req.user, req.params.ref);
  res.json({ success: true, data: result });
});
