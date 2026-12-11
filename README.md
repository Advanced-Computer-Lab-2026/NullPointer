# Wovn: University Scheduling System

> Your semester, woven together.

Wovn is a web platform for the German University in Cairo (GUC) that replaces the paper-based advising process.
Students, advisors, coordinators and administrators use it to build, review, swap and finalise semester schedules,
and to handle everything around them: mandatory courses, extra credit hours and their payment, graduation plans,
exit exams, notifications and reports.

Built by team **NullPointer** for Advanced Computer Lab (CSEN 704 / DMET 706), Winter 2026, with the MERN stack.

## Contents

1. [Project Title](#wovn-university-scheduling-system)
2. [Motivation](#motivation)
3. [Build Status](#build-status)
4. [Code Style](#code-style)
5. [Screenshots](#screenshots)
6. [Tech/Framework used](#techframework-used)
7. [Features](#features)
8. [Code Examples](#code-examples)
9. [Installation](#installation)
10. [API Reference](#api-reference)
11. [Tests](#tests)
12. [How to Use](#how-to-use)
13. [Contribute](#contribute)
14. [Credits](#credits)
15. [License](#license)

## Motivation

At the GUC, a student who is on probation, failed several courses, transferred or has unattended courses becomes an
*advising student*: an advisor builds that student's schedule by hand, on paper and over email. Every step depends on
somebody remembering a rule: which failed courses are mandatory, how many credit hours the student may take, whether
a slot still has a seat, whether extra hours were approved and paid, and who has to sign next.

Normal students have their own problem. They are placed in a fixed group, and the only way to change it is to find
another student willing to trade and get the trade recorded.

We built Wovn so that:

- **the rules are enforced by the system**, not by memory: prerequisites, credit-hour allowances, the probation
  reduction, timetable clashes, seat capacity and deadlines are checked on the server on every action;
- **everyone sees where a schedule stands**: each student has a workflow status and a "waiting on" step that are
  calculated from what actually happened, never typed in by hand;
- **the paperwork has one place**: requests for slot changes, mandatory-course removals, extra hours, exit exams and
  graduation plans are submitted, decided and kept with their history;
- **students can help themselves**: view and download the schedule, sync it to Google Calendar, swap groups with
  another student anonymously, and pay for extra hours online.

## Build Status

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)

**Sprint 2 is complete: all 128 functional requirements are implemented on `dev`.** Continuous integration
(`.github/workflows/ci.yml`) runs on every pull request and push to `dev` and `main`: backend tests, client lint,
the UI-kit check, client tests and the production build.

| Check | Result on `dev` |
| --- | --- |
| Backend tests (`npm test`) | 3,252 passing in 126 files (8 more are skipped: they need a live database) |
| Client tests (`npm --prefix client test`) | 1,008 passing in 76 files |
| Client lint (`npm --prefix client run lint`) | 0 errors, 7 warnings |
| UI-kit check (`npm --prefix client run check:ui`) | passing |
| Production build (`npm run build`) | passing |

### Known issues

The project is not perfect. These are the problems we know about, most important first.

**Limits of the integrations**

1. **Email** needs an SMTP account in `server/.env`. Only three things send email: the password-reset code, the
    advisor added or removed message, and the probation warning. Everything else is an in-app notification.
2. **Card payment** uses Stripe Checkout in test mode and needs `STRIPE_SECRET_KEY`. There is no webhook: a payment
    is confirmed when Stripe sends the student back, so a student who pays and closes the tab before returning must
    open the request again.
3. **Calendar sync** supports Google Calendar only and needs a Google OAuth client
    ([docs/CALENDAR_SETUP.md](docs/CALENDAR_SETUP.md)). While the Google app is in "Testing", only accounts added
    as test users can connect.
4. **Transactions need a MongoDB replica set.** MongoDB Atlas is one; a standalone local `mongod` is not, and swaps,
    slot changes, payments and refunds fail on it.
5. **Scheduled work runs inside the API process** (advising-deadline reminders and probation warnings, once at
    start and then every hour). If the server is not running, nothing is sent until it starts again.
    `npm --prefix server run jobs:run` runs both once.

**Security and quality**

6. The password-reset code is 6 digits, stored unhashed and not rate limited (the login endpoint is).
7. The login token is kept in `localStorage`, so it is readable by any script running on the page.
8. `npm audit` (27 November 2026) reports advisories in the packages the app runs on: 4 high and 3 moderate on the
    server (`body-parser`, `joi`, `mongoose`, `multer`, `ip-address`, `nodemailer`, `qs`) and 1 high on the client
    (`follow-redirects`, used by axios). The rest are in development tools (Vite, Vitest, nodemon). `npm audit fix`
    fixes all of them without breaking changes; we have not run it yet so the evaluation build stays the tested one.
9. The client is one JavaScript bundle of about 1.25 MB (383 kB gzipped); the pages are not code-split.
10. The interface is in English only and laid out for a laptop screen; it has not been tested on phones.

## Code Style

Plain JavaScript everywhere (no TypeScript). The rules are written down so that people and AI tools follow the same
ones: [AGENTS.md](AGENTS.md), [CONTRIBUTING.md](CONTRIBUTING.md), [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md)
and [docs/UI_GUIDE.md](docs/UI_GUIDE.md).

**Formatting.** Prettier (`.prettierrc`): single quotes, semicolons, trailing commas, 100-character lines.
`.editorconfig` sets 2-space indentation and LF line endings. Run `npm run format` before committing.
The client is linted with oxlint (`npm --prefix client run lint`).

**Naming**

| What | Convention | Example |
| --- | --- | --- |
| Variables, functions | `camelCase` | `allowedCreditHours`, `recomputeWorkflowState` |
| Constants | `UPPER_SNAKE_CASE` in `config/constants.js`, never repeated as strings | `SLOT_CHANGE_STATUS.PENDING` |
| Mongoose models | singular `PascalCase`, file = model name | `AdvisingSchedule.js` |
| Model fields | `camelCase`; references hold an ObjectId | `advisingDeadline`, `student` |
| Server files | `<name>.<kind>.js` | `swapRequest.service.js`, `swap-requests.routes.js` |
| Routes | kebab-case, plural, mounted at `/api/<file name>` | `/api/slot-change-requests` |
| React components and pages | `PascalCase.jsx`, one component per file | `MySwapRequestsPage.jsx` |
| Hooks | `useSomething` | `useAuth`, `useUrlListState` |
| Tests | `<subject>.test.js` / `.test.jsx` | `terms.test.js` |
| Branches | `feature/REQ-<number>-<short-name>` | `feature/REQ-022-course-offering` |
| Commits | start with the requirement | `REQ-022: add Offering model` |

**Backend.** ES modules with named exports. One flow for every request:
route → middleware (`authenticate`, `authorize`, `validate`) → controller → service → model. Services never see
`req` or `res`. Input is validated with Joi. Every reply is `{ success, data, meta? }`; errors are thrown as
`ApiError` and turned into `{ success: false, message, details? }` by one error handler. A change that touches
several documents runs inside `runInTransaction()`. Statuses shown to users are derived by
`recomputeWorkflowState()`, never written by hand.

**Frontend.** Pages import UI pieces only from `src/ui` (the UI kit) and take colours, fonts and spacing from
`src/theme.js`: no hex colours and no inline styles, which `npm --prefix client run check:ui` enforces. Every page
is `PageContainer` > `PageHeader` > `SectionCard`s; every data view handles loading, empty and error; every change
ends with a success or error message; every destructive action asks for confirmation in a dialog.

## Screenshots

<!-- Save the screenshots in docs/screenshots/ with these file names. -->

| | |
| --- | --- |
| ![Login page](docs/screenshots/01-login.png) | ![Home page of a coordinator with the pending-work widget](docs/screenshots/02-home-coordinator.png) |
| Login | Coordinator home with pending work |
| ![Weekly schedule of a student](docs/screenshots/03-my-schedule.png) | ![Draft editor of an advising schedule](docs/screenshots/04-draft-editor.png) |
| A student's weekly schedule | Building an advising schedule: courses, slots, hours and validation |
| ![Students list with workflow status and filters](docs/screenshots/05-students-list.png) | ![Extra-hours settlement page](docs/screenshots/06-extra-hours-settlement.png) |
| All students with workflow status, search and filters | Paying for approved extra hours |
| ![Graduation plan](docs/screenshots/07-graduation-plan.png) | ![Schedule activity history with export](docs/screenshots/08-schedule-activity.png) |
| A graduation plan | Schedule activity history, filters and CSV export |

## Tech/Framework used

**MERN stack**

| Layer | Technology |
| --- | --- |
| Database | **MongoDB** (Atlas), accessed with **Mongoose 9** |
| Server | **Node.js 20+** and **Express 4** |
| Client | **React 19**, built with **Vite 8** |

**Also used**

| Area | Library | What for |
| --- | --- | --- |
| Authentication | `jsonwebtoken`, `bcryptjs` | login tokens (with a revoked-token list for logout) and password hashing |
| Validation | `joi` | every request body, query and URL parameter |
| Security | `helmet`, `cors`, `express-rate-limit` | HTTP headers, allowed origin, login rate limit |
| Email | `nodemailer` | password-reset code, advisor added or removed, probation warning |
| Payments | `stripe` (Checkout, test mode) | card payment of extra hours |
| Calendar | Google Calendar API over OAuth 2.0 | syncing a processed schedule as recurring events |
| PDF | `pdfkit` | schedule, transcript, receipt and deferred-payment confirmation |
| CSV | `csv-parse`, `multer`, our own `csvExport.js` | course import, activity and financial exports |
| Logging | `morgan` | request log |
| UI | `@mui/material`, `@mui/icons-material`, `@emotion` | components, themed in `client/src/theme.js` |
| Routing and data | `react-router-dom` 7, `axios`, `dayjs` | pages, API calls, dates |
| Fonts | Bricolage Grotesque, Inter, JetBrains Mono (`@fontsource-variable`) | headings, text, codes and IDs |
| Tests | `vitest`, `supertest`, `@testing-library/react`, `jsdom` | backend and client tests |
| Tooling | `nodemon`, `concurrently`, `prettier`, `oxlint`, GitHub Actions | development, formatting, lint, CI |

## Features

There are five roles. Nobody signs up: accounts already exist, staff with `@guc.edu.eg` and students with
`@student.guc.edu.eg`.

### Everyone
- Log in and log out; reset a forgotten password with a one-time code sent by email.
- View your own profile and your in-app notifications, and mark them as read.
- Command palette (Ctrl/Cmd + K) to jump to any page, light and dark mode.

### Normal student
- View the weekly schedule (course, lecture, tutorial and lab times, rooms, days off), the registered courses with
  credit hours, and the details of one course.
- Download or print the schedule as a PDF; sync it to Google Calendar as recurring events.
- See the groups you could swap into and their complete timetables.
- Submit a whole-schedule swap request for one or more groups, see the open requests you can complete (the
  requester stays anonymous), complete one and move group at once, view your requests and withdraw an open one.
- Notifications about your swaps.

### Advising student
- View your advisor, academic history (completed, current and remaining courses), the transcript of any year and
  download it as a PDF.
- Submit ranked scheduling preferences before the advising deadline.
- See the schedule once it is ready for review; ask to change one lecture, tutorial or lab slot, follow the request
  and withdraw it; view and download the final schedule; sync it to Google Calendar.
- View approved extra-hours requests with the itemised cost, choose to pay now or add the amount to the next
  installment, pay from the wallet or by card, retry a failed card payment, and download the receipt or the
  deferred-payment confirmation.
- Ask to cancel settled extra hours with a reason, follow the request and withdraw it while it is pending.
- View the wallet balance and history, and the history of payments and deferred charges.
- View the accepted graduation plan and the status of an exit-exam request.
- Notifications about every decision, and a warning email after two consecutive semesters on probation.

### Advisor
- List, search and filter all advising students and open one.
- See a student's advising reason, credit-hour allowance, schedule status, bachelor-project eligibility, failed and
  unattended (mandatory) courses and preferences.
- Create a draft schedule, choose the mandatory courses, add or remove other eligible courses, see the selected,
  allowed, extra and remaining hours, pick lecture, tutorial and lab slots with their remaining seats, save the
  draft, see every validation issue, mark it ready for the student's review, process it, and reopen it with a reason.
- Request the removal of a mandatory course; request extra credit hours and withdraw the request; add the bachelor
  project with up to two core and two humanities courses.
- Review slot-change requests of your students: search, filter, compare the alternatives with seats and clashes,
  approve with an exact replacement slot or reject.
- Create, update, delete, save and submit graduation plans; request an exit exam.
- Notifications when a student is assigned to you or submits or withdraws a slot-change request, and a reminder
  before the advising deadline.

### Coordinator
- List, search and filter every student with workflow status and blocking step; open a student.
- Add and remove advisors by email (the advisor is emailed); assign and reassign advisors.
- Create and update standard schedule templates; assign normal students to groups.
- Do everything an advisor can do on any advising student's schedule.
- Decide mandatory-course removals, extra-hours requests, exit-exam requests and graduation plans, each with a
  search and filters.
- Pending-work dashboard grouped by student type, request type and advisor.
- Schedule activity history and extra-hours financial records: search, filter, open, export to CSV.
- Decide a student's request to cancel settled extra hours: refund the payment to the wallet or cancel the
  deferred charge (the Administrator can too).
- Notifications when a request needs a decision, and a reminder before the advising deadline.

### Administrator
- Activate and deactivate user accounts.
- Create and update academic terms with their dates and deadlines; record a term's academic standings.
- Course catalogue: create, view, update, delete, and import many courses from a CSV file with row-level errors.
- Course offerings: create with lecture, tutorial and lab slots, view, update, delete, publish and unpublish, and
  duplicate a previous term's offerings into another term.
- Read-only view of students, schedules, the schedule activity history and financial records, with exports.

## Code Examples

**1. Role check on the server** (`server/src/middleware/authorize.js`). Every endpoint lists the roles it accepts.

```js
export const authorize = (...roles) => (req, _res, next) => {
  if (!req.user) return next(ApiError.unauthorized());
  if (!roles.includes(req.user.role)) return next(ApiError.forbidden());
  next();
};

// server/src/routes/extra-hours.routes.js
router.post('/:id/withdraw', advisorOnly, validate(idParams, 'params'), validate(Joi.object({})), controller.withdraw);
```

**2. Credit-hour allowance** (`server/src/services/creditRules.service.js`, REQ-059). A student on probation gets
25% fewer hours, rounded up.

```js
export const isOnProbation = (student) =>
  typeof student?.gpa === 'number' && student.gpa >= probation.gpaThreshold;

export const allowedCreditHours = (student) => {
  const allowance = standardHourAllowance(student?.currentSemester);
  if (allowance === null) return null;
  if (!isOnProbation(student)) return allowance;
  // 25% fewer hours, rounded up: 34 -> 25.5 -> 26
  return Math.ceil((allowance * (100 - probation.reductionPercent)) / 100);
};
```

**3. Taking the last seat safely** (`server/src/services/advisingSeats.js`, REQ-076). The capacity check and the
increment are one update on one document, so two people can never take the same final seat.

```js
async function takeSeat({ offering, slotId }, session) {
  const result = await Offering.updateOne(
    {
      _id: offering,
      isPublished: true,
      $expr: {
        $anyElementTrue: [
          {
            $map: {
              input: '$slots',
              as: 'slot',
              in: {
                $and: [
                  { $eq: ['$$slot._id', slotId] },
                  { $lt: ['$$slot.assignedCount', '$$slot.maxCapacity'] },
                ],
              },
            },
          },
        ],
      },
    },
    { $inc: { 'slots.$[seat].assignedCount': 1 } },
    { arrayFilters: [{ 'seat._id': slotId }], session },
  );
  return result.modifiedCount === 1;
}
```

**4. Several documents, one transaction** (`server/src/utils/transaction.js`). Used for swaps, slot changes,
payments and refunds: either every change is saved or none is.

```js
export async function runInTransaction(fn) {
  const session = await mongoose.startSession();
  try {
    let result;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err) {
    if (/replica set|Transaction numbers/i.test(err?.message ?? '')) {
      throw new Error('Transactions need a MongoDB replica set (an Atlas cluster). See docs/ATLAS_SETUP.md.');
    }
    throw err;
  } finally {
    await session.endSession();
  }
}
```

**5. A workflow status rule** (`server/src/services/workflowRules/approval.rule.js`). The status of a student is
worked out from rules like this one; the highest priority that applies wins.

```js
export default {
  name: 'approval',
  priority: 50,
  async evaluate({ student, role }) {
    if (role !== ROLES.ADVISING_STUDENT) return null;
    const pending = await ExtraHoursRequest.exists({ student: student._id, status: EXTRA_HOURS_DECISION.PENDING });
    if (!pending) return null;
    return {
      workflowStatus: ADVISING_WORKFLOW_STATUSES.PENDING_APPROVAL,
      blockingStep: 'Approval pending',
    };
  },
};
```

**6. Request validation** (`server/src/middleware/validate.js`). One middleware for body, query and URL parameters;
unknown fields are dropped and every problem is reported with its field.

```js
export const validate = (schema, source = 'body') => (req, res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly: false,
    stripUnknown: true,
  });
  if (error) {
    const details = error.details.map((d) => ({
      path: d.path.join('.'),
      message: d.message.replace(/['"]/g, ''),
    }));
    return next(ApiError.badRequest('Validation failed', details));
  }
  req[source] = value;
  next();
};
```

**7. Client: one axios instance** (`client/src/api/http.js`). It adds the login token to every request and logs
the user out when the server says the token is no longer valid.

```js
const http = axios.create({ baseURL: import.meta.env.VITE_API_URL || '/api' });

http.interceptors.request.use((config) => {
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

http.interceptors.response.use(
  (res) => res,
  (error) => {
    const isLoginRequest = error.config?.url?.includes('/auth/login');
    if (error.response?.status === 401 && !isLoginRequest) window.dispatchEvent(new Event('auth:expired'));
    return Promise.reject(error);
  },
);
```

**8. Client: route guard** (`client/src/routes/ProtectedRoute.jsx`).

```jsx
export default function ProtectedRoute({ roles }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', p: 8 }}>
        <CircularProgress />
      </Box>
    );
  }
  if (!user) return <Navigate to="/login" replace state={{ from: location }} />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return <Outlet />;
}
```

## Installation

**You need**

- [Node.js](https://nodejs.org) 20 or newer (it includes npm) and [Git](https://git-scm.com).
- A [MongoDB Atlas](https://www.mongodb.com/atlas) cluster (the free tier is enough). Follow
  [docs/ATLAS_SETUP.md](docs/ATLAS_SETUP.md). A local standalone MongoDB does not work, because the app uses
  transactions.
- Optional: an SMTP account (for example a Gmail app password) for emails, a Stripe **test** secret key for card
  payments, and a Google OAuth client for calendar sync ([docs/CALENDAR_SETUP.md](docs/CALENDAR_SETUP.md)).
  Without them the app runs and says that the feature is not set up.

**Steps**

```bash
git clone <repo-url>
cd <repo-folder>
npm run install:all                   # installs the root, server and client packages
cp server/.env.example server/.env    # Windows: copy server\.env.example server\.env
```

Fill in `server/.env`:

| Variable | Required | What it is |
| --- | --- | --- |
| `MONGODB_URI` | yes | your Atlas connection string, with a database name before the `?` (for example `uss_eval`) |
| `JWT_SECRET` | yes | a long random string: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `JWT_EXPIRES_IN` | no | how long a login lasts (default `1d`) |
| `PORT`, `CLIENT_URL` | no | default `5000` and `http://localhost:5173` |
| `SEED_PASSWORD` | no | the password of every seeded account (default `Password123!`) |
| `EMAIL_HOST`, `EMAIL_PORT`, `EMAIL_USER`, `EMAIL_PASS` | for emails | SMTP account |
| `STRIPE_SECRET_KEY` | for card payments | a Stripe test key (`sk_test_...`); a live key is refused |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` | for calendar sync | Google OAuth client |

Then load the data and start:

```bash
npm run seed:eval    # DROPS the database in MONGODB_URI and builds the evaluation data (see below)
npm run dev          # API on http://localhost:5000, client on http://localhost:5173
```

### Run Ask Wovn without the frontend

Ask Wovn currently has a Node API and a separate Python AI service; no chat UI has been added. From the repository
root, install the backend dependencies and create an AI environment with the default Python 3.14 interpreter:

```powershell
npm --prefix server install
python -m venv ai/.venv
.\ai\.venv\Scripts\python.exe -m pip install -r ai/requirements.txt
```

Put `ANTHROPIC_API_KEY` or `OPENAI_API_KEY` in the private `ai/.env`. Keep `server/.env` configured for MongoDB and JWT.
See [the Ask Wovn guide](docs/ASK_WOVN.md) for provider selection and model settings.

In one terminal, from the repository root, start the AI service:

```powershell
.\ai\.venv\Scripts\python.exe -m ai.server
```

In a second terminal, from the same directory, start only the Node API:

```powershell
npm run dev:server
```

Send authenticated requests to `POST http://localhost:5000/api/ask-wovn` with JSON such as
`{ "question": "When is my next lab and where?" }`. Use the logged-in user's bearer token. `npm run dev` also starts
the frontend, so use `npm run dev:server` for backend-only work.

`npm run seed:eval` refuses to run unless the database name contains `eval`, so it can never wipe a development
database. For day-to-day development use `npm run seed` instead (it only adds data).

Before an evaluation, `npm --prefix server run check:integrations` checks from your machine that the database is
the seeded evaluation one with its advising deadline still ahead, that the email (SMTP) login works, that Stripe
accepts the test key and that the Google Calendar client is filled in. It prints only whether each part works,
never a password or key; add `-- --send you@example.com` to also send a test email.

The client needs no `.env` file. Team members who want the `/ui-kit` component gallery add
`VITE_SHOW_UI_KIT=true` to `client/.env.local` and restart `npm run dev`; it is hidden otherwise and never part of a
production build.

## API Reference

Base URL `http://localhost:5000/api`. Every endpoint except login and the password reset needs the header
`Authorization: Bearer <token>`. Replies are JSON:

```jsonc
{ "success": true, "data": { /* ... */ }, "meta": { "page": 1, "limit": 20, "total": 57, "pages": 3 } }
{ "success": false, "message": "The swap deadline for 2026/2027 Winter has passed", "details": [] }
```

The server has 160 endpoints; the most used are below. Roles: **NS** normal student, **AS** advising student,
**ADV** advisor, **CO** coordinator, **AD** administrator.

**Account**

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| POST | `/auth/login` | public | Log in with `{ email, password }`; returns `{ token, user }` |
| POST | `/auth/forgot-password` | public | Email a one-time code to `{ email }` |
| POST | `/auth/reset-password` | public | Set a new password with `{ email, otp, newPassword }` |
| POST | `/auth/logout` | all | Revoke the current token |
| GET | `/profile` | all | The logged-in user's profile |
| GET | `/notifications` | all | Own notifications (`?unreadOnly=true&page=1`) |
| PATCH | `/notifications/:id/read` | all | Mark one as read (`/notifications/read-all` for all) |

**Students, advisors and terms**

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| GET | `/students` | CO, AD | All students with workflow status; search `q` and filters |
| PATCH | `/users/:id/status` | AD | Activate or deactivate an account |
| POST | `/advisors/add-system` | CO | Add an advisor by `{ advisorEmail }` (emails the advisor) |
| POST | `/advisors/assign` | CO | Assign `{ studentEmail, advisorEmail }` |
| GET | `/advising-students/filter` | ADV | Filter advising students |
| GET | `/advising-students/:id/advising-summary` | ADV, CO, AD | Advising reason, allowance, status, bachelor eligibility |
| POST | `/terms` | AD | Create an academic term with its six dates |
| POST | `/terms/:termId/standings` | AD, CO | Record the term's standings (sends probation warnings) |

**Catalogue and offerings**

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| GET / POST | `/courses` | AD | List or create courses |
| POST | `/courses/import` | AD | Import a CSV file (form field `file`) |
| POST | `/offerings` | AD | Create an offering with its slots |
| PATCH | `/offerings/:offeringId/publication` | AD | Publish or unpublish |
| POST | `/offering-duplication` | AD | Copy `{ sourceTermId, targetTermId }` |

**Standard schedules and swaps**

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| POST | `/schedule-templates` | CO | Create a group's standard schedule |
| PUT | `/schedule-assignments/students/:studentId` | CO | Assign a normal student to a group |
| GET | `/schedules/me` | NS, AS | Own weekly schedule (`/schedules/me/pdf` to download) |
| GET | `/swap-destinations` | NS | Groups the student can swap into |
| POST | `/swap-requests` | NS | Submit `{ term, desiredGroups }` |
| GET | `/swap-requests/eligible` | NS | Open requests the student can complete |
| POST | `/swap-requests/:id/complete` | NS | Complete a request and swap groups |
| POST | `/swap-requests/:id/withdraw` | NS | Withdraw own open request |

**Advising schedules**

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| POST | `/advising-schedules/students/:studentId` | ADV, CO | Create an open draft |
| PUT | `/advising-courses/students/:studentId/mandatory` | ADV, CO | Choose the mandatory courses |
| POST | `/advising-courses/students/:studentId/courses` | ADV, CO | Add an eligible course |
| PUT | `/advising-schedules/students/:studentId/draft` | ADV, CO | Save the picked slots |
| GET | `/advising-schedules/students/:studentId/draft/validation` | ADV, CO | Every validation issue |
| POST | `/advising-schedules/students/:studentId/draft/ready` | ADV, CO | Mark ready for student review |
| POST | `/advising-schedules/students/:studentId/draft/process` | ADV, CO | Process (finalise) |
| POST | `/advising-schedules/students/:studentId/draft/reopen` | ADV, CO | Reopen with `{ reason }` |
| POST | `/slot-change-requests` | AS | Ask to change one slot |
| POST | `/slot-change-reviews/:id/decision` | ADV, CO | Approve with a replacement slot, or reject |
| POST | `/mandatory-removals` | ADV | Request the removal of a mandatory course |
| POST | `/mandatory-removals/:id/decision` | CO | Approve or reject it |

**Extra hours and payments**

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| POST | `/extra-hours/students/:studentId` | ADV | Request extra hours for `{ courseIds }` |
| POST | `/extra-hours/:id/decision` | CO | Approve or reject |
| PUT | `/my-extra-hours/requests/:id/option` | AS | Choose `pay_now` or `next_installment` |
| POST | `/my-extra-hours/requests/:id/pay/wallet` | AS | Pay from the wallet |
| POST | `/my-extra-hours/requests/:id/pay/card` | AS | Start a Stripe Checkout payment |
| POST | `/my-extra-hours/requests/:id/defer` | AS | Confirm the deferral to the next installment |
| GET | `/my-extra-hours/records/:id/pdf` | AS | Receipt or deferred-payment confirmation |
| POST | `/my-extra-hours/requests/:id/cancellation` | AS | Ask to cancel settled extra hours, with a `{ reason }` |
| POST | `/extra-hours-reversals/:id/approve` | CO, AD | Approve a cancellation: refund to the wallet or cancel the deferred charge |
| POST | `/extra-hours-reversals/:id/reject` | CO, AD | Reject a cancellation with a `{ note }` |
| GET | `/financial-records/export` | CO, AD | Filtered financial records as CSV |

**Graduation, reports and calendar**

| Method | Path | Roles | Description |
| --- | --- | --- | --- |
| POST | `/graduation-plan-drafts` | ADV | Create a private draft plan |
| POST | `/graduation-plan-submits` | ADV | Submit a finished plan |
| PATCH | `/graduation-plan-decisions/:id` | CO | Accept or reject a submitted plan |
| POST | `/exit-exam-requests` | ADV | Request an exit exam |
| PATCH | `/exit-exam-reviews/:id` | CO | Approve or reject it |
| GET | `/dashboard/pending-work` | CO | Pending-work summary |
| GET | `/schedule-activity/export` | CO, AD | Processing and reopening history as CSV |
| GET | `/calendar/:provider/auth-url` | NS, AS | Start connecting Google Calendar |
| POST | `/calendar/:provider/sync` | NS, AS | Sync the processed schedule |

**Example**

```bash
curl -X POST http://localhost:5000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"karim.lotfy@guc.edu.eg","password":"Password123!"}'
# { "success": true, "data": { "token": "eyJhbGciOi...", "user": { "fullName": "Karim Lotfy", "role": "coordinator", ... } } }

curl "http://localhost:5000/api/students?q=58-10231" -H "Authorization: Bearer <token>"
```

Every route file is in `server/src/routes/` (one file per area, mounted at `/api/<file name>`). The endpoints and
their rules are described in [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md); the database design is in
[docs/schema.md](docs/schema.md).

## Tests

Tests are written with [Vitest](https://vitest.dev) (the same `describe` / `it` / `expect` API as Jest). The backend
uses Supertest to call the real Express app and mocks the Mongoose models, so the tests need no database. The client
uses React Testing Library on jsdom.

```bash
npm test                               # backend: 3,252 tests in 126 files
npm --prefix client test               # client: 1,008 tests in 76 files
npm --prefix server test -- terms      # one file
npm --prefix client run test:coverage  # client coverage report
```

Seven of the tests:

**1. Only active accounts may log in** (`server/tests/auth.test.js`, REQ-001 and REQ-010)

```js
it('rejects an inactive account with 403', async () => {
  findOneReturns(makeUser({ isActive: false }));
  const res = await request(app)
    .post('/api/auth/login')
    .send({ email: 'advisor1@guc.edu.eg', password: 'right-password' });
  expect(res.status).toBe(403);
});
```

**2. Probation reduces the allowance** (`server/tests/advising-summary.test.js`, REQ-059)

```js
it('reduces the allowance for a probation student and shows Not Started without a status', async () => {
  studentFindReturns(
    advisingStudentDoc({ currentSemester: 4, gpa: 3.8, advisingReasons: ['Probation'], workflowStatus: undefined }),
  );
  const res = await getSummary(makeUser(ROLES.ADVISOR));
  expect(res.body.data.creditHourAllowance).toEqual({
    hours: 26,
    standardHours: 34,
    onProbation: true,
    canReceiveIncrease: false,
  });
  expect(res.body.data.scheduleStatus).toBe('Not Started');
});
```

**3. A transaction passes its session and always ends it** (`server/tests/transaction.test.js`)

```js
it('passes the session, returns the result and ends the session', async () => {
  const result = await runInTransaction(async (received) => {
    expect(received).toBe(session);
    return 42;
  });
  expect(result).toBe(42);
  expect(session.withTransaction).toHaveBeenCalledTimes(1);
  expect(session.endSession).toHaveBeenCalledTimes(1);
});
```

**4. CSV export quotes special characters** (`server/tests/csvExport.test.js`, REQ-126 and REQ-127)

```js
it('quotes fields with a comma, a quote, CR or LF and doubles inner quotes', () => {
  const csv = toCsv(columns, [
    { name: 'Hassan, Ahmed', amount: 1 },
    { name: 'Say "hi"', amount: 2 },
    { name: 'two\nlines', amount: 3 },
    { name: 'cr\rhere', amount: 4 },
  ]);
  expect(body(csv)).toBe('Name,Amount\r\n"Hassan, Ahmed",1\r\n"Say ""hi""",2\r\n"two\nlines",3\r\n"cr\rhere",4\r\n');
});
```

**5. Extra hours are refused on probation** (`server/tests/extraHours.request.test.js`, REQ-083)

```js
it('refuses a student on probation', async () => {
  world({ draftHours: 28, student: { gpa: 3.8, academicStanding: 'Probation' } });
  const res = await send({ courseIds: [IDS.newCourse] });
  expect(res.status).toBe(400);
  expect(res.body.message).toMatch(/probation/);
  expect(ExtraHoursRequest.create).not.toHaveBeenCalled();
});
```

**6. The hours summary of the draft editor** (`client/tests/creditHours.test.js`, REQ-073)

```js
it('counts the chosen mandatory courses before they have slots', () => {
  const summary = summarizeHours({ allowedHours: 34, candidates });
  expect(summary).toMatchObject({ selected: 6, mandatory: 6, other: 0, remaining: 28 });
});
```

**7. The evaluation data obeys the app's own rules** (`server/tests/eval-seed.test.js`). Every seeded scenario is
run through the same rule functions the services use, without a database.

```js
it('makes every extra-hours request one the rules accept (REQ-083), and none for a student on probation', () => {
  /* ... every planned request passes checkEligibility() ... */
  const khalid = profileOf(studentByKey('khalid'));
  const refused = checkEligibility(khalid, { scheduledHours: 11, otherExtraHours: 0 }, 12, { onRequest: true });
  expect(refused.problems[0]).toMatch(/probation/);
});
```

Before a pull request is merged, CI runs all of the above plus the lint, the UI-kit check and the build.

## How to Use

After `npm run seed:eval` and `npm run dev`, open <http://localhost:5173>. Every account has the password in
`SEED_PASSWORD` (default `Password123!`). The seed prints the full list with each student's status.

| Role | Email | Use it to |
| --- | --- | --- |
| Administrator | `amira.mansour@guc.edu.eg` | manage accounts, terms, courses and offerings |
| Coordinator | `karim.lotfy@guc.edu.eg` | see every student, decide requests, open the dashboard and reports |
| Advisor | `hana.adel@guc.edu.eg` (also `omar.fathy`, `salma.nabil`, `youssef.ramy`, `mona.sherif`) | build schedules and send requests |
| Normal student | `nour.hossam@student.guc.edu.eg` | view the schedule and swap groups |
| Advising student | `ahmed.hassan@student.guc.edu.eg` | review the schedule and ask for a slot change |

Every email is the person's name: `first.last@guc.edu.eg` for staff and `first.last@student.guc.edu.eg` for students.

**A typical term**

1. **Administrator.** *Academic terms* → create the term and its deadlines. *Courses* → create or import the
   catalogue. *Course offerings* → *Create* tab: add offerings with their slots, then publish them on the
   *Offerings* tab (*Duplicate* copies last term's offerings).
2. **Coordinator.** *Advisor management* → add advisors and assign advising students. *Schedule templates* → build
   and publish a standard schedule for each group. *Assign students* → put normal students in groups.
3. **Normal student.** *My schedule* → view, download, sync to Google Calendar. *Swap groups* → choose the groups
   you would accept and send the request. Another student opens *Swap requests* → *Open for you* and completes it;
   both move at once.
4. **Advising student.** *Scheduling preferences* → submit what you prefer before the advising deadline.
5. **Advisor.** *Advising students* → open a student → **Create draft**: choose the mandatory courses, add other
   courses, pick slots, check the validation list, then **Mark ready for review**. If the student needs more hours
   than allowed, use **Request extra hours** on the student's page.
6. **Coordinator.** *Extra-hours requests*, and *Requests* → *Mandatory removals* → approve or reject, with a note.
7. **Advising student.** *My schedule* → review it; *My requests* → *Slot changes* → ask to change a slot.
   *Settle extra hours* → pay now (wallet or card) or add the amount to the next installment.
8. **Advisor.** *Requests* → *Slot changes* → approve with a replacement slot or reject, then open the draft and
   **Process schedule**. A processed schedule can be reopened with a reason.
9. **Advisor and Coordinator.** The advisor opens **Go to graduation plan** on a student's page, plans the remaining
   courses and submits; the Coordinator accepts or rejects it under *Requests* → *Graduation plans*; the student
   sees the accepted plan in *My graduation plan*.
10. **Coordinator and Administrator.** The pending-work breakdown on the Coordinator's home, *Schedule activity* and
    *Financial records* → follow the term and export the reports. A student can ask to cancel settled extra hours;
    *Extra-hours cancellations* → approve (refund to the wallet or cancel the deferred charge) or reject.

## Contribute

Contributions are welcome. The [Known issues](#known-issues) list is the best place to start: issues 8 (run `npm audit fix` and re-run the tests) and 9 (split the client bundle by page) are small and well defined. Please read [CONTRIBUTING.md](CONTRIBUTING.md) and [AGENTS.md](AGENTS.md) first. In short:

1. Fork the repository (or, inside the team, branch from `dev`):
   `git checkout dev && git pull && git checkout -b fix/code-splitting`.
   Work on a requirement uses `feature/REQ-<number>-<short-name>` or `fix/REQ-<number>-<short-name>`.
2. Make the change with tests. Follow [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md) for where files go and
   update `docs/` when you add a model, an endpoint or a folder.
3. Run everything CI runs:
   ```bash
   npm run format
   npm --prefix client run lint && npm --prefix client run check:ui
   npm --prefix client test && npm --prefix client run build
   npm --prefix server test
   ```
4. Open a pull request into `dev`, fill in the template (requirement, what changed, how to test, screenshots of
   changed pages) and ask someone else to review it. We merge with a normal merge commit: no squash, no rebase,
   never a force push.

Ideas beyond the known issues: a rate limit on the password-reset code, keeping the login token in an HTTP-only
cookie, Microsoft Outlook calendar sync, a Stripe webhook, a phone layout, an Arabic interface, and emails for the
notifications that are in-app only today.

## Credits

**Team NullPointer:** Khalid (Scrum Master), Aly Tamer, Youssef Rafik, Youssef Roshdy, Abdulrahman Mohamed, Abdelrahman Ossama, Zeiad Wael, Eslam Zaher, Omar Ahmed and Omar Elhousseiny.

**Course staff.** Assoc. Prof. Mervat Abuelkheir and the Advanced Computer Lab teaching assistants, for the
requirements, the curriculum sheet and the feedback sessions.

**Documentation we relied on**

- [MongoDB manual](https://www.mongodb.com/docs/manual/) (transactions, partial unique indexes, array filters) and
  [Mongoose documentation](https://mongoosejs.com/docs/guide.html)
- [Express guide](https://expressjs.com/en/guide/routing.html) and [Node.js documentation](https://nodejs.org/docs/latest/api/)
- [React documentation](https://react.dev), [React Router](https://reactrouter.com) and [Vite guide](https://vite.dev/guide/)
- [MUI documentation](https://mui.com/material-ui/getting-started/) (components and theming)
- [Joi API reference](https://joi.dev/api/), [JSON Web Tokens](https://jwt.io/introduction) and
  [Nodemailer](https://nodemailer.com)
- [Stripe Checkout](https://docs.stripe.com/payments/checkout) and [Stripe testing](https://docs.stripe.com/testing)
- [Google Calendar API](https://developers.google.com/workspace/calendar/api/guides/overview) and
  [Google OAuth 2.0 for web server apps](https://developers.google.com/identity/protocols/oauth2/web-server)
- [PDFKit](https://pdfkit.org), [Vitest](https://vitest.dev), [Testing Library](https://testing-library.com) and
  [Supertest](https://github.com/ladjs/supertest)
- [How to write a good README](https://www.mygreatlearning.com/blog/readme-file/) (the template of this file)
- The course labs on Git and GitHub (CMS, Lab 1)

**Videos and tutorials**

- freeCodeCamp.org, "MERN Stack Course" (<https://www.youtube.com/watch?v=mrHNSanmqQ4>)
- Dave Gray, "MERN Stack Full Tutorial & Project" (<https://www.youtube.com/watch?v=CvCiNeLnZ00>)
- TomDoesTech, "Testing Express REST API With Jest & Supertest" (<https://www.youtube.com/watch?v=r5L1XRZaCR0>)

**AI tools.** Parts of the code, tests, seed data and documentation were written with AI assistants and reviewed by
the team: Claude and Claude Code (Anthropic), ChatGPT and Codex (OpenAI), and Gemma with Ollama.
The chat logs are submitted separately, as the course requires.

**Fonts.** Bricolage Grotesque, Inter and JetBrains Mono, through [Fontsource](https://fontsource.org).

## License

The source code of this project is released under the [MIT License](LICENSE).

**Third-party software**

- **Stripe.** Card payments use [Stripe Checkout](https://stripe.com) in test mode through the official
  [`stripe` Node.js library](https://github.com/stripe/stripe-node) (MIT License). Stripe's open-source tools and
  samples are published under the [Apache License 2.0](https://www.apache.org/licenses/LICENSE-2.0), which applies
  to any of them used with this project. Use of the Stripe service itself is subject to the
  [Stripe Services Agreement](https://stripe.com/legal/ssa).
- **MongoDB.** The MongoDB server is licensed under the [Server Side Public License](https://www.mongodb.com/legal/licensing/server-side-public-license);
  the Node.js driver and Mongoose are under Apache 2.0 and MIT.
- **Express, React, React Router, Vite, MUI, Axios, Day.js, jsonwebtoken, PDFKit, Helmet, Vitest** and
  the other npm packages listed in `server/package.json` and `client/package.json`: MIT License, except Joi and
  bcryptjs (BSD-3-Clause), dotenv (BSD-2-Clause) and Nodemailer (MIT-0).
- **Fonts**: [SIL Open Font License 1.1](https://openfontlicense.org).
- **Google Calendar API**: used under the [Google APIs Terms of Service](https://developers.google.com/terms).