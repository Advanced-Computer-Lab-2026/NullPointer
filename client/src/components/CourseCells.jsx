import { TwoLines } from './StudentCells';

// One course in a details table: the code, with its catalogue name in smaller text under it (UI_GUIDE 2.1, TwoLines),
// so it is clear which course a row is about. Lists show the codes only, to keep their rows short.
// Without a name (a course no longer in the catalogue) only the code shows.
export function CourseCell({ course }) {
  return <TwoLines main={course.courseCode} sub={course.courseName} wrapSub />;
}
