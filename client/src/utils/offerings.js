// Mirror the supported backend enums until a metadata endpoint exists.
export const OFFERING_MAJORS = ['CS', 'DMET'];
export const SLOT_TYPES = ['lecture', 'tutorial', 'lab'];
export const SLOT_DAYS = ['Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday'];
const TIME_PATTERN = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

// Give dynamic rows stable UI identifiers which are never submitted to the API.
export function createRow(values) {
  return { key: crypto.randomUUID(), ...values };
}

// Start with empty required fields rather than invented course or timetable data.
export function createOfferingDraft() {
  return {
    course: { code: '', name: '' },
    term: '',
    instructors: [createRow({ name: '' })],
    eligibleGroups: [createRow({ major: '', semester: '' })],
    isPublished: false,
    slots: [createSlot('lecture')],
  };
}

// Prepare an empty lecture, tutorial or lab for the administrator to complete.
export function createSlot(type) {
  return createRow({ type, groupNumber: '', day: '', startTime: '', endTime: '', room: '', maxCapacity: '' });
}

// Validate the current contract without imposing curriculum or overlap rules.
export function validateOfferingDraft(draft) {
  if (!/\S/.test(draft.course.code) || !draft.course.name.trim()) {
    return 'Enter the exact curriculum course code and course name.';
  }
  if (!/^[a-f\d]{24}$/i.test(draft.term.trim())) return 'Enter a valid 24-character academic term ID.';
  // Require every dynamically added instructor row to contain a name.
  if (draft.instructors.some((row) => !row.name.trim())) return 'Complete every instructor name.';
  // Validate each eligible major and semester against the existing server contract.
  if (draft.eligibleGroups.some((row) => !OFFERING_MAJORS.includes(row.major)
    || !Number.isInteger(Number(row.semester)) || Number(row.semester) < 1 || Number(row.semester) > 12)) {
    return 'Choose a major and a semester from 1 to 12 for every eligible group.';
  }
  // A lecture is required; optional tutorials and labs use the same slot shape.
  if (!draft.slots.some((slot) => slot.type === 'lecture')) return 'Add at least one lecture slot.';
  for (const [index, slot] of draft.slots.entries()) {
    if (!SLOT_TYPES.includes(slot.type) || !SLOT_DAYS.includes(slot.day)
      || !TIME_PATTERN.test(slot.startTime) || !TIME_PATTERN.test(slot.endTime)
      || slot.endTime <= slot.startTime || !slot.room.trim()
      || !Number.isSafeInteger(Number(slot.groupNumber)) || Number(slot.groupNumber) < 1
      || !Number.isSafeInteger(Number(slot.maxCapacity)) || Number(slot.maxCapacity) < 1) {
      return `Complete slot ${index + 1}: positive whole group/capacity values and an end time after its start are required.`;
    }
  }
  return '';
}

// Convert form strings to API numbers and omit all UI identifiers and server-owned counts.
export function buildOfferingPayload(draft) {
  return {
    course: { code: draft.course.code, name: draft.course.name.trim() },
    term: draft.term.trim(),
    // Instructor names are the approved temporary contract.
    instructors: draft.instructors.map((row) => row.name.trim()),
    // Semester inputs arrive as strings from the form.
    eligibleGroups: draft.eligibleGroups.map((row) => ({ major: row.major, semester: Number(row.semester) })),
    isPublished: draft.isPublished,
    // Only writable slot fields belong in a creation request.
    slots: draft.slots.map((slot) => ({
      type: slot.type,
      groupNumber: Number(slot.groupNumber),
      day: slot.day,
      startTime: slot.startTime,
      endTime: slot.endTime,
      room: slot.room.trim(),
      maxCapacity: Number(slot.maxCapacity),
    })),
  };
}
