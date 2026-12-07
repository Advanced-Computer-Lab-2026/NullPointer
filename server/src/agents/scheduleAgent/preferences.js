import { PREFERENCE_TYPES } from '../../config/constants.js';
import { keyOf, toMinutes, typeLabel } from './schedule.js';

// The student's scheduling preferences (REQ-057), scored against a set of sessions. Preferences are not guaranteed
// (REQ-057/058): they only order schedules that already pass every rule. Pure: no database, no AI.

const T = PREFERENCE_TYPES;

// Preferences sorted by priority (1 = most important), as the student ranked them.
export const byPriority = (items = []) => [...items].sort((a, b) => a.priority - b.priority);

// True when the preference has no day (any day) or the session is on its day.
const onDay = (pref, session) => !pref.day || session.day === pref.day;
// True when the session overlaps the preference's time range.
const overlapsRange = (pref, s) => s.startTime < pref.endTime && pref.startTime < s.endTime;
// True when the session lies completely inside the preference's time range.
const insideRange = (pref, s) => s.startTime >= pref.startTime && s.endTime <= pref.endTime;

// A preference in plain words, for the report: "Thursday off", "Avoid Sunday 08:15-10:00".
export function describePreference(pref) {
  const range = pref.startTime && pref.endTime ? `${pref.startTime}-${pref.endTime}` : '';
  const day = pref.day ? `${pref.day} ` : '';
  switch (pref.type) {
    case T.DESIRED_DAY_OFF:
      return `${pref.day} off`;
    case T.AVOIDED_DAY:
      return `Avoid ${pref.day}`;
    case T.PREFERRED_DAY:
      return `Classes on ${pref.day}`;
    case T.AVOIDED_TIME_RANGE:
      return `Avoid ${day}${range}`.trim();
    case T.PREFERRED_TIME_RANGE:
      return `Classes between ${range}${pref.day ? ` on ${pref.day}` : ''}`;
    case T.PREFERRED_GROUP: {
      const scope = [pref.courseCode, pref.slotType ? typeLabel(pref.slotType).toLowerCase() : '']
        .filter(Boolean)
        .join(' ');
      return `Group ${pref.groupNumber}${scope ? ` for ${scope}` : ''}`;
    }
    default:
      return 'Preference';
  }
}

// One preference against the sessions: { penalty, relevant, offending }. penalty 0 = met.
// `monotone` is false for the one type where adding a session can lower the penalty (classes on a preferred day).
export function evaluatePreference(pref, sessions) {
  switch (pref.type) {
    case T.DESIRED_DAY_OFF:
    case T.AVOIDED_DAY: {
      const offending = sessions.filter((s) => s.day === pref.day);
      return { penalty: offending.length, relevant: sessions.length, offending, monotone: true };
    }
    case T.PREFERRED_DAY: {
      const has = sessions.some((s) => s.day === pref.day);
      return { penalty: has ? 0 : 1, relevant: 1, offending: [], monotone: false };
    }
    case T.AVOIDED_TIME_RANGE: {
      if (!pref.startTime || !pref.endTime)
        return { penalty: 0, relevant: 0, offending: [], monotone: true };
      const relevant = sessions.filter((s) => onDay(pref, s));
      const offending = relevant.filter((s) => overlapsRange(pref, s));
      return { penalty: offending.length, relevant: relevant.length, offending, monotone: true };
    }
    case T.PREFERRED_TIME_RANGE: {
      if (!pref.startTime || !pref.endTime)
        return { penalty: 0, relevant: 0, offending: [], monotone: true };
      const relevant = sessions.filter((s) => onDay(pref, s));
      const offending = relevant.filter((s) => !insideRange(pref, s));
      return { penalty: offending.length, relevant: relevant.length, offending, monotone: true };
    }
    case T.PREFERRED_GROUP: {
      const relevant = sessions.filter(
        (s) =>
          (!pref.courseCode || keyOf(s.courseCode) === keyOf(pref.courseCode)) &&
          (!pref.slotType || s.type === pref.slotType),
      );
      const offending = relevant.filter((s) => Number(s.groupNumber) !== Number(pref.groupNumber));
      return { penalty: offending.length, relevant: relevant.length, offending, monotone: true };
    }
    default:
      return { penalty: 0, relevant: 0, offending: [], monotone: true };
  }
}

// Days on campus and the minutes of waiting between classes, the tie-breakers when preferences are equal.
function campusDaysAndGaps(sessions) {
  const byDay = new Map();
  for (const s of sessions) {
    if (!byDay.has(s.day)) byDay.set(s.day, []);
    byDay.get(s.day).push(s);
  }
  let gaps = 0;
  for (const list of byDay.values()) {
    const sorted = [...list].sort((a, b) => a.startTime.localeCompare(b.startTime));
    for (let i = 1; i < sorted.length; i += 1) {
      gaps += Math.max(0, toMinutes(sorted[i].startTime) - toMinutes(sorted[i - 1].endTime));
    }
  }
  return { days: byDay.size, gaps };
}

// The score of a schedule: one penalty per preference in priority order, then days on campus, then waiting minutes.
// Compared lexicographically, so a higher-priority preference is never traded for a lower one.
export function scoreSessions(prefs, sessions) {
  const { days, gaps } = campusDaysAndGaps(sessions);
  return [...prefs.map((p) => evaluatePreference(p, sessions).penalty), days, gaps];
}

// A lower bound of the final score for a partial schedule: only parts that can grow when sessions are added count
// (a preferred day may still be met, waiting minutes may still shrink). Used to stop exploring hopeless branches.
export function lowerBound(prefs, sessions) {
  const { days } = campusDaysAndGaps(sessions);
  return [
    ...prefs.map((p) => {
      const result = evaluatePreference(p, sessions);
      return result.monotone ? result.penalty : 0;
    }),
    days,
    0,
  ];
}

// < 0 when score a is better (smaller) than b.
export function compareScores(a, b) {
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const diff = (a[i] ?? 0) - (b[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// The preferences report of a final schedule: met, partly met or not met, and why. `courses` are the solver inputs
// (with every slot), so "why" can say when there was no other choice.
export function preferenceReport(prefs, sessions, courses) {
  const courseByKey = new Map(courses.map((c) => [keyOf(c.code), c]));
  return prefs.map((pref) => {
    const result = evaluatePreference(pref, sessions);
    let status = 'met';
    if (result.penalty > 0) status = result.relevant > result.penalty ? 'partly' : 'not_met';
    const why = result.offending.map((s) => {
      const course = courseByKey.get(keyOf(s.courseCode));
      const others = (course?.slots ?? []).filter(
        (slot) =>
          slot.type === s.type &&
          slot.id !== s.slotId &&
          (slot.remaining > 0 || course.heldSlotIds?.has(slot.id)) &&
          evaluatePreference(pref, [{ ...s, ...slot, slotId: slot.id }]).penalty === 0,
      );
      const what = `${s.courseCode} ${typeLabel(s.type).toLowerCase()} (${s.day} ${s.startTime})`;
      return others.length
        ? `${what}: another slot existed, but it clashed or broke a higher-priority preference`
        : `${what}: no other ${typeLabel(s.type).toLowerCase()} slot with free seats fits this preference`;
    });
    if (pref.type === T.PREFERRED_DAY && result.penalty > 0) {
      why.push(`No course has a usable slot on ${pref.day} in this schedule`);
    }
    return {
      priority: pref.priority,
      text: describePreference(pref),
      status,
      why,
    };
  });
}
