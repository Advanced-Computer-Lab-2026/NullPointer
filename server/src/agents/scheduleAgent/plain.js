// The advisor sees plain explanations of the rules, never requirement numbers (REQ-xxx). Every text the agent shows or
// gives to the model passes through here, whatever service wrote it.

const REFERENCE = /\bREQ[- ]?\d+(?:\s*(?:\/|,|-|and|to|&)\s*(?:REQ[- ]?)?\d+)*/gi;

// A text without requirement references: "(REQ-081, REQ-090)" disappears, "per REQ-070," loses only the reference.
export function stripRefs(text) {
  return String(text ?? '')
    .replace(/\s*\(\s*(?:REQ[- ]?\d+[\s,;/&-]*(?:and|to)?[\s,;/&-]*)+\)/gi, '')
    .replace(REFERENCE, '')
    .replace(/\(\s*[,;/ ]*\)/g, '')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/([,;])\s*([,;.])/g, '$2')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

// The same value with every text cleaned and every `ref` field dropped (objects and lists, any depth).
export function plain(value) {
  if (typeof value === 'string') return stripRefs(value);
  if (Array.isArray(value)) return value.map(plain);
  if (value && typeof value === 'object' && !(value instanceof Date)) {
    const out = {};
    for (const [key, item] of Object.entries(value)) {
      if (key !== 'ref') out[key] = plain(item);
    }
    return out;
  }
  return value;
}

// The agent's tools as the advisor should hear about them: [what to ask for, what it is]. The advisor never sees a
// tool name ("use propose_changes"); a model answer that still names one is reworded here.
const TOOL_WORDS = {
  explain_course: ['check why the course is in or out', 'the course check'],
  check_course: ['check the course', 'the course check'],
  check_swap: ['check the swap', 'the swap check'],
  get_course_details: ['look up the course details', 'the course details'],
  list_eligible_courses: ['list the eligible courses', 'the list of eligible courses'],
  explain_credit_hours: ['check the credit hours', 'the credit-hour check'],
  check_preferences: ['check the preferences', 'the preference check'],
  build_proposal: ['build a new draft', 'a new automatic draft'],
  propose_changes: ['prepare the change', 'a proposed change'],
};
const QUOTE = '[`\'"]?';

// The replacement, with a capital letter when the words it replaces started with one (the start of a sentence).
const sameCase = (words) => (match) =>
  /^[A-Z]/.test(match) ? `${words.charAt(0).toUpperCase()}${words.slice(1)}` : words;

// The text with every tool name (and any other snake_case name) replaced by plain words.
export function hideToolNames(text) {
  let out = String(text ?? '');
  for (const [name, [ask, noun]] of Object.entries(TOOL_WORDS)) {
    const tool = `${QUOTE}\\b${name}\\b${QUOTE}(?:\\s+(?:tool|function))?`;
    out = out
      .replace(
        new RegExp(`\\b(?:use|call|run|try|invoke)\\s+(?:the\\s+)?${tool}`, 'gi'),
        sameCase(`ask me to ${ask}`),
      )
      .replace(new RegExp(`(?:\\bthe\\s+)?${tool}`, 'gi'), sameCase(noun));
  }
  // any other internal name left (a status such as needs_action, a field name): plain words
  return out.replace(/`?\b([a-z]+(?:_[a-z]+)+)\b`?/g, (_, word) => word.replace(/_/g, ' '));
}

// JSON text of a value, cleaned (what the tools give back to the model).
export const plainJson = (value) => JSON.stringify(plain(value));
