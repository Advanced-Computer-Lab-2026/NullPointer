// Sample in-app notifications (REQ-005) so every seeded account has something to read.
// Safe to run twice: a user who already has notifications is skipped.
import { ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import Notification from '../src/models/Notification.js';
import { staffAccounts, studentAccounts } from './01-users.seed.js';

const HOUR = 60 * 60 * 1000;

// [type, title, message, hoursAgo, isRead]
const forEveryone = [
  [
    'general',
    'Welcome to the University Scheduling System',
    'Your account is ready. You can review your details on the My Profile page.',
    72,
    true,
  ],
  [
    'account',
    'Password reminder',
    'Use the Forgot Password link on the login page if you ever need to reset your password.',
    48,
    true,
  ],
];

const byRole = {
  [ROLES.NORMAL_STUDENT]: [
    [
      'schedule',
      'Standard schedule',
      'Your standard schedule for the term will appear here once it is published.',
      20,
      false,
    ],
    [
      'general',
      'Group number',
      'Check that your group number is correct before the term starts.',
      5,
      false,
    ],
  ],
  [ROLES.ADVISING_STUDENT]: [
    [
      'advising',
      'Advisor assigned',
      'An advisor has been assigned to you. Their name is on your My Profile page.',
      24,
      false,
    ],
    [
      'schedule',
      'Advising period',
      'Start preparing your schedule preferences for the advising period.',
      6,
      false,
    ],
  ],
  [ROLES.ADVISOR]: [
    [
      'advising',
      'Advising students',
      'You can see every advising student on the Advising Students page.',
      24,
      false,
    ],
    [
      'general',
      'Advising period',
      'The advising period is approaching. Review your assigned students.',
      6,
      false,
    ],
  ],
  [ROLES.COORDINATOR]: [
    [
      'general',
      'Term setup',
      'Remember to set up the term, courses and offerings before advising starts.',
      24,
      false,
    ],
    ['general', 'Advisors', 'Review the advisors list before students are assigned.', 6, false],
  ],
  [ROLES.ADMINISTRATOR]: [
    [
      'account',
      'User accounts',
      'Activate or deactivate accounts from the user management page.',
      24,
      false,
    ],
    ['general', 'System check', 'Seed data was loaded for this environment.', 6, false],
  ],
};

// Pure function (used by the seed and by tests): the notifications a user with this role gets.
export function notificationsForRole(role, now = new Date()) {
  return [...forEveryone, ...(byRole[role] ?? [])].map(
    ([type, title, message, hoursAgo, isRead]) => {
      const createdAt = new Date(now.getTime() - hoursAgo * HOUR);
      return { type, title, message, isRead, readAt: isRead ? createdAt : undefined, createdAt };
    },
  );
}

export default async function seed() {
  let created = 0;
  for (const account of [...staffAccounts, ...studentAccounts]) {
    const user = await User.findOne({ email: account.email });
    if (!user || (await Notification.exists({ user: user._id }))) continue;
    const docs = notificationsForRole(user.role).map((n) => ({ ...n, user: user._id }));
    await Notification.insertMany(docs);
    created += docs.length;
  }
  console.log(`  ${created} notifications created`);
}
