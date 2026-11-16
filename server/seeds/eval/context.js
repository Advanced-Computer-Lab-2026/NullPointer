// What the evaluation seed steps share: the documents created by earlier steps, and small helpers to find them.
import { advisors, coordinator, studentByKey } from './data.js';

export const ctx = {
  users: new Map(), // email -> User
  students: new Map(), // email -> Student
  courses: new Map(), // code -> Course
  offerings: new Map(), // code -> Offering of the evaluation term
  term: null, // the evaluation term
  pastTerm: null, // last Winter
  timetable: null, // buildTimetable() of the evaluation term
  schedules: new Map(), // student key -> the sessions of the saved draft (plan.js shape)
  requests: {}, // ids of requests later steps need
};

export const HOUR = 60 * 60 * 1000;
export const DAY = 24 * HOUR;

export const userOf = (email) => {
  const user = ctx.users.get(email);
  if (!user) throw new Error(`No seeded user ${email}`);
  return user;
};
export const studentOf = (email) => {
  const student = ctx.students.get(email);
  if (!student) throw new Error(`No seeded student ${email}`);
  return student;
};
export const termId = () => String(ctx.term._id);
export const offeringIdOf = (code) => {
  const offering = ctx.offerings.get(code);
  if (!offering) throw new Error(`${code} has no offering in the evaluation term`);
  return offering._id;
};
export const courseIdOf = (code) => {
  const course = ctx.courses.get(code);
  if (!course) throw new Error(`${code} is not in the catalogue`);
  return course._id;
};

// The `viewer` the services take: the logged-in user (id, role, name and email).
export const viewerOf = (email) => {
  const user = userOf(email);
  return { _id: user._id, role: user.role, fullName: user.fullName, email: user.email };
};
export const coordinatorViewer = () => viewerOf(coordinator.email);
export const advisorViewer = (index) => viewerOf(advisors[index].email);
// The advisor assigned to a student (by key), and the student as a logged-in user.
export const advisorOf = (key) => advisorViewer(studentByKey(key).advisor);
export const studentViewer = (key) => viewerOf(studentByKey(key).email);
export const studentDocOf = (key) => studentOf(studentByKey(key).email);
