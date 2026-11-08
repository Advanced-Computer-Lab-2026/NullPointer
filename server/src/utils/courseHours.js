export const COURSE_HOUR_FIELDS = ['lectureHours', 'tutorialHours', 'labHours'];

export const courseHoursEqualCredits = (course) =>
  Math.abs(
    COURSE_HOUR_FIELDS.reduce((total, field) => total + Number(course[field]), 0) -
      Number(course.creditHours),
  ) < 1e-9;
