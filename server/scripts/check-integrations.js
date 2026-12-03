// Checks, before an evaluation, that the database and the three integrations really work from this machine:
//   npm run check:integrations                      database, email (SMTP login), Stripe (test key), Google Calendar
//   npm run check:integrations -- --send you@x.com  also sends one test email to that address
// Prints only whether each part works, never a password or key. Exits with 1 when something is not ready.
import mongoose from 'mongoose';
import nodemailer from 'nodemailer';
import Stripe from 'stripe';
import { env, isGoogleCalendarConfigured, isStripeConfigured } from '../src/config/env.js';

const results = [];
const report = (ok, name, detail) => {
  results.push(ok);
  console.log(`${ok ? 'OK  ' : 'FIX '} ${name.padEnd(16)} ${detail}`);
};
const sendTo = (() => {
  const i = process.argv.indexOf('--send');
  return i > -1 ? process.argv[i + 1] : null;
})();

// Database: reachable, the evaluation database, seeded, and its advising deadline still ahead.
async function database() {
  if (!env.mongoUri) return report(false, 'Database', 'MONGODB_URI is not set in server/.env');
  try {
    await mongoose.connect(env.mongoUri, { serverSelectionTimeoutMS: 8000 });
    const db = mongoose.connection.db;
    const name = db.databaseName;
    const users = await db.collection('users').countDocuments();
    if (!name.includes('eval')) {
      return report(
        false,
        'Database',
        `connected to "${name}", which is not the evaluation database (its name must contain "eval")`,
      );
    }
    if (users === 0) return report(false, 'Database', `"${name}" is empty: run npm run seed:eval`);
    const term = await db.collection('terms').find().sort({ termStart: -1 }).limit(1).next();
    const deadline = term?.advisingDeadline ? new Date(term.advisingDeadline) : null;
    if (deadline && deadline < new Date()) {
      return report(
        false,
        'Database',
        `"${name}": the advising deadline has passed (${deadline.toDateString()}): run npm run seed:eval again`,
      );
    }
    report(
      true,
      'Database',
      `"${name}", ${users} accounts, advising deadline ${deadline ? deadline.toDateString() : 'not set'}`,
    );
  } catch (error) {
    report(false, 'Database', `cannot connect: ${error.message}`);
  } finally {
    await mongoose.disconnect().catch(() => {});
  }
}

// Email (REQ-002, 013, 118): log in to the SMTP server with the same settings as src/utils/sendEmail.js.
async function email() {
  if (!process.env.EMAIL_USER || !process.env.EMAIL_PASS) {
    return report(false, 'Email', 'EMAIL_USER and EMAIL_PASS are not both set in server/.env');
  }
  const transporter = nodemailer.createTransport({
    host: process.env.EMAIL_HOST || 'smtp.gmail.com',
    port: Number(process.env.EMAIL_PORT) || 587,
    secure: false,
    auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASS },
  });
  try {
    await transporter.verify();
  } catch (error) {
    transporter.close();
    return report(false, 'Email', `the SMTP login failed: ${error.message}`);
  }
  try {
    await sendTest(transporter);
  } finally {
    transporter.close();
  }
}

async function sendTest(transporter) {
  if (!sendTo)
    return report(true, 'Email', 'SMTP login works (add --send <address> to send a test email)');
  try {
    await transporter.sendMail({
      from: process.env.EMAIL_USER,
      to: sendTo,
      subject: 'Wovn: test email',
      text: 'This is a test email from npm run check:integrations. Email sending works.',
    });
    report(true, 'Email', `SMTP login works and a test email was sent to ${sendTo}`);
  } catch (error) {
    report(false, 'Email', `the SMTP login works but sending failed: ${error.message}`);
  }
}

// Card payment (REQ-091, 093): a Stripe TEST key that Stripe accepts.
async function stripe() {
  if (!env.stripe.secretKey)
    return report(false, 'Card payment', 'STRIPE_SECRET_KEY is not set in server/.env');
  if (!isStripeConfigured()) {
    return report(
      false,
      'Card payment',
      'STRIPE_SECRET_KEY is not a test key (it must start with sk_test_ or rk_test_)',
    );
  }
  try {
    await new Stripe(env.stripe.secretKey).balance.retrieve();
    report(true, 'Card payment', 'Stripe accepts the test key (test card 4242 4242 4242 4242)');
  } catch (error) {
    report(false, 'Card payment', `Stripe refused the key: ${error.message}`);
  }
}

// Calendar sync (REQ-116): the OAuth client is filled in and points back to this app's My schedule page. The secret
// itself can only be checked by signing in, so this also reminds you to add the Google accounts as test users.
async function google() {
  if (!isGoogleCalendarConfigured()) {
    return report(
      false,
      'Calendar sync',
      'GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET are not both set in server/.env',
    );
  }
  if (!env.google.clientId.endsWith('.apps.googleusercontent.com')) {
    return report(
      false,
      'Calendar sync',
      'GOOGLE_CLIENT_ID does not look like a Google OAuth client ID',
    );
  }
  const expected = `${env.clientUrl}/my-schedule`;
  if (env.google.redirectUri !== expected) {
    return report(
      false,
      'Calendar sync',
      `GOOGLE_REDIRECT_URI is ${env.google.redirectUri}, but the app runs at ${expected}`,
    );
  }
  try {
    const res = await fetch('https://accounts.google.com/.well-known/openid-configuration', {
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
  } catch (error) {
    return report(false, 'Calendar sync', `cannot reach Google: ${error.message}`);
  }
  report(
    true,
    'Calendar sync',
    `client set, redirect ${expected} (add it in Google Cloud, and add the demo Google accounts as test users)`,
  );
}

await database();
await email();
await stripe();
await google();
const failed = results.filter((ok) => !ok).length;
console.log(
  failed ? `\n${failed} part(s) need fixing before the evaluation.` : '\nEverything is ready.',
);
// exitCode instead of process.exit(): exiting while a connection is still closing trips a libuv assertion on Windows.
process.exitCode = failed ? 1 : 0;
