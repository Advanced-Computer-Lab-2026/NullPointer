// REQ-064: the reasons an advisor can give for removing a mandatory course. The values are MANDATORY_REMOVAL_REASONS
// in server/src/config/constants.js: keep them in sync.
export const REMOVAL_REASONS = [
  {
    value: 'makeup_eligibility',
    label: 'Makeup eligibility',
    hint: 'The course is wrongly mandatory: the student can still take the first makeup, or the second if they have one or two failed courses.',
  },
  {
    value: 'deferral_over_157_hours',
    label: 'Deferral: more than 157 completed hours',
    hint: 'The student completed more than 157 hours, so the course can be deferred.',
  },
  {
    value: 'restricted_course_pair',
    label: 'Deferral: restricted course pair',
    hint: 'The student would take a restricted pair of CS, Math or Physics courses in the same term.',
  },
];

export const reasonLabel = (value) =>
  REMOVAL_REASONS.find((reason) => reason.value === value)?.label ?? value;
