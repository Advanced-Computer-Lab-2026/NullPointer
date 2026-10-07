// Sample advising reasons so the advising-student filter (REQ-052) can be tested.
// Safe to run twice: it sets the same values every time.
import { ADVISING_REASONS } from '../src/config/constants.js';
import Student from '../src/models/Student.js';

const [PROBATION, FAILED, UNATTENDED, UNDECLARED, TRANSFER] = ADVISING_REASONS;

const sample = [
  ['64-10001', [FAILED]],
  ['64-10002', [PROBATION]],
  ['64-10003', [UNATTENDED, FAILED]],
  ['64-10004', [UNDECLARED]],
  ['64-10005', [PROBATION]],
  ['64-10006', [TRANSFER]],
  ['64-10007', [FAILED]],
  ['64-10008', [UNATTENDED]],
  ['64-10009', [PROBATION]],
  ['64-10010', [TRANSFER, UNDECLARED]],
];

export default async function seed() {
  for (const [studentId, advisingReasons] of sample) {
    await Student.updateOne({ studentId }, { $set: { advisingReasons } });
  }
  console.log(`  advising reasons set for ${sample.length} advising students`);
}