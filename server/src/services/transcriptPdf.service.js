import PDFDocument from 'pdfkit';

const SITTING_LABELS = {
  regular: 'Regular',
  first_makeup: 'First makeup',
  second_makeup: 'Second makeup',
};
const RESULT_LABELS = {
  passed: 'Passed',
  failed: 'Failed',
  current: 'In progress',
  unattended: 'Unattended',
};
const COLUMNS = [
  { label: 'Code', x: 50, w: 70 },
  { label: 'Course', x: 122, w: 178 },
  { label: 'Hours', x: 305, w: 35 },
  { label: 'Sitting', x: 345, w: 80 },
  { label: 'Grade', x: 425, w: 55 },
  { label: 'Points', x: 485, w: 55 },
];
const PAGE_BOTTOM = 730;
const ROW_HEIGHT = 16;

// REQ-056: renders the transcript shown on screen (see getTranscript) as a PDF buffer.
export function buildTranscriptPdf(transcript) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const { student } = transcript;
    doc.font('Helvetica-Bold').fontSize(18).text('German University in Cairo', { align: 'center' });
    doc.fontSize(14).text('Academic Transcript', { align: 'center' });
    doc.moveDown();
    doc.font('Helvetica').fontSize(10);
    doc.text(`Name: ${student.fullName}`);
    doc.text(`Student ID: ${student.studentId}`);
    doc.text(`Major: ${student.major ?? 'Not declared'}`);
    doc.text(`Academic year: ${transcript.academicYear}`);
    doc.moveDown();

    let y = doc.y;
    const ensureSpace = (needed) => {
      if (y + needed > PAGE_BOTTOM) {
        doc.addPage();
        y = doc.page.margins.top;
      }
    };
    const row = (cells, bold) => {
      ensureSpace(ROW_HEIGHT + 2);
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9);
      COLUMNS.forEach((col, i) =>
        doc.text(String(cells[i]), col.x, y, { width: col.w, height: 11, ellipsis: true }),
      );
      y += ROW_HEIGHT;
    };

    for (const term of transcript.terms) {
      ensureSpace(60);
      doc.font('Helvetica-Bold').fontSize(12).text(term.season, 50, y);
      y += 20;
      row(
        COLUMNS.map((c) => c.label),
        true,
      );
      for (const r of term.results) {
        row(
          [
            r.courseCode,
            r.courseName,
            r.creditHours,
            SITTING_LABELS[r.sitting] ?? r.sitting,
            r.grade ?? RESULT_LABELS[r.status] ?? r.status,
            r.gradePoint ?? '-',
          ],
          false,
        );
      }
      y += 10;
    }

    ensureSpace(20);
    doc
      .font('Helvetica')
      .fontSize(8)
      .text(`Generated on ${new Date().toISOString().slice(0, 10)}`, 50, y);
    doc.end();
  });
}
