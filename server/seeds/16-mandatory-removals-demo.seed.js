// Mandatory-course removal requests (REQ-064 to 069) in every state the evaluator must see: pending, approved and rejected,
// sent by different advisors on different days, so the Coordinator's list, search and filters (REQ-065 to 067) have data.
// Owner: Abdelrahman Ossama (seed number 16). Safe to run twice: a request for the same student, term and course is skipped.
// The courses are the mandatory candidates of 05-academic-records and 06-unattended-records (a failed course and an
// unattended one for Mariam Khaled, an unattended one for Tarek Wael), so each request is one the app could have taken.
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import { MANDATORY_REMOVAL_REASONS, MANDATORY_REMOVAL_STATUS } from '../src/config/constants.js';
import { mandatoryCandidatesFor } from '../src/services/advisingCourses.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { codeKey } from '../src/utils/courseCode.js';

const { PENDING, APPROVED, REJECTED } = MANDATORY_REMOVAL_STATUS;
const TERM = { academicYear: '2026/2027', season: 'Winter' }; // 04-terms.seed.js
const at = (day, hour) => new Date(Date.UTC(2026, 9, day, hour, 0, 0)); // October 2026

// `course`: a course code, or 'failed' for the student's failed course that is not repeated.
const demos = [
  {
    email: 'mariam.khaled@student.guc.edu.eg',
    course: 'failed',
    reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
    note: 'The student can still sit the first makeup, so the course should not be mandatory yet.',
    day: 5,
    decision: null,
  },
  {
    email: 'mariam.khaled@student.guc.edu.eg',
    course: 'CSEN 802',
    reason: MANDATORY_REMOVAL_REASONS.RESTRICTED_COURSE_PAIR,
    note: 'Taking it together with another restricted CS course in the same term.',
    day: 12,
    decision: { status: REJECTED, note: 'Not a restricted pair: the course stays mandatory.' },
  },
  {
    email: 'tarek.wael@student.guc.edu.eg',
    course: 'CSEN 801',
    reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
    note: 'First makeup is still open for this student.',
    day: 19,
    decision: { status: APPROVED, note: 'Approved: the first makeup applies, remove it from the mandatory courses.' },
  },
];

export default async function seed() {
  const term = await Term.findOne(TERM);
  const coordinator = await User.findOne({ email: 'coordinator@guc.edu.eg' });
  if (!term || !coordinator) {
    console.log('  skipped: the Winter 2026/2027 term and the coordinator are needed first');
    return;
  }

  let created = 0;
  const touched = new Set();
  for (const demo of demos) {
    const user = await User.findOne({ email: demo.email });
    const student = user && (await Student.findOne({ user: user._id }).lean());
    if (!student?.advisor) {
      console.log(`  skipped ${demo.email}: needs an advising student with an advisor`);
      continue;
    }
    // only a course that really is mandatory for the student (still a candidate, or already removed)
    const { candidates, removed } = await mandatoryCandidatesFor(student, term);
    const all = [...candidates, ...removed];
    const record =
      demo.course === 'failed'
        ? all.find((c) => c.reason === 'failed')
        : all.find((c) => codeKey(c.courseCode) === codeKey(demo.course));
    if (!record) {
      console.log(`  skipped ${demo.email}: ${demo.course} is not a mandatory course (run the academic record seeds first)`);
      continue;
    }
    if (await MandatoryRemovalRequest.exists({ student: student._id, term: term._id, courseCode: record.courseCode })) {
      continue;
    }

    const requested = at(demo.day, 9);
    const doc = {
      student: student._id,
      term: term._id,
      courseCode: record.courseCode,
      reason: demo.reason,
      note: demo.note,
      requestedBy: student.advisor,
      status: PENDING,
      history: [{ action: 'requested', by: student.advisor, at: requested, note: demo.note }],
      createdAt: requested,
    };
    if (demo.decision) {
      const decided = at(demo.day + 1, 11);
      Object.assign(doc, {
        status: demo.decision.status,
        decidedBy: coordinator._id,
        decidedAt: decided,
        decisionNote: demo.decision.note,
      });
      doc.history.push({ action: demo.decision.status, by: coordinator._id, at: decided, note: demo.decision.note });
    }
    await MandatoryRemovalRequest.create(doc);
    touched.add(String(student._id));
    created += 1;
  }

  // a student with a pending request is "Pending Approval" (workflow rule mandatoryRemoval)
  for (const id of touched) {
    try {
      await recomputeWorkflowState(id);
    } catch (err) {
      console.log(`  could not update the workflow status of ${id} (${err.message})`);
    }
  }
  console.log(`  ${created} mandatory removal requests created`);
}
