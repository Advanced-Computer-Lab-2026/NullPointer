import { keyOf } from './schedule.js';

// The order the schedule agent suggests eligible courses in, once mandatory and extra-hours courses are placed.
// The workbook sets no order among eligible courses (REQ-070, REQ-071); this is the team's choice:
//   1. behind schedule (a lower recommended semester than the student's), 2. unlocks later courses (a prerequisite of
//   others), 3. offered only in this season, 4. core, then elective, then humanities, 5. lower semester first.
// Pure: no database, no AI.

const TYPE_ORDER = { core: 0, elective: 1, huma: 2 };
const TYPE_NAME = { core: 'core', elective: 'elective', huma: 'humanities' };

// Eligible courses (from facts.eligible) not in `excludeKeys`, best first, each with its reasons in plain words.
export function rankEligible(facts, excludeKeys = new Set()) {
  const semester = facts.student.currentSemester;
  return facts.eligible
    .filter((c) => !excludeKeys.has(keyOf(c.code)))
    .map((c) => {
      const behind = c.recommendedSemester !== null && c.recommendedSemester < semester;
      const unlocks = facts.unlocks.get(keyOf(c.code)) ?? 0;
      const scarce = (c.offeringSeasons ?? []).length === 1;
      const reasons = [];
      if (behind)
        reasons.push(
          `semester ${c.recommendedSemester} course (the student is in semester ${semester})`,
        );
      if (unlocks)
        reasons.push(`prerequisite of ${unlocks} later course${unlocks === 1 ? '' : 's'}`);
      if (scarce) reasons.push(`only offered in ${c.offeringSeasons[0]}`);
      reasons.push(
        `${TYPE_NAME[c.type] ?? c.type} course${c.recommendedSemester ? `, semester ${c.recommendedSemester}` : ''}`,
      );
      return {
        code: c.code,
        name: c.name,
        creditHours: c.creditHours ?? 0,
        type: c.type,
        recommendedSemester: c.recommendedSemester,
        prerequisites: c.prerequisites ?? [],
        behind,
        unlocks,
        scarce,
        reasons,
      };
    })
    .sort(
      (a, b) =>
        Number(b.behind) - Number(a.behind) ||
        b.unlocks - a.unlocks ||
        Number(b.scarce) - Number(a.scarce) ||
        (TYPE_ORDER[a.type] ?? 9) - (TYPE_ORDER[b.type] ?? 9) ||
        (a.recommendedSemester ?? 99) - (b.recommendedSemester ?? 99) ||
        a.code.localeCompare(b.code),
    );
}
