import { Stack } from '@mui/material';
import { TwoLines } from '../../components/StudentCells';

// One course in a table cell: the code, with the catalogue name in smaller text under it (UI_GUIDE 2.1, TwoLines).
// Without a name (a course no longer in the catalogue) only the code shows.
export function CourseCell({ course }) {
  return <TwoLines main={course.courseCode} sub={course.courseName} wrapSub />;
}

// The courses of a request in one list cell, one under another.
export function CoursesCell({ courses }) {
  if (!courses?.length) return '-';
  return (
    <Stack spacing={0.75}>
      {courses.map((course) => (
        <CourseCell key={course.courseCode} course={course} />
      ))}
    </Stack>
  );
}
