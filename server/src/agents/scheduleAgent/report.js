import { HumanMessage, SystemMessage } from '@langchain/core/messages';
import { getChatModel, textOf, timeoutSignal, wasCutOff } from '../../services/ai/llm.js';
import { stripRefs } from './plain.js';
import { keyOf } from './schedule.js';

// The short paragraph that opens a proposal: what was included and why, which preferences were not followed, and what
// blocks the schedule. A small "report writer" sub-agent (the fast model) words it from the proposal's facts; if the
// model is slow, unavailable or names something that is not in the proposal, the plain template below is used, so a
// proposal always has a correct summary.

const list = (codes) => (codes.length ? codes.join(', ') : '');

// The template summary (no AI): always correct, built only from the proposal.
export function templateSummary(proposal) {
  const by = (kind) => proposal.courses.filter((c) => c.kind === kind).map((c) => c.code);
  const plural = (codes, one, many) => `${codes.length === 1 ? one : many} ${list(codes)}`;
  const parts = [];
  const kept = by('kept');
  const mandatory = by('mandatory');
  const extra = by('extra_hours');
  const requested = by('requested');
  const eligible = by('eligible');
  if (kept.length) parts.push(`kept ${list(kept)} (already in the draft)`);
  if (mandatory.length)
    parts.push(
      `included ${plural(mandatory, 'the mandatory course', 'the mandatory courses')} first`,
    );
  if (extra.length) parts.push(`added ${list(extra)} from the approved extra-hours request`);
  if (requested.length) parts.push(`added ${list(requested)} as you asked`);
  if (eligible.length)
    parts.push(`added ${plural(eligible, 'the eligible course', 'the eligible courses')}`);
  const takenOut = proposal.removedCodes ?? [];
  if (takenOut.length) parts.push(`took ${list(takenOut)} out of the draft (see why below)`);
  let text = parts.length
    ? `I ${parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts.at(-1)}` : parts[0]}.`
    : 'I could not add any course.';
  text += ` The schedule uses ${proposal.hours.used} of ${proposal.hours.cap} allowed hours.`;
  // preferences are mentioned only when the student submitted some
  const missed = proposal.preferences.filter((p) => p.status !== 'met');
  if (proposal.preferences.length) {
    text += missed.length
      ? ` I followed the student's preferences except ${missed.map((p) => `"${p.text}"`).join(', ')} (see why below).`
      : " Every one of the student's preferences is met.";
  }
  if (proposal.blockers.length) text += ` Action needed: ${proposal.blockers[0].message}.`;
  return text.replace(/\.\.$/, '.');
}

