import dayjs from 'dayjs';

// Display helpers for the extra-hours pages (UI_GUIDE section 5: money "EGP 1,250.00", dates "6 Nov 2026").

// 2800 -> "EGP 2,800.00"
export const formatMoney = (amount) =>
  `EGP ${Number(amount ?? 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// "2026-10-14T12:00:00.000Z" -> "14 Oct 2026"; nothing -> "-"
export const formatDate = (value) => (value ? dayjs(value).format('D MMM YYYY') : '-');

// { academicYear: '2026/2027', season: 'Winter' } -> "2026/2027 Winter"; nothing -> "-"
export const termLabel = (term) => (term ? `${term.academicYear} ${term.season}` : '-');

// 3 -> "3 hours", 1 -> "1 hour"
export const formatHours = (hours) => `${hours} ${hours === 1 ? 'hour' : 'hours'}`;
