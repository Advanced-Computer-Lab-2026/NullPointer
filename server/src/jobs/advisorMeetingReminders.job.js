import { sendAdvisorMeetingReminders } from '../services/advisorMeetingReminders.service.js';

// Advisor office hours: notifies the student and the advisor about 24 hours before a booked meeting. Runs with the other jobs every
// hour and once with `npm run jobs:run`.
export async function runAdvisorMeetingReminders(now = new Date()) {
  const summary = await sendAdvisorMeetingReminders(now);
  console.log('Advisor meeting reminders:', JSON.stringify(summary));
  return summary;
}
