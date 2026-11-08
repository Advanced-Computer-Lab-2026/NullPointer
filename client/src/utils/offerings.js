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
    course: '',
    term: '',
    instructors: [createRow({ name: '' })],
    eligibleGroups: [createRow({ major: '', semester: '' })],
    isPublished: false,
    slots: [createSlot('lecture')],
  };
}

// Prepare an empty lecture, tutorial or lab for the administrator to complete.
export function createSlot(type) {
  return createRow({
    type,
    groupNumber: '',
    day: '',
    startTime: '',
    endTime: '',
    room: '',
    maxCapacity: '',
  });
}

// Preserve the existing string result while sharing the precise field validation rules.
export function validateOfferingDraft(draft) {
  return Object.values(getOfferingFieldErrors(draft))[0] || '';
}

// Associate every invalid value with the exact form field that can correct it.
export function getOfferingFieldErrors(draft) {
  const errors = {};
  if (!/^[a-f\d]{24}$/i.test(draft.course.trim())) errors.course = 'Choose a catalogue course.';
  if (!/^[a-f\d]{24}$/i.test(draft.term.trim())) errors.term = 'Choose an academic term.';
  if (!draft.instructors.length) errors.instructors = 'Add at least one instructor.';
  if (!draft.eligibleGroups.length) errors.eligibleGroups = 'Add at least one eligible group.';
  if (!draft.slots.length) errors.slots = 'Add at least one teaching slot.';
  for (const [index, row] of draft.instructors.entries()) {
    if (!row.name.trim()) errors[`instructors.${index}`] = 'Enter an instructor name.';
  }
  for (const [index, row] of draft.eligibleGroups.entries()) {
    if (!OFFERING_MAJORS.includes(row.major))
      errors[`eligibleGroups.${index}.major`] = 'Choose a major.';
    if (
      !Number.isInteger(Number(row.semester)) ||
      Number(row.semester) < 1 ||
      Number(row.semester) > 12
    ) {
      errors[`eligibleGroups.${index}.semester`] = 'Enter a whole semester from 1 to 12.';
    }
  }
  for (const [index, slot] of draft.slots.entries()) {
    const prefix = `slots.${index}`;
    if (!SLOT_TYPES.includes(slot.type)) errors[`${prefix}.type`] = 'Choose a slot type.';
    if (!Number.isSafeInteger(Number(slot.groupNumber)) || Number(slot.groupNumber) < 1)
      errors[`${prefix}.groupNumber`] = 'Enter a positive whole group number.';
    if (!SLOT_DAYS.includes(slot.day)) errors[`${prefix}.day`] = 'Choose a day.';
    if (!slot.room.trim()) errors[`${prefix}.room`] = 'Enter a room.';
    if (!TIME_PATTERN.test(slot.startTime))
      errors[`${prefix}.startTime`] = 'Enter a valid start time.';
    if (!TIME_PATTERN.test(slot.endTime)) errors[`${prefix}.endTime`] = 'Enter a valid end time.';
    else if (TIME_PATTERN.test(slot.startTime) && slot.endTime <= slot.startTime)
      errors[`${prefix}.endTime`] = 'End time must be after start time.';
    if (!Number.isSafeInteger(Number(slot.maxCapacity)) || Number(slot.maxCapacity) < 1)
      errors[`${prefix}.maxCapacity`] = 'Enter a positive whole maximum capacity.';
  }
  return errors;
}

// Translate API paths and known reference failures into editable form fields.
export function getOfferingServerFieldErrors(requestError, draft) {
  const errors = {};
  const data = requestError.response?.data;
  for (const detail of Array.isArray(data?.details) ? data.details : []) {
    let path = Array.isArray(detail.path)
      ? detail.path.join('.')
      : String(detail.path ?? '').replace(/\[(\d+)\]/g, '.$1');
    if (/^slots\.\d+$/.test(path) && /endTime|end time/i.test(detail.message)) path += '.endTime';
    if (path === 'instructors') path = 'instructors.0';
    if (path === 'eligibleGroups') path = 'eligibleGroups.0.major';
    if (path === 'slots') path = 'slots.0.type';
    const [collection, index, field] = path.split('.');
    const row = draft[collection]?.[Number(index)];
    if (
      ['course', 'term', 'isPublished'].includes(path) ||
      (collection === 'instructors' && row && !field) ||
      (['eligibleGroups', 'slots'].includes(collection) && row && field in row)
    ) {
      errors[path] = detail.message;
    }
  }
  if (data?.message === 'Catalogue course not found') errors.course = data.message;
  if (data?.message === 'Academic term not found') errors.term = data.message;
  if (data?.message?.startsWith('Duplicate value for:')) {
    for (const field of data.message.slice('Duplicate value for:'.length).split(',')) {
      if (['course', 'term'].includes(field.trim()))
        errors[field.trim()] = 'An offering already exists for this course and academic term.';
    }
  }
  return errors;
}

// Convert form strings to API numbers and omit all UI identifiers and server-owned counts.
export function buildOfferingPayload(draft) {
  return {
    course: draft.course.trim(),
    term: draft.term.trim(),
    // Instructor names are the approved temporary contract.
    instructors: draft.instructors.map((row) => row.name.trim()),
    // Semester inputs arrive as strings from the form.
    eligibleGroups: draft.eligibleGroups.map((row) => ({
      major: row.major,
      semester: Number(row.semester),
    })),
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
