import PDFDocument from 'pdfkit';
import { WEEK_DAYS, SLOT_TYPE_VALUES } from '../config/constants.js';

// GUC teaching slots, used as the columns of the printed timetable: four 2-hour slots, the same as the weekly calendar.
export const PDF_TIME_SLOTS = [
  { label: '1st', start: '08:30', end: '10:30' },
  { label: '2nd', start: '10:45', end: '12:45' },
  { label: '3rd', start: '13:00', end: '15:00' },
  { label: '4th', start: '15:15', end: '17:15' },
];

const COLORS = {
  text: '#1F2937',
  muted: '#6B7280',
  border: '#D1D5DB',
  headerFill: '#1F3864',
  headerText: '#FFFFFF',
  dayFill: '#F3F4F6',
  dayOffFill: '#F9FAFB',
  lecture: '#DBEAFE',
  tutorial: '#DCFCE7',
  lab: '#FEF3C7',
};

// Slot types are stored in lowercase (lecture / tutorial / lab); the PDF shows them capitalised.
const SLOT_TYPE_LABELS = { lecture: 'Lecture', tutorial: 'Tutorial', lab: 'Lab' };
const typeLabel = (type) => SLOT_TYPE_LABELS[type] ?? type;

const overlaps = (a, b) => a.start < b.end && b.start < a.end;

/**
 * Places every session into its day row and time-slot column.
 * Sessions that fall outside the standard slots are returned in `unplaced`.
 */
