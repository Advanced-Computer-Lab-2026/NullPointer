import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import { ROLES } from '../utils/constants';
import ExamSchedulePage from '../pages/examSchedule/ExamSchedulePage';
import MyExamsPage from '../pages/examSchedule/MyExamsPage';

// Final exam timetable (Sprint 3). The Administrator and the Coordinator set the exam period and rooms and generate;
// the Coordinator adjusts and publishes it; students see their own exams.
const STAFF = [ROLES.COORDINATOR, ROLES.ADMINISTRATOR];
const STUDENTS = [ROLES.NORMAL_STUDENT, ROLES.ADVISING_STUDENT];

export const routes = [
  { path: '/exam-schedule', element: <ExamSchedulePage />, roles: STAFF },
  { path: '/my-exams', element: <MyExamsPage />, roles: STUDENTS },
];

export const navItems = [
  { label: 'Exam schedule', path: '/exam-schedule', roles: STAFF, group: 'Scheduling', icon: EventNoteOutlinedIcon },
  { label: 'My exams', path: '/my-exams', roles: STUDENTS, group: 'Scheduling', icon: EventAvailableOutlinedIcon },
];
