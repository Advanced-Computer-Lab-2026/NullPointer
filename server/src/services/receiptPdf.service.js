import PDFDocument from 'pdfkit';
import { PAYMENT_METHODS } from '../config/constants.js';
import { DOCUMENT_KINDS } from './myExtraHours.service.js';

// REQ-094: renders a payment receipt or a deferred-payment confirmation (getMyRecordDocument) as a PDF buffer. A paid
// receipt shows the payment method and transaction reference; a deferred-payment confirmation shows the installment,
// the amount due and the confirmation date, and says plainly that it is not a payment receipt. REQ-102: a refunded
// payment or a cancelled deferred charge says so at the top, with the date and the reason. Owner: Omar Ahmed.

const COLORS = {
  text: '#1F2937',
  muted: '#6B7280',
  border: '#D1D5DB',
  notice: '#FEF3C7',
  reversal: '#FEE2E2',
};
const METHOD_LABELS = {
  [PAYMENT_METHODS.WALLET]: 'Wallet',
  [PAYMENT_METHODS.GATEWAY]: 'Card (online)',
};
const LABEL_WIDTH = 170;
const TIME_ZONE = 'Africa/Cairo';

// 2800 -> "EGP 2,800.00"
export const formatAmount = (amount) =>
  `EGP ${Number(amount ?? 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;

const formatDate = (value) =>
  value
    ? new Date(value).toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: TIME_ZONE,
      })
    : '-';

const formatDateTime = (value) =>
  value
    ? `${new Date(value).toLocaleString('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
        timeZone: TIME_ZONE,
      })} (Cairo time)`
    : '-';

const termLabel = (term) => (term ? `${term.academicYear} ${term.season}` : '-');

// "receipt-WAL-3F9A1C2B7D4E.pdf" or "deferred-payment-confirmation-DEF-3F9A1C2B7D4E.pdf"
export function receiptFileName(document) {
  const safe = (value) => String(value ?? '').replace(/[^A-Za-z0-9_-]+/g, '-');
  return document.kind === DOCUMENT_KINDS.RECEIPT
    ? `receipt-${safe(document.payment?.transactionRef ?? document.id)}.pdf`
    : `deferred-payment-confirmation-${safe(document.deferral?.deferredChargeRef ?? document.id)}.pdf`;
}

// The label and value rows of the document, in order.
function detailRows(document) {
  const rows = [
    ['Student', `${document.student.fullName ?? '-'} (${document.student.studentId ?? '-'})`],
    ['Term', termLabel(document.request?.term)],
    ['Extra hours', String(document.request?.totalHours ?? '-')],
  ];
  if (document.kind === DOCUMENT_KINDS.RECEIPT) {
    return [
      ...rows,
      ['Amount paid', formatAmount(document.amount)],
      ['Payment method', METHOD_LABELS[document.payment.method] ?? '-'],
      ['Transaction reference', document.payment.transactionRef ?? '-'],
      ['Paid on', formatDateTime(document.payment.paidAt)],
    ];
  }
  return [
    ...rows,
    [
      document.reversal ? 'Amount (no longer due)' : 'Amount due',
      formatAmount(document.deferral.amountDue),
    ],
    ['Installment', document.deferral.installment.label ?? '-'],
    ['Installment due date', formatDate(document.deferral.installment.dueDate)],
    ['Deferred-charge reference', document.deferral.deferredChargeRef ?? '-'],
    ['Confirmed on', formatDateTime(document.deferral.confirmedAt)],
  ];
}

// REQ-102: the notice of a refunded payment or a cancelled deferred charge.
function reversalText(document) {
  const when = formatDateTime(document.reversal.at);
  const why = document.reversal.reason ? ` Reason: ${document.reversal.reason}` : '';
  return document.kind === DOCUMENT_KINDS.RECEIPT
    ? `Refunded: this payment was refunded to the student's wallet on ${when}.${why}`
    : `Cancelled: this deferred charge was removed from the installment on ${when}. Nothing is due, and ` +
        `nothing was paid: this is not a payment receipt.${why}`;
}

