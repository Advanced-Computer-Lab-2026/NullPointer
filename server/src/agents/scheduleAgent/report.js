// The short paragraph that opens a proposal: what was included and why, which preferences were not followed, and what
// blocks the schedule. It is always the template below, built only from the proposal's data, so it is always correct.
// (An AI-written version was removed: it could state wrong facts, such as a broken course code or "extra hours" for a
// course that was only kept.)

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

// The facts of a proposal, with only what is really there: no empty fields, preferences already split into met and
// not met, and the action needed only when there is one.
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

/**
 * The summary of a proposal: always the template, so it never states a wrong fact.
 * Returns { text, source: 'template' }. It stays async so the callers' `await` keeps working.
 */
export async function writeSummary(proposal) {
  return { text: templateSummary(proposal), source: 'template' };
}