// Wording a summary must never have: an empty value ("the student note is null"), a double negative ("No student
// preferences were not met"), a sentence about something that is not there ("No action is stated"), or a tool name.
const BAD_WORDING = [
  /\b(?:null|undefined|N\/A|NaN)\b/i,
  /\bno\b[^.!?]{0,60}?\b(?:is|are|was|were|do|does|did|can|could|has|have|had)\s*(?:not|n't)\b/i,
  /\b(?:is|are|was|were)\s+(?:not\s+)?(?:stated|specified|provided|given|mentioned|listed)\b/i,
  /\b[a-z]+_[a-z_]+\b/,
];
export const hasBadWording = (text) => BAD_WORDING.some((re) => re.test(text));

// The facts the report writer words, with only what is really there: no empty fields, preferences already split into
// met and not met, and the action needed only when there is one.
export function summaryFacts(proposal) {
  const facts = {
    status: proposal.status,
    hours: { used: proposal.hours.used, allowed: proposal.hours.cap },
    courses: proposal.courses.map((c) => ({
      code: c.code,
      hours: c.creditHours,
      kind: c.kindLabel,
      reason: c.reason,
    })),
  };
  if (proposal.skipped.length) facts.couldNotAdd = proposal.skipped;
  if (proposal.removedCodes?.length) facts.takenOutOfTheDraft = proposal.removedCodes;
  if (proposal.alternatives.length) facts.alternatives = proposal.alternatives;
  if (proposal.preferences.length) {
    const missed = proposal.preferences.filter((p) => p.status !== 'met');
    if (missed.length)
      facts.preferencesNotFollowed = missed.map((p) => ({ preference: p.text, why: p.why }));
    else facts.everyPreferenceMet = true;
  }
  // no preferences submitted: nothing about preferences at all, so the summary does not mention them
  if (proposal.studentNote) facts.studentNote = proposal.studentNote;
  if (proposal.warnings.length) facts.warnings = proposal.warnings.map((w) => w.message);
  if (proposal.blockers.length) facts.actionNeeded = proposal.blockers.map((b) => b.message);
  return facts;
}

// Every course code in a text, as comparison keys.
// Course codes are two to five capitals, maybe one small letter, a space, then digits ("CSEN 301", "CHEMt 102");
// ordinary words such as "used 18" do not match.
export const codesIn = (text) =>
  new Set((text.match(/\b[A-Z]{2,5}[a-z]?\s\d{2,4}\b/g) ?? []).map(keyOf));

/**
 * The summary of a proposal, from the report-writer sub-agent, or the template when the model cannot be used.
 * Returns { text, source: 'ai' | 'template' }.
 */
export async function writeSummary(proposal) {
  const fallback = { text: templateSummary(proposal), source: 'template' };
  const facts = summaryFacts(proposal);
  try {
    const model = getChatModel('fast');
    const reply = await model.invoke(
      [
        new SystemMessage(
          'You write the opening paragraph of a proposed university schedule for an Advisor. Use ONLY the facts given. ' +
            'In at most 5 short sentences, first person ("I included ..."): the mandatory courses and why, the courses of ' +
            'approved extra hours, the eligible courses chosen, the hours used, which student preferences were not followed ' +
            'and why (if everyPreferenceMet is true, say every preference is met), and the action needed (only if actionNeeded is given). ' +
            'If the facts have neither preferencesNotFollowed nor everyPreferenceMet, the student submitted no preferences: do not mention preferences at all. ' +
            'Never refer to the project requirements: no requirement numbers such as REQ-xxx, no "as mentioned in the project requirements", ' +
            'no requirements sheet, Excel, workbook or spec. State the rule itself in plain words (for example "Students on probation cannot receive extra hours"). ' +
            'If a studentNote is given, say whether the schedule respects it. ' +
            'A topic with no field in the facts is left out entirely: never say it is missing, empty, null or not stated. ' +
            'Write plain, positive English: never the words null, undefined or N/A, no double negatives, no field names. ' +
            'Write every course code exactly as given (never group them, like "900-series"). Never invent a course, number or rule. Plain text, no lists, no markdown.',
        ),
        new HumanMessage(JSON.stringify(facts)),
      ],
      { signal: timeoutSignal(8000) },
    );
    // last guard: no requirement numbers and no pointer to the project requirements, whatever the model wrote
    const text = stripRefs(textOf(reply.content).trim());
    // a cut-off or unfinished paragraph is never shown: the template is used instead
    if (!text || wasCutOff(reply) || !/[.!?]$/.test(text)) return fallback;
    // "the student note is null", "No preferences were not met", "No action is stated": the template is used instead
    if (hasBadWording(text)) return fallback;
    // preferences are only mentioned when the student submitted some
    if (!proposal.preferences.length && /\bpreferen/i.test(text)) return fallback;
    const known = new Set([
      ...proposal.courses.map((c) => keyOf(c.code)),
      ...proposal.skipped.map((s) => keyOf(s.code)),
      ...proposal.alternatives.flatMap((a) => [keyOf(a.use), keyOf(a.insteadOf)]),
      ...(proposal.removedCodes ?? []).map(keyOf),
    ]);
    const invented = [...codesIn(text)].some(
      (code) => !known.has(code) && !keyOf(JSON.stringify(facts)).includes(code),
    );
    return invented ? fallback : { text, source: 'ai' };
  } catch {
    return fallback;
  }
}
