// REQ-054/055/056/061: links existing academic records to their catalogue course by id.
import Course from '../src/models/Course.js';
import AcademicRecord from '../src/models/AcademicRecord.js';
import { CODE_COLLATION } from '../src/utils/courseCode.js';

export default async function seed() {
  let linked = 0;
  for (const course of await Course.find().select('code').lean()) {
    const result = await AcademicRecord.updateMany(
      { courseCode: course.code, course: { $exists: false } },
      { $set: { course: course._id } },
      { collation: CODE_COLLATION },
    );
    linked += result.modifiedCount;
  }
  console.log(`  academic records: ${linked} linked to their catalogue course`);
}
