// Shared by the schedule pages and components (REQ-031, REQ-032, REQ-033).
import { alpha } from '@mui/material/styles';

// GUC teaching slots: the columns of the weekly calendar
export const TIME_SLOTS = [
  { label: '1st', start: '08:15', end: '09:45' },
  { label: '2nd', start: '10:00', end: '11:30' },
  { label: '3rd', start: '11:45', end: '13:15' },
  { label: '4th', start: '13:45', end: '15:15' },
  { label: '5th', start: '15:45', end: '17:15' },
];

export const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

// Slot types as the server sends them (lowercase, like the Offering model) and their display names
export const SLOT_TYPE_LABELS = {
  lecture: 'Lecture',
  tutorial: 'Tutorial',
  lab: 'Lab',
};
export const SLOT_TYPE_ORDER = ['lecture', 'tutorial', 'lab'];

// Base colour of each slot type for light and dark mode (the same hues as the printed PDF)
const SLOT_HUES = {
  lecture: { light: '#2563EB', dark: '#7AA7F7' },
  tutorial: { light: '#15803D', dark: '#5BD48A' },
  lab: { light: '#B45309', dark: '#F5B342' },
};
const FALLBACK_HUE = { light: '#6B7280', dark: '#9CA3AF' };

/** Colours for one slot type in the current theme: text/border colour, soft background and stronger border. */
export function slotTone(theme, type) {
  const dark = theme.palette.mode === 'dark';
  const hue = (SLOT_HUES[type] ?? FALLBACK_HUE)[dark ? 'dark' : 'light'];
  return {
    main: hue,
    bg: alpha(hue, dark ? 0.16 : 0.09),
    border: alpha(hue, dark ? 0.55 : 0.4),
  };
}

// The schedule workflow, in order. Students never see drafts.
// `student` and `staff` are the explanations shown to each audience.
export const SCHEDULE_STEPS = [
  {
    status: 'Draft',
    label: 'Draft',
    student: 'Your advisor is still preparing your schedule.',
    staff: 'The advisor is still preparing this schedule. The student cannot see it yet.',
  },
  {
    status: 'Ready for Student Review',
    label: 'Ready for review',
    student:
      'Your advisor has prepared this schedule for your review. It becomes final once it is processed.',
    staff: 'Shared with the student for review.',
  },
  {
    status: 'Processed',
    label: 'Processed',
    student: 'This is your final schedule for the term.',
    staff: 'This is the final schedule for the term.',
  },
];

const minutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** Contact hours per week from the calendar days (sum of session lengths). */
export function weeklyHours(days) {
  const total = days
    .flatMap((d) => d.sessions)
    .reduce((sum, s) => sum + minutes(s.endTime) - minutes(s.startTime), 0);
  return Math.round((total / 60) * 10) / 10;
}

/** Registered courses worked out from the calendar days (used on the staff page). */
export function coursesFromDays(days) {
  const byOffering = new Map();
  for (const s of days.flatMap((d) => d.sessions)) {
    if (!byOffering.has(s.offeringId)) {
      byOffering.set(s.offeringId, {
        offeringId: s.offeringId,
        code: s.courseCode,
        name: s.courseName,
        creditHours: s.creditHours ?? 0,
        types: new Set(),
      });
    }
    byOffering.get(s.offeringId).types.add(s.type);
  }
  const courses = [...byOffering.values()]
    .map(({ types, ...c }) => ({ ...c, components: SLOT_TYPE_ORDER.filter((t) => types.has(t)) }))
    .sort((a, b) => a.code.localeCompare(b.code));
  return {
    courses,
    courseCount: courses.length,
    totalCreditHours: courses.reduce((sum, c) => sum + c.creditHours, 0),
  };
}