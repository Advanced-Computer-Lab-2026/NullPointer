import User from '../models/User.js';
import { APP_NAME, SWAP_MATCH_TYPES } from '../config/constants.js';
import { sendEmail } from '../utils/sendEmail.js';

// Sprint 3, Smart Swap Marketplace: the emails that go with the in-app notifications (rule 11: "match found and
// completed also send an email"). The matching engine and the match lifecycle call emailMatchFound and
// emailSwapCompleted after the change is saved. They never throw: a failed email is logged and changes nothing.

const DEFAULT_CLIENT_URL = 'http://localhost:5173';

// The match page of the student app, linked from the emails (SM-04).
export function matchPageLink(matchId) {
  const base = (process.env.CLIENT_URL || DEFAULT_CLIENT_URL).replace(/\/+$/, '');
  return `${base}/swap-market/matches/${matchId}`;
}

const typeText = (type) =>
  type === SWAP_MATCH_TYPES.CYCLE3
    ? 'a double switch (three students move at once)'
    : 'a direct swap with another student';

const greeting = (fullName) => (fullName ? `Hello ${fullName},` : 'Hello,');

// SM-04: "A spot in Group 7 (your #1 choice) is available. Confirm by <time>."
export function matchFoundEmail({ fullName, toGroup, rank, type, deadline, autoAccepted, link }) {
  if (autoAccepted) {
    return {
      subject: `${APP_NAME}: you are matched with group ${toGroup}`,
      text: [
        greeting(fullName),
        '',
        `A place in group ${toGroup} (your #${rank} choice) came up through ${typeText(type)}.`,
        'You chose to switch without being asked for this group, so you are already confirmed.',
        `You move as soon as the other students confirm, by ${deadline}.`,
        '',
        `See the match: ${link}`,
        '',
        `${APP_NAME}`,
      ].join('\n'),
    };
  }
  return {
    subject: `${APP_NAME}: a spot in group ${toGroup} is available`,
    text: [
      greeting(fullName),
      '',
      `A spot in group ${toGroup} (your #${rank} choice) is available through ${typeText(type)}.`,
      `Confirm by ${deadline}, or the match is cancelled and everyone goes back to searching.`,
      '',
      `Open the match to compare your current and new timetables, then confirm or decline: ${link}`,
      '',
      `${APP_NAME}`,
    ].join('\n'),
  };
}

// SM-05: everyone moved.
export function swapCompletedEmail({ fullName, fromGroup, toGroup, rank, link }) {
  return {
    subject: `${APP_NAME}: you are now in group ${toGroup}`,
    text: [
      greeting(fullName),
      '',
      `Your marketplace swap is complete. You moved from group ${fromGroup} to group ${toGroup} (your #${rank} choice).`,
      'Your whole schedule (every lecture, tutorial and lab) now follows your new group.',
      '',
      `See the details: ${link}`,
      '',
      `${APP_NAME}`,
    ].join('\n'),
  };
}

// Sends one email per member; `build(member, user)` returns { subject, text } or null to skip that member.
async function sendToMembers(members, build) {
  if (!process.env.EMAIL_USER) return 0; // email is not set up (local development): in-app notifications only
  let sent = 0;
  try {
    const users = await User.find({ _id: { $in: members.map((m) => m.user) } })
      .select('email fullName')
      .lean();
    const byId = new Map(users.map((user) => [String(user._id), user]));
    for (const member of members) {
      const user = byId.get(String(member.user));
      const message = user?.email ? build(member, user) : null;
      if (!message) continue;
      try {
        await sendEmail({ to: user.email, ...message });
        sent += 1;
      } catch (error) {
        console.error(`Swap marketplace email to ${user.email} failed:`, error?.message);
      }
    }
  } catch (error) {
    console.error('Swap marketplace emails failed:', error?.message);
  }
  return sent;
}

// SM-04: tells every member of a new match. `match` is { _id, type, members: [{ user, toGroup, rank, autoAccepted }] }
// and `deadline` the confirmation deadline as text. Returns how many emails were sent.
export function emailMatchFound(match, { deadline }) {
  const link = matchPageLink(match._id);
  return sendToMembers(match.members, (member, user) =>
    matchFoundEmail({
      fullName: user.fullName,
      toGroup: member.toGroup,
      rank: member.rank,
      type: match.type,
      deadline,
      autoAccepted: member.autoAccepted,
      link,
    }),
  );
}

// SM-05: tells every member that they moved. Returns how many emails were sent.
export function emailSwapCompleted(match) {
  const link = matchPageLink(match._id);
  return sendToMembers(match.members, (member, user) =>
    swapCompletedEmail({
      fullName: user.fullName,
      fromGroup: member.fromGroup,
      toGroup: member.toGroup,
      rank: member.rank,
      link,
    }),
  );
}
