import Preference from '../models/Preference.js';
import Student from '../models/Student.js';
import { ApiError } from '../utils/ApiError.js';
import { PREFERENCE_TYPES as T, WEEK_DAYS } from '../config/constants.js';
import { findTermById, findOpenAdvisingTerm, findLatestTerm } from './termLookup.js';

export const PREFERENCES_DISCLAIMER =
  'Preferences are not guaranteed. They cannot override mandatory courses, prerequisites, published offerings, capacity, timetable-clash rules, credit-hour limits or approved extra-hour rules.';

const DAY_TYPES = [T.PREFERRED_DAY, T.AVOIDED_DAY, T.DESIRED_DAY_OFF];
const RANGE_TYPES = [T.PREFERRED_TIME_RANGE, T.AVOIDED_TIME_RANGE];
const LABELS = {
  [T.PREFERRED_DAY]: 'preferred day',
  [T.AVOIDED_DAY]: 'avoided day',
  [T.DESIRED_DAY_OFF]: 'desired day off',
  [T.PREFERRED_TIME_RANGE]: 'preferred time range',
  [T.AVOIDED_TIME_RANGE]: 'avoided time range',
  [T.PREFERRED_GROUP]: 'preferred group',
};

// A readable one-line description of a preference, used in error messages.
export function describePreference(p) {
  if (DAY_TYPES.includes(p.type)) return `${LABELS[p.type]} ${p.day}`;
  if (RANGE_TYPES.includes(p.type))
    return `${LABELS[p.type]} ${p.startTime}-${p.endTime}${p.day ? ` on ${p.day}` : ''}`;
  const target = [p.courseCode, p.slotType].filter(Boolean).join(' ');
  return `${LABELS[p.type]} ${p.groupNumber}${target ? ` (${target})` : ''}`;
}

const identityOf = (p) => {
  if (DAY_TYPES.includes(p.type)) return `${p.type}|${p.day}`;
  if (RANGE_TYPES.includes(p.type)) return `${p.type}|${p.day ?? '*'}|${p.startTime}|${p.endTime}`;
  return `${p.type}|${(p.courseCode ?? '*').toUpperCase()}|${p.slotType ?? '*'}|${p.groupNumber}`;
};

/**
 * Checks a submitted preference list for duplicates and contradictions and returns it ranked 1..n.
 * Priorities are either all given (and unique) or all omitted (then the list order is the ranking).
 * Throws ApiError 400 listing every problem found.
 */
export function rankPreferences(items = []) {
  const problems = [];
  const add = (index, message) => problems.push({ path: `items.${index}`, message });

  const given = items.filter((p) => p.priority !== undefined).length;
  if (given !== 0 && given !== items.length) {
    problems.push({
      path: 'items',
      message: 'Give a priority to every preference, or to none of them',
    });
  }
  if (given > 0 && given === items.length) {
    const used = new Set();
    items.forEach((p, i) => {
      if (used.has(p.priority)) add(i, `Priority ${p.priority} is used more than once`);
      used.add(p.priority);
    });
  }

  const seen = new Set();
  items.forEach((p, i) => {
    const key = identityOf(p);
    if (seen.has(key)) add(i, `Duplicate preference: ${describePreference(p)}`);
    seen.add(key);
    if (RANGE_TYPES.includes(p.type) && p.endTime <= p.startTime) {
      add(i, `End time must be after start time (${p.startTime}-${p.endTime})`);
    }
  });

  const daysOf = (type) => new Set(items.filter((p) => p.type === type).map((p) => p.day));
  const preferredDays = daysOf(T.PREFERRED_DAY);
  const unavailableDays = new Set([...daysOf(T.AVOIDED_DAY), ...daysOf(T.DESIRED_DAY_OFF)]);

  items.forEach((p, i) => {
    if (p.type === T.AVOIDED_DAY && preferredDays.has(p.day)) {
      add(i, `${p.day} cannot be both a preferred day and an avoided day`);
    }
    if (p.type === T.DESIRED_DAY_OFF && preferredDays.has(p.day)) {
      add(i, `${p.day} cannot be both a preferred day and a desired day off`);
    }
  });
  if (WEEK_DAYS.every((d) => unavailableDays.has(d))) {
    problems.push({
      path: 'items',
      message: 'Leave at least one teaching day that is not avoided or off',
    });
  }

  const preferredRanges = items.filter((p) => p.type === T.PREFERRED_TIME_RANGE);
  items.forEach((p, i) => {
    if (p.type !== T.AVOIDED_TIME_RANGE) return;
    const clash = preferredRanges.find(
      (q) =>
        // a range without a day applies to every day
        (!q.day || !p.day || q.day === p.day) && p.startTime < q.endTime && q.startTime < p.endTime,
    );
    if (clash) add(i, `${describePreference(p)} overlaps ${describePreference(clash)}`);
  });

  if (problems.length) throw ApiError.badRequest(problems[0].message, problems);

  const ranked = given > 0 ? [...items].sort((a, b) => a.priority - b.priority) : items;
  return ranked.map((p, index) => {
    const clean = { priority: index + 1, type: p.type };
    for (const field of ['day', 'startTime', 'endTime', 'groupNumber', 'courseCode', 'slotType']) {
      if (p[field] !== undefined) clean[field] = p[field];
    }
    return clean;
  });
}