export function buildReceiptPdf(document, { now = new Date() } = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 50 });
    const chunks = [];
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = doc.page.margins.left;
    const width = doc.page.width - left - doc.page.margins.right;
    const isReceipt = document.kind === DOCUMENT_KINDS.RECEIPT;

    doc
      .fillColor(COLORS.text)
      .font('Helvetica-Bold')
      .fontSize(18)
      .text('German University in Cairo', { align: 'center' });
    doc.fontSize(14).text(document.title, { align: 'center' });
    doc.moveDown(0.3);
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor(COLORS.muted)
      .text('Extra credit hours', { align: 'center' });
    doc.moveDown(1.2);

    // A shaded box with a bold message across the page.
    const notice = (text, fill) => {
      const top = doc.y;
      doc.font('Helvetica-Bold').fontSize(10);
      const height = doc.heightOfString(text, { width: width - 20 }) + 16;
      doc.rect(left, top, width, height).fill(fill);
      doc.fillColor(COLORS.text).text(text, left + 10, top + 8, { width: width - 20 });
      doc.y = top + height + 14;
    };

    // REQ-102: a reversed record says so first, so it is never mistaken for money paid or owed now.
    if (document.reversal) notice(reversalText(document), COLORS.reversal);

    // A deferred-payment confirmation must never read as a paid receipt. A cancelled one says so in the notice above
    // instead, because "the amount below is due" is no longer true.
    if (!isReceipt && !document.reversal) {
      notice(
        'This is a deferred-payment confirmation, not a payment receipt. Nothing has been paid yet: the amount ' +
          'below is due with the installment shown.',
        COLORS.notice,
      );
    }

    for (const [label, value] of detailRows(document)) {
      const y = doc.y;
      doc.font('Helvetica').fontSize(10).fillColor(COLORS.muted).text(label, left, y, {
        width: LABEL_WIDTH,
      });
      doc
        .font('Helvetica-Bold')
        .fillColor(COLORS.text)
        .text(value, left + LABEL_WIDTH, y, { width: width - LABEL_WIDTH });
      doc.y = Math.max(doc.y, y + 14) + 4;
    }

    const courses = document.request?.courses ?? [];
    if (courses.length) {
      doc.moveDown(1);
      doc.font('Helvetica-Bold').fontSize(12).fillColor(COLORS.text).text('Courses', left);
      doc.moveDown(0.4);
      const cols = [
        { label: 'Course', x: left, w: 200, align: 'left' },
        { label: 'Hours', x: left + 200, w: 80, align: 'right' },
        { label: 'Type', x: left + 290, w: 80, align: 'left' },
        { label: 'Subtotal', x: left + 370, w: width - 370, align: 'right' },
      ];
      const row = (cells, bold) => {
        const y = doc.y;
        doc
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(10)
          .fillColor(COLORS.text);
        cols.forEach((col, i) =>
          doc.text(String(cells[i]), col.x, y, {
            width: col.w,
            align: col.align,
            lineBreak: false,
          }),
        );
        doc.y = y + 16;
      };
      row(
        cols.map((col) => col.label),
        true,
      );
      doc
        .moveTo(left, doc.y - 3)
        .lineTo(left + width, doc.y - 3)
        .strokeColor(COLORS.border)
        .stroke();
      // "CSEN 701 Embedded Systems", shortened with "..." when it is wider than the Course column
      const courseLabel = (course) => {
        const full = [course.courseCode, course.courseName].filter(Boolean).join(' ');
        doc.font('Helvetica').fontSize(10);
        const fits = (text) => doc.widthOfString(text) <= cols[0].w - 6;
        if (fits(full)) return full;
        let cut = full;
        while (cut.length > course.courseCode.length && !fits(`${cut}...`)) cut = cut.slice(0, -1);
        return `${cut.trimEnd()}...`;
      };
      for (const course of courses) {
        row(
          [
            courseLabel(course),
            course.hours,
            course.isRepeat ? 'Repeated' : 'New',
            formatAmount(course.subtotal),
          ],
          false,
        );
      }
      doc
        .moveTo(left, doc.y - 3)
        .lineTo(left + width, doc.y - 3)
        .strokeColor(COLORS.border)
        .stroke();
      row(['Total', document.request.totalHours ?? '', '', formatAmount(document.amount)], true);
    }

    doc.moveDown(2);
    doc
      .font('Helvetica')
      .fontSize(8)
      .fillColor(COLORS.muted)
      .text(
        `Generated on ${formatDateTime(now)}. No card numbers or security codes are stored or shown.`,
        left,
        doc.y,
        { width, align: 'center' },
      );

    doc.end();
  });
}