export function placeSessionsInGrid(days = []) {
  const cells = new Map();
  const unplaced = [];

  for (const { day, sessions } of days) {
    for (const session of sessions ?? []) {
      const index = PDF_TIME_SLOTS.findIndex((slot) =>
        overlaps(slot, { start: session.startTime, end: session.endTime }),
      );
      if (index === -1) {
        unplaced.push({ day, ...session });
        continue;
      }
      const key = `${day}|${index}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push(session);
    }
  }

  return { cells, unplaced };
}

export function scheduleFileName(data) {
  const safe = (value) => String(value ?? '').replace(/[^A-Za-z0-9-]+/g, '-');
  return `schedule-${safe(data.student.studentId)}-${safe(data.term.season)}-${safe(data.term.academicYear)}.pdf`;
}

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      })
    : '-';

function drawHeader(doc, data, x, width) {
  const { student, term } = data;

  doc.fillColor(COLORS.text).font('Helvetica-Bold').fontSize(18).text('Weekly Schedule', x, doc.y);
  doc
    .font('Helvetica')
    .fontSize(10)
    .fillColor(COLORS.muted)
    .text(`${term.season} ${term.academicYear}  |  Processed schedule`, x, doc.y + 2);

  const top = doc.y + 8;
  const col = width / 3;
  const field = (label, value, cx, cy) => {
    doc.font('Helvetica').fontSize(8).fillColor(COLORS.muted).text(label.toUpperCase(), cx, cy);
    doc
      .font('Helvetica-Bold')
      .fontSize(10)
      .fillColor(COLORS.text)
      .text(value ?? '-', cx, cy + 10, {
        width: col - 10,
        ellipsis: true,
        lineBreak: false,
      });
  };

  field('Student', `${student.fullName} (${student.studentId})`, x, top);
  field(
    'Major / Semester',
    `${student.major ?? '-'} / Semester ${student.currentSemester ?? '-'}`,
    x + col,
    top,
  );
  field(
    'Group',
    data.groupNumber
      ? `Group ${data.groupNumber}`
      : data.kind === 'advising'
        ? 'Advising schedule'
        : '-',
    x + 2 * col,
    top,
  );

  doc.y = top + 32;
}

function drawGrid(doc, data, x, width) {
  const dayColW = 86;
  const slotW = (width - dayColW) / PDF_TIME_SLOTS.length;
  const headH = 28;
  const rowH = 42;
  const top = doc.y;
  const { cells, unplaced } = placeSessionsInGrid(data.days);

  // Column headers
  doc.rect(x, top, width, headH).fill(COLORS.headerFill);
  doc
    .fillColor(COLORS.headerText)
    .font('Helvetica-Bold')
    .fontSize(9)
    .text('Day', x + 8, top + 10);
  PDF_TIME_SLOTS.forEach((slot, i) => {
    const cx = x + dayColW + i * slotW;
    doc
      .font('Helvetica-Bold')
      .fontSize(9)
      .text(`${slot.label} slot`, cx, top + 4, { width: slotW, align: 'center' });
    doc
      .font('Helvetica')
      .fontSize(8)
      .text(`${slot.start} - ${slot.end}`, cx, top + 15, { width: slotW, align: 'center' });
  });

  // Day rows
  const dayOff = new Set(data.daysOff ?? []);
  WEEK_DAYS.forEach((day, r) => {
    const ry = top + headH + r * rowH;

    doc.rect(x, ry, dayColW, rowH).fill(COLORS.dayFill);
    doc
      .fillColor(COLORS.text)
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(day, x + 8, ry + rowH / 2 - 6);

    if (dayOff.has(day)) {
      doc.rect(x + dayColW, ry, width - dayColW, rowH).fill(COLORS.dayOffFill);
      doc
        .fillColor(COLORS.muted)
        .font('Helvetica-Oblique')
        .fontSize(10)
        .text('Day off', x + dayColW, ry + rowH / 2 - 6, {
          width: width - dayColW,
          align: 'center',
        });
    } else {
      PDF_TIME_SLOTS.forEach((_, i) => {
        const sessions = cells.get(`${day}|${i}`) ?? [];
        if (!sessions.length) return;
        const cx = x + dayColW + i * slotW;
        const cellH = rowH / sessions.length;

        sessions.forEach((s, k) => {
          const cy = ry + k * cellH;
          doc.rect(cx + 2, cy + 2, slotW - 4, cellH - 4).fill(COLORS[s.type] ?? COLORS.dayFill);
          const compact = sessions.length > 1;
          doc
            .fillColor(COLORS.text)
            .font('Helvetica-Bold')
            .fontSize(compact ? 8 : 9.5)
            .text(s.courseCode, cx + 7, cy + (compact ? 3 : 5), {
              width: slotW - 14,
              lineBreak: false,
              ellipsis: true,
            });
          doc
            .font('Helvetica')
            .fontSize(compact ? 7 : 8)
            .text(
              `${typeLabel(s.type)} ${s.groupNumber}  |  ${s.room}${s.week ? `  |  Week ${s.week}` : ''}`,
              cx + 7,
              doc.y + 1,
              { width: slotW - 14, lineBreak: false, ellipsis: true },
            );
          if (!compact) {
            doc
              .fillColor(COLORS.muted)
              .fontSize(7.5)
              .text(`${s.startTime} - ${s.endTime}`, cx + 7, doc.y + 1, {
                width: slotW - 14,
                lineBreak: false,
              });
          }
        });
      });
    }
  });

  // Grid lines
  const bottom = top + headH + WEEK_DAYS.length * rowH;
  doc.lineWidth(0.5).strokeColor(COLORS.border);
  for (let r = 0; r <= WEEK_DAYS.length; r += 1) {
    const ly = top + headH + r * rowH;
    doc
      .moveTo(x, ly)
      .lineTo(x + width, ly)
      .stroke();
  }
  doc.moveTo(x, top).lineTo(x, bottom).stroke();
  doc
    .moveTo(x + dayColW, top)
    .lineTo(x + dayColW, bottom)
    .stroke();
  PDF_TIME_SLOTS.forEach((_, i) => {
    const lx = x + dayColW + (i + 1) * slotW;
    doc.moveTo(lx, top).lineTo(lx, bottom).stroke();
  });

  doc.y = bottom + 8;

  // Legend
  let lx = x;
  for (const type of SLOT_TYPE_VALUES) {
    const ly = doc.y;
    doc.rect(lx, ly, 9, 9).fill(COLORS[type]);
    doc
      .fillColor(COLORS.text)
      .font('Helvetica')
      .fontSize(8)
      .text(typeLabel(type), lx + 13, ly + 1, { lineBreak: false });
    doc.y = ly;
    lx += 70;
  }
  if (data.days.some((d) => d.sessions.some((s) => s.week))) {
    doc
      .fillColor(COLORS.muted)
      .font('Helvetica')
      .fontSize(8)
      .text('Week A / Week B: held every other week', lx + 10, doc.y + 1, { lineBreak: false });
  }
  doc.y += 14;

  if (unplaced.length) {
    doc
      .fillColor(COLORS.text)
      .font('Helvetica')
      .fontSize(8)
      .text(
        `Outside the standard slots: ${unplaced
          .map(
            (s) =>
              `${s.courseCode} ${typeLabel(s.type)} ${s.groupNumber}, ${s.day} ${s.startTime}-${s.endTime}, ${s.room}${s.week ? `, week ${s.week}` : ''}`,
          )
          .join('; ')}`,
        x,
        doc.y,
        { width },
      );
    doc.y += 4;
  }
}

function drawCourses(doc, data, x, width) {
  const { courses, totalCreditHours } = data.registered;
  const rowH = 13;
  const needed = 20 + (courses.length + 2) * rowH;
  if (doc.y + needed > doc.page.height - doc.page.margins.bottom - 14) doc.addPage();

  doc.y += 6;
  doc
    .fillColor(COLORS.text)
    .font('Helvetica-Bold')
    .fontSize(11)
    .text('Registered courses', x, doc.y);
  doc.y += 4;

  const cols = [
    { label: 'Code', w: 90 },
    { label: 'Course name', w: width - 90 - 120 - 90 },
    { label: 'Components', w: 120 },
    { label: 'Credit hours', w: 90, align: 'right' },
  ];
  const row = (values, { bold = false, fill = null } = {}) => {
    const ry = doc.y;
    if (fill) doc.rect(x, ry, width, rowH).fill(fill);
    let cx = x;
    cols.forEach((c, i) => {
      doc
        .fillColor(COLORS.text)
        .font(bold ? 'Helvetica-Bold' : 'Helvetica')
        .fontSize(9)
        .text(String(values[i] ?? ''), cx + 4, ry + 3, {
          width: c.w - 8,
          align: c.align ?? 'left',
          lineBreak: false,
          ellipsis: true,
        });
      cx += c.w;
    });
    doc
      .lineWidth(0.5)
      .strokeColor(COLORS.border)
      .moveTo(x, ry + rowH)
      .lineTo(x + width, ry + rowH)
      .stroke();
    doc.y = ry + rowH;
  };

  row(
    cols.map((c) => c.label),
    { bold: true, fill: COLORS.dayFill },
  );
  courses.forEach((c) =>
    row([c.code, c.name, c.components.map(typeLabel).join(', '), c.creditHours]),
  );
  row(['', 'Total', '', totalCreditHours], { bold: true });
}

/**
 * REQ-049: renders the processed schedule as a one-page A4 landscape PDF and resolves with its bytes.
 * data = { student, term, kind, groupNumber, updatedAt, days, daysOff, registered: { courses, totalCreditHours } }
 */
export function renderSchedulePdf(data) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margin: 32,
      bufferPages: true,
      info: {
        Title: `Weekly Schedule - ${data.student.fullName} - ${data.term.season} ${data.term.academicYear}`,
        Author: 'University Scheduling System',
      },
    });

    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const x = doc.page.margins.left;
    const width = doc.page.width - doc.page.margins.left - doc.page.margins.right;

    drawHeader(doc, data, x, width);
    drawGrid(doc, data, x, width);
    drawCourses(doc, data, x, width);

    // Footer on every page
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i += 1) {
      doc.switchToPage(i);
      const { bottom } = doc.page.margins;
      doc.page.margins.bottom = 0; // allow writing in the bottom margin without adding a page
      const fy = doc.page.height - bottom + 8;
      doc
        .fillColor(COLORS.muted)
        .font('Helvetica')
        .fontSize(7.5)
        .text(
          `University Scheduling System  |  Last updated ${formatDate(data.updatedAt)}  |  Generated ${formatDate(new Date())}  |  Page ${i + 1} of ${range.count}`,
          x,
          fy,
          { width, align: 'center', lineBreak: false },
        );
      doc.page.margins.bottom = bottom;
    }

    doc.end();
  });
}
