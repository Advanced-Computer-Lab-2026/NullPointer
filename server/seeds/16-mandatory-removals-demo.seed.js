// REQ-064 to 069 demo data: mandatory-course removal requests in every state, so the draft editor shows
// "Removal pending", "Removal rejected" (with "Request again") and "Removed from the mandatory courses".
// Owner: Abdelrahman Ossama (seed number 16). Approved and rejected are normally written by the Coordinator's
// decision (REQ-069); they are seeded so these states can be shown before that flow exists.
// The mandatory courses come from 05-academic-records (Mariam Khaled's failed course) and 06-unattended-records
// (Mariam's CSEN 802 and Tarek Wael's CSEN 801). Safe to run twice: a course that already has a request is skipped.
import User from '../src/models/User.js';
import Student from '../src/models/Student.js';
import Term from '../src/models/Term.js';
import MandatoryRemovalRequest from '../src/models/MandatoryRemovalRequest.js';
import {
  MANDATORY_REMOVAL_DEFERRAL_HOURS,
  MANDATORY_REMOVAL_REASONS,
  MANDATORY_REMOVAL_STATUS,
  ROLES,
} from '../src/config/constants.js';
import { mandatoryCandidatesFor } from '../src/services/advisingCourses.service.js';
import { recomputeWorkflowState } from '../src/services/workflowState.service.js';
import { codeKey } from '../src/utils/courseCode.js';

const { PENDING, APPROVED, REJECTED } = MANDATORY_REMOVAL_STATUS;
const TERM = { academicYear: '2026/2027', season: 'Winter' }; // 04-terms.seed.js

// `course`: a course code, or 'failed' for the student's first failed mandatory course
const demos = [
  {
    email: 'mariam.khaled@student.guc.edu.eg',
    course: 'failed',
    reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
    note: 'Mariam has only one failed course, so she can still sit the first makeup this term.',
    status: PENDING,
  },
  {
    email: 'mariam.khaled@student.guc.edu.eg',
    course: 'CSEN 802',
    reason: MANDATORY_REMOVAL_REASONS.RESTRICTED_COURSE_PAIR,
    note: 'Taking CSEN 802 with her other CS courses this term would be a restricted pair.',
    status: REJECTED,
    decisionNote: 'Rejected: CSEN 802 is not part of a restricted pair with her courses this term.',
  },
  {
    email: 'tarek.wael@student.guc.edu.eg',
    course: 'CSEN 801',
    reason: MANDATORY_REMOVAL_REASONS.MAKEUP_ELIGIBILITY,
    note: 'Tarek missed CSEN 801 for a medical reason and is eligible for its first makeup.',
    status: APPROVED,
    decisionNote: 'Approved: the first makeup applies, so CSEN 801 is not mandatory this term.',
  },
];

export default async function seed() {
  const [term, coordinator] = await Promise.all([
    Term.findOne(TERM).lean(),
    User.findOne({ role: ROLES.COORDINATOR }).lean(),
  ]);
  if (!term || !coordinator) {
    console.log('  mandatory removal demo: term or coordinator missing (run 01 and 04 first)');
    return;
  }

  let created = 0;
  const pendingFor = new Set();
  for (const demo of demos) {
    const user = await User.findOne({ email: demo.email }).lean();
    const student = user && (await Student.findOne({ user: user._id }).lean());
    if (!student?.advisor) continue;

    const { candidates, removed } = await mandatoryCandidatesFor(student, term);
    const all = [...candidates, ...removed];
    const course =
      demo.course === 'failed'
        ? all.find((c) => c.reason === 'failed')
        : all.find((c) => codeKey(c.courseCode) === codeKey(demo.course));
    if (!course) continue;
    if (await MandatoryRemovalRequest.exists({ student: student._id, term: term._id, courseCode: course.courseCode })) {
      continue;
    }

    const requestedAt = new Date(Date.now() - (demos.indexOf(demo) + 2) * 24 * 3600 * 1000);
    const decided = demo.status !== PENDING;
    const decidedAt = decided ? new Date(requestedAt.getTime() + 24 * 3600 * 1000) : undefined;
    await MandatoryRemovalRequest.create({
      student: student._id,
      term: term._id,
      courseCode: course.courseCode,
      reason: demo.reason,
      note: demo.note,
      requestedBy: student.advisor,
      status: demo.status,
      ...(decided && { decidedBy: coordinator._id, decidedAt, decisionNote: demo.decisionNote }),
      history: [
        { action: 'requested', by: student.advisor, at: requestedAt, note: demo.note },
        ...(decided ? [{ action: demo.status, by: coordinator._id, at: decidedAt, note: demo.decisionNote }] : []),
      ],
      createdAt: requestedAt,
    });
    created += 1;
    if (demo.status === PENDING) pendingFor.add(String(student._id));
  }

  // A waiting request makes the student Pending Approval (mandatoryRemoval.rule.js)
  for (const studentId of pendingFor) {
    try {
      await recomputeWorkflowState(studentId);
    } catch (err) {
      console.log(`  mandatory removal demo: could not update the workflow status (${err.message})`);
    }
  }

  // The deferral reason needs more than 157 completed hours: say which seeded students can show it
  const seniors = await Student.find({ completedHours: { $gt: MANDATORY_REMOVAL_DEFERRAL_HOURS } }, 'studentId').lean();
  console.log(
    `  mandatory removal demo: ${created} requests created; more than ${MANDATORY_REMOVAL_DEFERRAL_HOURS} completed hours: ${
      seniors.map((s) => s.studentId).join(', ') || 'none'
    }`,
  );
}
