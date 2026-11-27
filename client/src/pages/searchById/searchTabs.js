import { ROLES } from '../../utils/constants';
import { findAdvisingStudent } from '../../api/advisingStudents';
import { getStudents } from '../../api/students';

// The tabs of Search by ID (UI revamp): who sees each one and where it leads. resolve(code, role) returns the path to
// open, or throws an Error whose message is shown under the form.
export const PATH = '/search-by-id';
export const STUDENT_ID_PATTERN = /^\d{2}-\d{4,5}$/; // same rule as the server, for example 64-10001

const STAFF = [ROLES.ADVISOR, ROLES.COORDINATOR, ROLES.ADMINISTRATOR];
const ADVISOR_AND_COORDINATOR = [ROLES.ADVISOR, ROLES.COORDINATOR];

// An advising student found by code, or null when the code belongs to no advising student (404).
async function advisingStudentOrNull(code) {
  try {
    return await findAdvisingStudent(code);
  } catch (err) {
    if (err?.response?.status === 404) return null;
    throw err;
  }
}

// Coordinators and administrators can list every student: find the exact match for the code.
async function anyStudent(code) {
  const { items } = await getStudents({ q: code, limit: 10 });
  return items.find((s) => s.studentId === code) ?? null;
}

export const SEARCH_TABS = [
  {
    key: 'schedules',
    label: 'Schedules',
    roles: STAFF,
    button: 'Open schedule',
    help: {
      [ROLES.ADVISOR]:
        'Advising students open in the advising schedule (their draft, or a new one). Other students open in Student schedules.',
      [ROLES.COORDINATOR]:
        'Advising students open in the advising schedule (their draft, or a new one). Other students open in Student schedules.',
      [ROLES.ADMINISTRATOR]: "Opens the student's weekly schedule.",
    },
    async resolve(code, role) {
      if (role === ROLES.ADMINISTRATOR) return `/student-schedules?studentId=${code}`;
      const advising = await advisingStudentOrNull(code);
      return advising
        ? `/advising-schedules?studentId=${code}`
        : `/student-schedules?studentId=${code}`;
    },
  },
  {
    key: 'student',
    label: 'Student details',
    roles: STAFF,
    button: 'Open student',
    help: {
      [ROLES.ADVISOR]: 'Opens the details of one of your advising students.',
      [ROLES.COORDINATOR]: "Opens the student's page: details, schedule and history in one place.",
      [ROLES.ADMINISTRATOR]:
        "Opens the student's page: details, schedule and history in one place.",
    },
    async resolve(code, role) {
      if (role === ROLES.ADVISOR) {
        const advising = await advisingStudentOrNull(code);
        if (!advising) throw new Error('No advising student has this student ID');
        return `/advising-students/${advising.id}`;
      }
      const student = await anyStudent(code);
      if (!student) throw new Error('No student has this student ID');
      return `/students/${student._id}`;
    },
  },
  {
    key: 'advising-summary',
    label: 'Advising summary',
    roles: STAFF,
    button: 'Open summary',
    help: "Opens the advising student's summary: reasons, workflow status and the next step.",
    async resolve(code) {
      const advising = await advisingStudentOrNull(code);
      if (!advising) throw new Error('No advising student has this student ID');
      return `/advising-summary/${advising.id}`;
    },
  },
  {
    key: 'academic-history',
    label: 'Academic history',
    roles: ADVISOR_AND_COORDINATOR,
    button: 'Open history',
    help: "Opens the student's record, courses and transcript.",
    resolve: async (code) => `/academic-history/${code}`,
  },
  {
    key: 'bachelor-project',
    label: 'Bachelor project',
    roles: ADVISOR_AND_COORDINATOR,
    button: 'Open bachelor project',
    help: "Opens the student's bachelor project eligibility, where you can add the project.",
    resolve: async (code) => `/bachelor-projects?studentId=${code}`,
  },
];

export const tabsForRole = (role) => SEARCH_TABS.filter((tab) => tab.roles.includes(role));