export const isAdvisingOpen = (term, now = new Date()) =>
  Boolean(term?.advisingDeadline) && now < new Date(term.advisingDeadline);

async function studentProfileOf(user) {
  const student = await Student.findOne({ user: user._id }).lean();
  if (!student) throw ApiError.notFound('Student profile not found for this account');
  return student;
}

// The requested term, otherwise the term currently being advised, otherwise (read-only) the latest term.
async function resolveTerm(termId, { forUpdate }) {
  if (termId) {
    const term = await findTermById(termId);
    if (!term) throw ApiError.notFound('Academic term not found');
    return term;
  }
  const open = await findOpenAdvisingTerm();
  if (open) return open;
  const latest = await findLatestTerm();
  if (!latest) throw ApiError.notFound('No academic term has been set up yet');
  if (forUpdate)
    throw ApiError.forbidden(
      'The advising deadline has passed. Preferences can no longer be changed',
    );
  return latest;
}

function present(term, doc) {
  return {
    term: {
      id: String(term._id),
      academicYear: term.academicYear,
      season: term.season,
      advisingDeadline: term.advisingDeadline,
    },
    isOpen: isAdvisingOpen(term),
    submitted: Boolean(doc),
    preferences: doc
      ? {
          items: doc.items,
          note: doc.note ?? '',
          submittedAt: doc.submittedAt,
          updatedAt: doc.updatedAt,
          revision: doc.revision,
        }
      : null,
    disclaimer: PREFERENCES_DISCLAIMER,
  };
}

// REQ-057: the logged-in advising student's latest preferences for the term (preferences is null if none yet).
export async function getMyPreferences(user, { termId } = {}) {
  const student = await studentProfileOf(user);
  const term = await resolveTerm(termId, { forUpdate: false });
  const doc = await Preference.findOne({ student: student._id, term: term._id }).lean();
  return present(term, doc);
}

// REQ-057: submit (first time) or update the preferences, only before the term's advising deadline.
export async function saveMyPreferences(user, { termId, items = [], note = '' }) {
  const student = await studentProfileOf(user);
  const term = await resolveTerm(termId, { forUpdate: true });
  if (!isAdvisingOpen(term)) {
    throw ApiError.forbidden(
      'The advising deadline has passed. Preferences can no longer be changed',
    );
  }

  const ranked = rankPreferences(items);
  // An empty list with no note withdraws submitted preferences; it cannot be a first submission.
  const withdraw = !ranked.length && !note;

  const save = () =>
    Preference.findOneAndUpdate(
      { student: student._id, term: term._id },
      {
        $set: { items: ranked, note },
        $inc: { revision: 1 },
        $setOnInsert: { submittedAt: new Date() },
      },
      { upsert: !withdraw, returnDocument: 'after', runValidators: true },
    ).lean();

  let doc;
  try {
    doc = await save();
  } catch (err) {
    if (err?.code !== 11000) throw err;
    doc = await save(); // two first submissions at the same moment: the second one becomes an update
  }
  if (!doc) throw ApiError.badRequest('Add at least one preference or a note');
  return present(term, doc);
}
