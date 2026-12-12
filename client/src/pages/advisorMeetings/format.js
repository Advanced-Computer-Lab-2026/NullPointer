import dayjs from 'dayjs';

// Display helpers for the advisor meeting pages (UI_GUIDE section 5: dates "6 Dec 2026").

// "2026-12-06" or an instant -> "Sunday 6 Dec"
export const formatDay = (value) => (value ? dayjs(value).format('dddd D MMM') : '-');

// An instant -> "Sunday 6 Dec 2026, 10:15"
export const formatWhen = (value) => (value ? dayjs(value).format('dddd D MMM YYYY, HH:mm') : '-');

// An instant -> "10:15"
export const formatTime = (value) => (value ? dayjs(value).format('HH:mm') : '-');

// "10:00", "11:30" -> 90
export const minutesBetween = (startTime, endTime) => {
  const toMinutes = (time) => {
    const [h, m] = String(time).split(':').map(Number);
    return h * 60 + m;
  };
  return toMinutes(endTime) - toMinutes(startTime);
};
