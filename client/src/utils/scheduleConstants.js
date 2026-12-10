// Shared by the schedule pages and components (REQ-031, REQ-032, REQ-033).

// GUC teaching slots: the columns of the weekly calendar. Four 2-hour slots (2 hours = 1 lecture, tutorial or lab).
export const TIME_SLOTS = [
  { label: '1st', start: '08:30', end: '10:30' },
  { label: '2nd', start: '10:45', end: '12:45' },
  { label: '3rd', start: '13:00', end: '15:00' },
  { label: '4th', start: '15:15', end: '17:15' },
];

export const WEEK_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];

// Slot types as the server sends them (lowercase, like the Offering model) and their display names
export const SLOT_TYPE_LABELS = {
  lecture: 'Lecture',
  tutorial: 'Tutorial',
  lab: 'Lab',
};
export const SLOT_TYPE_ORDER = ['lecture', 'tutorial', 'lab'];

// Colours of each slot type come from the theme (palette.slot in src/theme.js), so every timetable, legend and PDF
// preview uses the same lecture, tutorial and lab colours in light and dark mode.
/** Colours for one slot type in the current theme: text/border colour, soft background and stronger border. */
export function slotTone(theme, type) {
  const slots = (theme.vars ?? theme).palette.slot;
  const tone = slots?.[type] ?? slots?.other;
  if (tone) return { main: tone.main, bg: tone.bg, border: tone.border };
  // A plain theme without the Wovn palette (some tests): neutral greys from the default palette.
  const p = (theme.vars ?? theme).palette;
  return { main: p.text.secondary, bg: p.action.hover, border: p.divider };
}

// Schedule statuses (standard schedules REQ-030, advising schedules REQ-062 on), with what each audience is told.
// Students never see a draft; advisors and coordinators do.
export const SCHEDULE_STATUSES = {
  draft: {
    label: 'Draft',
    student: '',
    staff: 'This draft is still being prepared and is not visible to the student.',
  },
  ready_for_review: {
    label: 'Ready for Student Review',
    student: 'Your advisor has finished your schedule. Review it; it is not final yet.',
    staff: 'The student can now review this schedule. It is not final yet.',
  },
  processed: {
    label: 'Processed',
    student: 'This is your final schedule for the term.',
    staff: 'This is the final schedule for the term.',
  },
};

// Label for a session held every other week (week is 'A', 'B' or null).
export const weekLabel = (week) => (week ? `Week ${week} only` : '');

const minutes = (time) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

/** Contact hours per week from the calendar days. A week A/B session counts as half its length. */
export function weeklyHours(days) {
  const total = days
    .flatMap((d) => d.sessions)
    .reduce((sum, s) => sum + (minutes(s.endTime) - minutes(s.startTime)) * (s.week ? 0.5 : 1), 0);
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
