# Project structure: what everything is and what it is for

This repo is a monorepo: one Git repository with two apps.
`server/` is the backend (Node + Express + Mongoose, talking to MongoDB Atlas) and `client/` is the frontend
(React + Vite). Everything is plain JavaScript (no TypeScript).

All 46 Sprint 1 requirements are implemented (login and roles, accounts, students, advisors, terms, catalogue, offerings,
schedule templates and assignment, schedules, advising students, academic history, wallet, swap destinations), plus
REQ-062, 074, 080 and 081. See the current file and API maps below. Sprint 2 work follows "Sprint 2: shared foundation,
ownership and file map" and then the "How to add a feature" steps.

Folders that contain only a `.gitkeep` file are intentionally empty. Put your files in them and leave the `.gitkeep` alone.

## Root

| Item                           | What it is / what it is for                                                                                                                        |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `package.json`                 | Root scripts only: `npm run install:all`, `npm run dev` (server + client together), `npm run seed`, `npm test`, `npm run build`, `npm run format`. |
| `server/`                      | The backend app (own `package.json`).                                                                                                              |
| `client/`                      | The frontend app (own `package.json`).                                                                                                             |
| `docs/`                        | Team documentation (this file, the database schema, Atlas setup).                                                                                  |
| `.github/`                     | GitHub settings: pull request template and the CI workflow that runs tests and builds on every PR.                                                 |
| `.gitignore`                   | Files Git must never track (`node_modules`, `.env`, build output).                                                                                 |
| `.editorconfig`, `.prettierrc` | Shared formatting rules. Run `npm run format` before committing.                                                                                   |
| `README.md`                    | Quick start, plus the sections the course requires for the Sprint 2 README.                                                                        |
| `CONTRIBUTING.md`              | Branching and pull request rules. Read it before your first branch.                                                                                |
| `AGENTS.md`, `CLAUDE.md` | The rules every AI tool reads before it writes code (backend flow, UI kit, tests, git). `CLAUDE.md` only points to `AGENTS.md`. |

## server/ (backend)

| Path                      | What it is / what it is for                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env.example`            | Template for `server/.env` (database link, JWT secret, port, seed password, optional Google Calendar OAuth client for REQ-116). Copy it to `.env` and fill it in. **Never commit `.env`.**                                                                                                                                                                                                                                                                                     |
| `package.json`            | Backend dependencies and scripts (`npm run dev` restarts on save via nodemon, `npm test`, `npm run seed`).                                                                                                                                                                                                                                                                                                                  |
| `src/server.js`           | Entry point. Connects to MongoDB Atlas, then starts Express.                                                                                                                                                                                                                                                                                                                                                                |
| `src/app.js`              | Builds the Express app: security headers, CORS, JSON parsing, routes, error handling. Shared, edit rarely.                                                                                                                                                                                                                                                                                                                  |
| `src/config/env.js`       | Reads and checks environment variables. Import `env` from here instead of using `process.env`.                                                                                                                                                                                                                                                                                                                              |
| `src/config/db.js`        | The MongoDB Atlas connection.                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/config/constants.js` | Shared enums and rules: `ROLES`, email domains, student ID format, majors. Add new shared values here.                                                                                                                                                                                                                                                                                                                      |
| `src/routes/`             | **URL definitions.** One file per area, named `<name>.routes.js`, is mounted automatically at `/api/<name>` (`students.routes.js` becomes `/api/students`). A route file only wires a URL and its middleware to a controller function. Existing: `health.routes.js`, `auth.routes.js`, `advising-students.routes.js` (advising students: list, search, filter, details, preferences, and advising summary, REQ-050 to 053, 058, 059), `profile.routes.js` (the logged-in user's own profile, REQ-004), `notifications.routes.js` (REQ-005), `users.routes.js` (administrator: list accounts, activate or deactivate), `courses.routes.js`, `terms.routes.js`, `advisors.routes.js`, `offerings.routes.js`, `schedule-assignments.routes.js`, `schedule-templates.routes.js`, `wallets.routes.js` (the advising student's own wallet, REQ-089), `preferences.routes.js` (REQ-057), `schedules.routes.js` (REQ-031/032/033/049), `students.routes.js` (coordinator/administrator students list, REQ-006), `advising-schedules.routes.js` (REQ-062/074/080/081), `advising-courses.routes.js` (REQ-063/073), `mandatory-removals.routes.js` (REQ-064). |
| `src/controllers/`        | Receive the request, call a service, send `{ success: true, data }`. No business rules here. Existing: `auth.controller.js`, `advisingStudents.controller.js` (REQ-050 to 053, 058, 059), `profile.controller.js` (the logged-in user's own profile, REQ-004), `notifications.controller.js` (REQ-005), `users.controller.js`, `course.controller.js`, `term.controller.js`, `advisor.controller.js`, `offering.controller.js`, `scheduleAssignment.controller.js`, `scheduleTemplate.controller.js`, `wallet.controller.js` (REQ-089), `preference.controller.js` (REQ-057), `schedule.controller.js` (REQ-031/032/033/049), `student.controller.js` (REQ-006), `advisingSchedule.controller.js` (REQ-062/074/080/081).                                                                                                                                                |
| `src/services/`           | The real logic: business rules, database queries, calling other services (email, PDF). No `req` or `res` here. Existing: `advisingStudents.service.js` (REQ-050 to 053, 058, 059), `creditRules.service.js` (allowedCreditHours, the credit-hour allowance and probation rule, REQ-059; other requirements import it), `bachelorProject.service.js` (getBachelorProjectEligibility, REQ-059; the bachelor project, REQ-060), `bachelorTerm.js` (`bachelorTermOf`, the bachelor term rule every course-adding or hours feature calls, REQ-060, `docs/schema.md` decision 22), `profile.service.js` (the logged-in user's own profile, REQ-004), `notification.service.js` (REQ-005; also exports `createNotification()` for other features), `users.service.js` (accounts list and activate/deactivate, REQ-010), `course.service.js`, `term.service.js`, `offering.service.js`, `scheduleAssignment.service.js`, `scheduleSessions.service.js`, `scheduleTemplate.service.js`, `wallet.service.js` (REQ-089), `preference.service.js` + `termLookup.js` (REQ-057), `schedule.service.js` + `scheduleLookup.js` (REQ-031/032/033; all schedule database reads are in `scheduleLookup.js`), `schedulePdf.service.js` (REQ-049), `student.service.js` (students list, search and filter, REQ-006 to 008),  `advisingSchedule.service.js` (REQ-062/074/080/081),`advisingCourses.service.js` (REQ-063/073: mandatory candidates, allowance), `mandatoryRemoval.service.js` (REQ-064), `workflowRules/mandatoryRemoval.rule.js` (REQ-064).                                                                                   |
| `src/models/`             | Mongoose models (the database collections), one file per model. Existing: `User.js` (login identity of all 5 roles), `Student.js` (student academic profile), `RevokedToken.js` (logged-out login tokens, REQ-003), `Notification.js` (in-app notifications, REQ-005), `Term.js`, `Course.js`, `Offering.js`, `Schedule.js`, `ScheduleTemplate.js`, `Wallet.js` and `WalletTransaction.js` (wallet balance and its history, REQ-089), `Preference.js` (an advising student's ranked scheduling preferences, REQ-057), `AdvisingSchedule.js` (an advising student's schedule built by staff, REQ-062 on), `MandatoryRemovalRequest.js` (an advisor's request to remove a mandatory course, REQ-064 on). See `docs/schema.md`.                                                                                                                                |
| `src/middleware/`         | Code that runs before controllers. `authenticate` (valid, not logged-out login token required; sets `req.user` and `req.token`), `authorize(...roles)` (only these roles), `validate(joiSchema)` (checks the request body), `notFound`, `errorHandler`.                                                                                                                                                                     |
| `src/utils/`              | Small helpers. `ApiError` (throw errors with a status code), `asyncHandler` (lets async controllers throw safely), `jwt` (sign and verify tokens; every token has a unique id), `password` (hash and compare).                                                                                                                                                                                                              |
| `seeds/`                  | Scripts that fill the database with test data. `npm run seed` runs every `NN-name.seed.js` in order; `01-users.seed.js`, `02-notifications.seed.js`, `02-schedule-template-demo.seed.js`, `03-courses.seed.js`, `04-terms.seed.js`, `05-advising-reasons.seed.js`, `05-normal-students-demo.seed.js`, `06-wallets.seed.js` (demo wallets for 3 advising students, REQ-089), `02-schedule-template-demo.seed.js` (CS semester 6 templates, students and one assignment for trying REQ-028/029/030), and `index.js` (the runner that executes every `NN-name.seed.js` in order).                                                                                                                                                          |
| `tests/`                  | Automated backend tests (Vitest + Supertest), files end with `.test.js`. They run without a database.                                                                                                                                                                                                                                                                                                                       |

Request flow: **route -> middleware (authenticate, authorize, validate) -> controller -> service -> model -> MongoDB**.
Errors are thrown with `ApiError` and caught by `errorHandler.js`.

### Installed backend packages

`express` web framework, `mongoose` MongoDB models, `dotenv` loads `.env`, `cors` lets the frontend call the API,
`helmet` security headers, `morgan` request logging, `jsonwebtoken` login tokens, `bcryptjs` password hashing,
`joi` validating request bodies, `nodemailer` sending emails (OTP, advisor notices), `multer` file upload (CSV import),
`csv-parse` reading CSV files, `pdfkit` generating PDFs (transcript, printed schedule), `express-rate-limit` limiting
repeated requests (login, OTP). Dev only: `nodemon` auto-restart, `vitest` + `supertest` tests.

## client/ (frontend)

| Path              | What it is / what it is for                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env.example`    | Optional frontend settings (API address). Not needed in normal development.                                                                                                                                                                                                                                                                                                                                                                    |
| `package.json`    | Frontend dependencies and scripts: `npm run dev`, `npm run build`, `npm run lint`, `npm run preview`.                                                                                                                                                                                                                                                                                                                                          |
| `.oxlintrc.json`  | Lint rules used by `npm run lint` (catches React mistakes such as wrong hook usage).                                                                                                                                                                                                                                                                                                                                                           |
| `vite.config.js`  | Vite settings. Forwards `/api` requests to the backend on port 5000, so there are no CORS problems.                                                                                                                                                                                                                                                                                                                                            |
| `index.html`      | The single HTML page React mounts into.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/main.jsx`    | Entry point: wraps the app in the MUI theme, the router and the login state. Shared, edit rarely.                                                                                                                                                                                                                                                                                                                                              |
| `src/App.jsx`     | The list of pages: one `<Route>` per page, inside the login guard. Add your page's route here.                                                                                                                                                                                                                                                                                                                                                 |
| `src/theme.js`    | The shared MUI theme (colours, fonts). Change the look here, not per page.                                                                                                                                                                                                                                                                                                                                                                     |
| `src/index.css`   | Global CSS only.                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/api/`        | Talking to the backend. `http.js` is the shared axios instance (adds the login token, logs the user out when the token expires, gives `getErrorMessage`). `auth.js` has the login, logout and current-user calls. `advisingStudents.js` has the advising students calls: list, search, filter, details, preferences and advising summary (REQ-050 to 053, 058, 059), `profile.js` (the logged-in user's own profile, REQ-004), `notifications.js` (REQ-005), `courses.js`, `terms.js`, `offerings.js`, `scheduleAssignments.js`, `scheduleTemplates.js`, `preferences.js` (REQ-057), `schedules.js` (REQ-031/032/033/049), `wallets.js` (REQ-089). Add one file per area, for example `courses.js` with `getCourses()`, `users.js` (accounts list and activate/deactivate), `students.js` (students list, search and filter, REQ-006 to 008; `getStudent` for one student's details, REQ-009), `advisingSchedules.js` (REQ-062/074/080/081). |
| `src/pages/`      | **One file per screen**, for example `CoursesPage.jsx` (files that contain JSX use `.jsx`, all others `.js`). Group in subfolders when an area has several pages. Existing: `auth/LoginPage.jsx`, `HomePage.jsx`, `NotFoundPage.jsx`, `advisingStudents/AdvisingStudentsPage.jsx` (list with search and filters, REQ-050 to 052), `advisingStudents/AdvisingStudentDetailsPage.jsx` (the student hub for advisors: details and preferences, with Schedule, Advising summary and Academic history tabs, REQ-053, REQ-058, REQ-059), `home/HomeParts.jsx` (`AboutYou`: the logged-in user's own profile on Home, REQ-004; the profile page was removed in the UI revamp), `users/UserAccountsPage.jsx` (administrator), `courses/CourseDetailsDialog.jsx`, `courses/CourseFormDialog.jsx`, `courses/CoursesPage.jsx`, `terms/TermsPage.jsx`, `OfferingsPage.jsx`, `scheduleAssignments/ScheduleAssignmentsPage.jsx`, `scheduleTemplates/CreateScheduleTemplatePage.jsx`, `scheduleTemplates/EditScheduleTemplatePage.jsx`, `scheduleTemplates/ScheduleTemplatesPage.jsx`, `wallet/WalletPage.jsx` (the advising student's wallet, REQ-089), `preferences/PreferencesPage.jsx` (REQ-057), `schedule/MySchedulePage.jsx` (a student's own schedule, REQ-031/032/033/049; Google Calendar sync and the OAuth return, REQ-116), `schedule/StudentSchedulePage.jsx` (staff look up a student's schedule, REQ-031), `advisingSchedules/CreateDraftPage.jsx` (REQ-062), `advisingSchedules/DraftEditorPage.jsx` (REQ-074/080/081), `students/StudentDetailsPage.jsx` (one student's details, REQ-009; probation counter, REQ-118), `terms/TermStandingsSection.jsx` (REQ-118), `advisors/AdvisorManagementPage.jsx` (add, remove and assign advisors, REQ-011, 012, 119).                                 |
| `src/components/` | Reusable UI pieces used by more than one page (tables, dialogs, forms, the weekly calendar). Existing: `ForgotPassword.jsx`, `NotificationBell.jsx` (unread count bell in the top bar; opens `NotificationsPanel.jsx`, the notifications list, REQ-005), `StudentHub.jsx` (the tabs of a student's details page) and `StudentScheduleView.jsx` (one student's week for staff, REQ-031), `AdvisorInfo.jsx`, `ScheduleTemplateEditor.jsx`, `WeeklySchedule.jsx`, `PageHeader.jsx` (page title block), `WeeklyCalendar.jsx`, `ScheduleHeader.jsx`, `RegisteredCoursesTable.jsx`, `CourseDetailsDialog.jsx`, `SchedulePdfButtons.jsx` (REQ-031/032/033/049), `calendar/CalendarSyncButton.jsx` and `calendar/CalendarSyncDialog.jsx` (Google Calendar sync on My schedule, REQ-116).                                                                                                                                                                                                                                               |
| `src/layouts/`    | The frame around logged-in pages. `AppLayout.jsx` (top bar with `NotificationBell` + sidebar); `navItems.js` lists the sidebar links and which roles see them.                                                                                                                                                                                                                                                                                 |
| `src/context/`    | App-wide state. `AuthContext.js` + `AuthProvider.jsx` hold the logged-in user and the login/logout functions.                                                                                                                                                                                                                                                                                                                                  |
| `src/hooks/`      | Reusable hooks. `useAuth.js` gives any component `{ user, login, logout }`.                                                                                                                                                                                                                                                                                                                                                                    |
| `src/routes/`     | Route guards. `ProtectedRoute.jsx` sends people who are not logged in to `/login`, and can limit a page to certain roles.                                                                                                                                                                                                                                                                                                                      |
| `src/utils/`      | Small helpers and constants. `constants.js` has `ROLES` and `ROLE_LABELS`, `formErrors.js`, `terms.js`, `offerings.js`, `scheduleTemplate.js`. `scheduleConstants.js` has the teaching slots, slot-type colours and schedule helpers (REQ-031).                                                                                                                                                                                                                                                                                                                                                                     |

### Installed frontend packages

`react` + `react-dom` UI library, `vite` dev server and build, `react-router-dom` pages and navigation, `axios` HTTP
calls, `@mui/material` + `@mui/icons-material` + `@emotion/*` ready-made UI components and icons (all pages should use
these so the UI stays consistent), `dayjs` date and time handling, `oxlint` linting (`npm run lint`).

## Schedule templates (REQ-028, REQ-029)

The Coordinator builds the standard weekly schedule of one normal-student group and can edit it until a student is assigned.
Model: `ScheduleTemplate` (see `docs/schema.md`, design decision 11). Every endpoint below is Coordinator only.

| Endpoint                                                  | What it does                                                                                              |
| --------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `GET /api/schedule-templates/terms`                       | Terms to build templates for.                                                                             |
| `GET /api/schedule-templates/options?term&major&semester` | The published offerings of that cohort, the sessions each course needs and every slot that can be picked. |
| `GET /api/schedule-templates?term`                        | Templates of a term, with `inUse` (assigned to a student).                                                |
| `POST /api/schedule-templates`                            | Creates a draft or published template (`publish`). REQ-028.                                               |
| `GET /api/schedule-templates/:id`                         | One template with its picks and `inUse`. REQ-029.                                                         |
| `PATCH /api/schedule-templates/:id`                       | Changes the picks and the draft/published status; 409 once a student is assigned. REQ-029.                |

| Path                                                                      | What it is                                                                                                          |
| ------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `server/src/models/ScheduleTemplate.js`                                   | The template model.                                                                                                 |
| `server/src/routes/schedule-templates.routes.js`                          | The URLs above, with role checks and Joi validation.                                                                |
| `server/src/controllers/scheduleTemplate.controller.js`                   | Calls the service and sends `{ success: true, data }`.                                                              |
| `server/src/services/scheduleTemplate.service.js`                         | Create, read and update, the duplicate check and the edit lock.                                                     |
| `server/src/services/scheduleTemplateRules.js`                            | The pure rules: sessions needed from the hours, clashes, group match, completeness. No database.                    |
| `server/src/services/templateUsage.js`                                    | Which templates a student schedule already uses (reads `schedules.template`).                                       |
| `server/seeds/02-schedule-template-demo.seed.js`                          | Demo terms, courses and offerings for trying templates. Invented times and rooms.                                   |
| `server/seeds/02-schedule-template-demo.seed.js`                         | CS semester 6 (Winter 2026/2027): 6 students, groups 1 and 2 published (one student in group 1, small CSEN 603 labs), group 3 a partial draft. |
| `server/tests/schedule-templates*.test.js`, `schedule-template-*.test.js` | Tests for the rules, the endpoints, the model and the seed.                                                         |
| `client/src/api/scheduleTemplates.js`                                     | The API calls.                                                                                                      |
| `client/src/pages/scheduleTemplates/`                                     | The list, create and edit pages (`/schedule-templates`, `/schedule-templates/new`, `/schedule-templates/:id/edit`). |
| `client/src/components/ScheduleTemplateEditor.jsx`                        | The editor shared by the create and edit pages.                                                                     |
| `client/src/components/WeeklySchedule.jsx`                                | Weekly timetable (Saturday to Thursday) that other schedule views can reuse.                                        |
| `client/src/utils/scheduleTemplate.js`                                    | Live checks in the editor (limits, clashes, partner suggestions); the server repeats every rule.                    |

## docs/

| File                   | What it is                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `PROJECT_STRUCTURE.md` | This file. Update it when you add a new top-level folder.                                                          |
| `schema.md`            | The database design: every collection, key fields and relationships. Update it in the same PR as any model change. |
| `ATLAS_SETUP.md`       | How to create and connect the MongoDB Atlas database.                                                              |
| `CALENDAR_SETUP.md`    | How to create the Google OAuth client for calendar sync (REQ-116) and demo it on the evaluation laptop.             |
| `UI_GUIDE.md` | How every page looks and behaves: the UI kit components and one recipe per page type. |

## Academic terms: current implementation (REQ-016/017)

The existing folder descriptions above remain applicable. These files extend them for academic-term administration:

| File                                                                     | Responsibility                                                                                                                                                                          |
| ------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/models/Term.js`                                              | Required academic year, season and six dates; timestamps and unique year/season index. See `schema.md` for the stored-field contract.                                                   |
| `server/src/config/constants.js`                                         | Shared `TERM_SEASONS` and `ACADEMIC_YEAR_REGEX`.                                                                                                                                        |
| `server/src/middleware/term.validation.js`                               | Joi schemas for creation, partial update, 24-character hexadecimal ID and bounded list pagination; validates timezone-qualified timestamps and real calendar dates.                     |
| `server/src/routes/terms.routes.js`                                      | Wires GET/POST/PATCH with authentication, administrator authorization and request validation. Automatically mounted at `/api/terms`. Also `POST /:termId/standings` (Administrator, Coordinator), REQ-118. |
| `server/src/controllers/term.controller.js`                              | Handles HTTP statuses and success envelopes.                                                                                                                                            |
| `server/src/services/term.service.js`                                    | Lists, creates and atomically updates persisted terms without `req`/`res`.                                                                                                              |
| `server/src/utils/deadline.js`                                           | Shared `assertDeadlineOpen()` for owners of future advising/swap actions. Allows the exact instant and blocks strictly afterward.                                                       |
| `client/src/api/terms.js`                                                | Uses the shared authenticated HTTP client for creation, partial updates and fetching every list page.                                                                                   |
| `client/src/utils/terms.js`                                              | Eight-field form definition, validation and browser-local picker/UTC conversion, preserving original loaded instants and milliseconds.                                                  |
| `client/src/pages/terms/TermsPage.jsx`                                   | Administrator create/update screen with six native date/time pickers, stored-term dropdown, prefill, selectable update fields, read-only/copyable ID and saved-server-response display. |
| `client/src/App.jsx`, `client/src/layouts/navItems.js`                   | Administrator-only `/terms` route and Academic terms navigation link. Backend role checks remain mandatory.                                                                             |
| `server/tests/terms.test.js`, `client/tests/terms.test.jsx`              | Existing automated term regressions; backend HTTP/model/deadline checks and frontend form/API/role/timezone checks.                                                                     |
| `server/tests/terms-live.qa.js`, `server/tests/terms-browser-live.qa.js` | Opt-in live Atlas/API and browser-backed persistence verification. Retain database test records under current agent instructions.                                                       |
| `server/tests/terms-ui-fixture.js`                                       | In-memory browser fixture; its results do not establish real database persistence.                                                                                                      |

### API contract

All three endpoints require a valid administrator bearer token. They use the existing route -> middleware -> controller -> service -> model flow.

| Method / endpoint                | Request                                                                                                                                           | Successful response                                                                                                                                |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /api/terms`                | Body with all eight fields: `academicYear`, `season`, `termStart`, `termEnd`, `teachingStart`, `teachingEnd`, `advisingDeadline`, `swapDeadline`. | `201`, `{ "success": true, "data": { "term": ... } }`.                                                                                             |
| `GET /api/terms?page=1&limit=20` | Optional positive integer `page` and `limit`; defaults `1`/`20`, maximum limit `100`, maximum page `floor(Number.MAX_SAFE_INTEGER / 100)`.        | `200`, `{ "success": true, "data": [...], "meta": { "page": 1, "limit": 20, "total": 0, "pages": 0 } }`; metadata reflects the actual query/count. |
| `PATCH /api/terms/:termId`       | A 24-character hexadecimal ID and at least one recognized field from the creation body.                                                           | `200`, `{ "success": true, "data": { "term": ... } }`, containing the updated record.                                                              |

GET includes every stored term without filtering expired deadlines and sorts by `createdAt` descending, then `_id` descending for deterministic pagination. Empty results have `data: []`; `pages` is `ceil(total / limit)`. There is no separate term-detail or deletion endpoint. Listing is supporting functionality for the requested update selector, not an implementation of another functional requirement.

Creation/update dates must be valid ISO timestamps with a time and `Z` or an explicit `+/-HH:mm` offset. Responses serialize MongoDB dates as UTC ISO instants. `academicYear` must be consecutive `YYYY/YYYY`; `season` is exactly `Winter`, `Spring` or `Summer`. No date-order, containment, overlap or future-only rules apply. PATCH preserves omitted values and the identifier, validates the atomic update, and permits changing expired deadlines without retroactive workflow changes. Unknown fields are stripped by shared validation, so they cannot overwrite `_id`, timestamps or inject update operators; an empty/unknown-only update is rejected.

Errors use `{ "success": false, "message": "..." }`, with `details: [{ "path": "...", "message": "..." }]` when supplied by validation. Expected statuses are `400` for invalid fields, dates, identifiers, empty updates or pagination; `401` for missing/invalid authentication; `403` for a non-administrator; `404` for a valid update ID with no stored term; and `409` for duplicate year/season identities on creation or update. The unique database index enforces concurrency-safe identity uniqueness.

### Frontend and manual verification

Run `npm run dev:server` and `npm run dev:client` from the repository root in separate terminals, or use the existing `npm run dev` combined command. Sign in as an administrator and open `/terms` (normally `http://localhost:5173/terms`).

1. In **Create term**, provide academic year/season and all six date/time values. Pickers use the browser timezone, shown on the page, and automatically send UTC ISO timestamps. No manual ISO entry is required.
2. In **Update term**, choose any stored term from the dropdown. The frontend fetches every page with `limit=100`; users do not need to call the API themselves. Fields are prefilled in local time and the selected 24-character ID is visible and copyable. If clipboard access is unavailable, the ID is selected for the user's copy shortcut.
3. Select only fields to change and save. Unselected fields retain their stored values. The last-saved panel displays the complete server-confirmed record, including returned UTC dates. List loading, errors/retry and empty states are shown; creation remains available if lookup fails.
4. Refresh and reselect the term to verify persisted values. Test duplicate year/season rejection and non-administrator denial using the current manual QA cards.

Pickers support seconds and milliseconds. Invalid calendar values and nonexistent local daylight-saving times are rejected. A newly selected time in a repeated daylight-saving hour uses the browser's first occurrence; unchanged loaded values preserve their original instant, including a second occurrence and millisecond precision.


Term administration supplies persisted deadlines and the reusable guard only. Owners of dependent advising/swap requirements must load the current stored deadline and check it immediately before their mutation, with their own authorization and atomicity controls. Those action endpoints are outside REQ-016/017; the guard's tests do not establish enforcement in absent workflows.

## Student schedules and preferences (REQ-031/032/033/049/057)

| Method and URL | Who | What it does |
| --- | --- | --- |
| `GET /api/preferences/me` | Advising student | The open advising term, its deadline and my saved preferences (REQ-057). |
| `PUT /api/preferences/me` | Advising student | Submit or update my ranked preferences before the advising deadline; an empty list with no note withdraws them (REQ-057). |
| `GET /api/schedules/me` | Students | My current weekly schedule, Saturday to Thursday, with days off (REQ-031). |
| `GET /api/schedules/me/courses` | Students | My registered courses, their credit hours and the total (REQ-032). |
| `GET /api/schedules/me/courses/:offeringId` | Students | One registered course's lecture, tutorial and lab details (REQ-033). |
| `GET /api/schedules/me/pdf` | Students | My processed schedule as a PDF; `?disposition=inline` opens it for printing (REQ-049). |
| `GET /api/schedules/students/:studentId` | Advisor, coordinator, administrator | A student's weekly schedule. Advisors see only the advising students assigned to them; administrators are read-only (REQ-031). |

A normal student only sees their own processed schedule. An advising student sees their own schedule once it is
Ready for Student Review or processed, never a draft. The PDF (REQ-049) is only for processed schedules.
A standard (normal student) schedule takes its classes from the group's `ScheduleTemplate`; an advising schedule
lists them in `entries`. Classes held every other week are marked Week A or Week B. Terms, courses, offerings, schedule templates and schedules are all read through their models,
only in `scheduleLookup.js`. Advising schedules built by staff live in `AdvisingSchedule` (see below).

## Advising schedules (REQ-062/074/075-082)

| Method and URL | Who | What it does |
| --- | --- | --- |
| `GET /api/advising-schedules/students/:studentId` | Advisor, coordinator | The advising student, the term being advised, their submitted preferences and their schedule for that term, if any. After the deadline: their latest schedule and its term (REQ-062). |
| `POST /api/advising-schedules/students/:studentId` | Advisor, coordinator | Create an open, empty draft for the term being advised, before its advising deadline (REQ-062). |
| `GET /api/advising-schedules/students/:studentId/draft` | Advisor, coordinator | Open the saved draft, with the term's published offerings and their slots to pick from. Without `termId`: the term being advised, otherwise the latest schedule (REQ-074). |
| `PUT /api/advising-schedules/students/:studentId/draft` | Advisor, coordinator | Save the picked slots, even if the draft is still incomplete; send back the `termId` and `version` you loaded (`version` is required) (REQ-074). |
| `POST /api/advising-schedules/students/:studentId/draft/ready` | Advisor, coordinator | Mark the saved draft Ready for Student Review once it is complete and valid; the student can then see it, read-only; send the `termId` and `version` you loaded (REQ-080). |
| `POST /api/advising-schedules/students/:studentId/draft/process` | Advisor, coordinator | Process a schedule that is Ready for Student Review; it becomes final and the student can download it as a PDF; send the `termId` and `version` you loaded (REQ-081). |
| `GET /api/advising-schedules/students/:studentId/draft/offerings/:offeringId` | Advisor, coordinator | One course of the draft's term with every lecture, tutorial and lab slot, its seats left and whether the draft holds it (REQ-075). |
| `GET /api/advising-schedules/students/:studentId/draft/validation` | Advisor, coordinator | Every validation issue of the saved schedule, checked now: `{ canMarkReady, canProcess, issues, checkedAt }` (REQ-079). |
| `POST /api/advising-schedules/students/:studentId/draft/reopen` | Advisor, coordinator | Reopen a processed schedule with a reason (5 to 500 characters) and the `version` you loaded; before the deadline the assigned Advisor or the Coordinator, after it only the Coordinator (REQ-082). |

Advisors work only on the advising students assigned to them; coordinators on any advising student; administrators and
students are refused. There is one advising schedule per student per term (unique index), so two drafts can never be
created. Saving checks that every slot belongs to a published offering of the term and is listed once, and takes the
course code and slot type from the database. It is atomic and only succeeds if nobody saved the draft since it was
opened (`409` otherwise). Only a `draft` can be edited (after the deadline: a reopened one, by the Coordinator,
`draftAccess.js`). Slots are saved only for a **chosen course** of the draft: a mandatory course chosen in REQ-063, a
course added in REQ-071, or a course the saved draft already holds (`400` otherwise); the editor lists only these courses
(`schedule.chosenCourses`). Overlapping slots are refused (`400`).
**Seats (REQ-076/077/078):** every save takes a seat in each new slot and gives back the seat of each removed one, in one
transaction with the new entries (`advisingSeats.js`; a full slot is a `409` and nothing is saved). Removing a course
(REQ-072) and approving a mandatory-course removal (REQ-069) give back the seats of its slots the same way. A schedule
holds its seats once `seatsHeld` is true; one saved before REQ-076 holds none, so its first save (or Ready for Student
Review) takes them all and gives none back. `server/scripts/hold-advising-seats.js` takes the seats of old Ready and
Processed schedules once (dry run first; read its header before using it). REQ-048 slot-change approval moves the held seat.

REQ-080 marks a draft `ready_for_review` only when it has at least one course, exactly the lecture, tutorial and lab
sessions each picked course needs, only published offerings of the term, and no timetable clash (week A and week B
sessions never clash). The sessions a course needs come from its hours through `sessionPlan()` (REQ-028,
`scheduleTemplateRules.js`): 2 hours = 1 weekly session, and a leftover odd hour = 1 session every other week
(week A or B). Too many or too few sessions of a kind block it, and so does every other validation issue of REQ-079:
missing mandatory courses, prerequisites not passed, a course already passed, not of the student's major or not offered in
the term's season, capacity, and hours above the allowance plus the approved extra hours (`CREDIT_HOURS_OVER`). Open
extra-hours requests and pending slot-change requests only block processing (REQ-081). A mandatory course with no published offering in the term cannot be taken, so it does not block; it is listed in `readiness.notes` (`MANDATORY_NOT_OFFERED`). The draft returned by `GET .../draft` includes `readiness: { canMarkReady, canProcess, issues, notes }`, so the
editor lists what still blocks it. The change is atomic and refused if the draft was saved since it was opened.
From then on the student sees the schedule on **My schedule** (REQ-031/032/033), never while it is a draft;
advisors and coordinators also see drafts on **Student schedules**. `scheduleLookup.js` reads both `Schedule`
(standard) and `AdvisingSchedule` (advising) documents.

REQ-081 processes a `ready_for_review` schedule: it checks the same rules again, then sets `status: processed`,
`processedBy` and `processedAt` in one atomic update (refused with `409` if the schedule was changed since it was
opened, or is not ready for review). `readiness` also has `canProcess`. `processingBlockers()` in the service is the
place to add later checks: a pending slot-change request (REQ-040) or unpaid extra credit hours (REQ-083-092). Once
processed, the student can download or print the schedule (REQ-049). Processing is allowed after the advising
deadline, because review and processing happen after advising.

Every action also records where the student's workflow stands, on the student (`Student.workflowStatus` and
`blockingStep`, REQ-006 "set by services only", using the values in `ADVISING_WORKFLOW_STATUSES` and `BLOCKING_STEPS`):
creating or saving a draft sets `Draft` / "Advisor to complete the draft", marking it ready sets
`Ready for Student Review` / "Student review or slot-change request", and processing sets `Processed` and clears the
blocking step. The advising-students list
and filters (REQ-050/052) and the profile (REQ-004) read these values.

## Mandatory courses and removal requests (REQ-063/064/073)

| Method and URL | Who | What it does |
| --- | --- | --- |
| `GET /api/advising-courses/students/:studentId` | Advisor, coordinator | The student's mandatory candidates (failed and unattended courses, REQ-061) for the term, each with `selected`, its latest removal request (`pending` or `rejected`), and the courses taken out by an approved removal. Also the student's allowed credit hours and the hours of the chosen mandatory courses (REQ-063, REQ-073). Optional `termId`; without it the term being advised, otherwise the latest schedule. |
| `PUT /api/advising-courses/students/:studentId/mandatory` | Advisor, coordinator | Choose the mandatory courses of the draft: `{ termId?, courseCodes[] }` replaces the earlier choice. Only open drafts; every code must be a current candidate (REQ-063). |
| `POST /api/mandatory-removals` | Advisor | Ask the Coordinator to remove a mandatory course: `{ studentId, termId?, courseCode, reason, note }`. `reason` is one of `MANDATORY_REMOVAL_REASONS`; `makeup_eligibility` needs a makeup left (the first always; the second only when the student has one or two failed courses); `deferral_over_157_hours` needs more than `MANDATORY_REMOVAL_DEFERRAL_HOURS` (157) completed hours. Only while the term's schedule is a draft (or before it exists). One pending request per student, term and course. The student becomes Pending Approval and the Coordinators are notified (REQ-064). |
| `GET /api/mandatory-removals` | Coordinator | One page of removal requests, newest first, as `{ items, meta }` (REQ-065). An item has the student, the course (code and name), the reason, the note, the requesting Advisor, the term, the status and the dates. Optional query, all combined: `q` searches a student ID, a course code (however it is typed: `CSEN 301`, `csen301`) or the Advisor's name or GUC email (REQ-066); `advisorId`, `status` and `dateFrom` / `dateTo` (`YYYY-MM-DD`, Cairo days, both included) filter (REQ-067); `page`, `limit`. |
| `GET /api/mandatory-removals/:id` | Coordinator | One request with everything needed to decide it (REQ-068): the student, course, term, reason, advisor note, the history, and `checks` from the student's record (completed hours, how many courses are failed, and the course's sitting). `canDecide` is true while it is pending. |
| `POST /api/mandatory-removals/:id/decision` | Coordinator | `{ decision: 'approved' | 'rejected', note }`, the note is always required (REQ-069). Only a pending request, and only once (409 otherwise). Approval takes the course out of `mandatoryCourses` and `entries[]` of the student's draft or ready-for-review schedule of that term (a plain `$pull` of the stored spellings), in the same transaction; a processed schedule is left as it is. On a ready-for-review schedule the student's pending slot-change requests for that course are closed as `withdrawn` in the same transaction, and the student gets a `mandatoryRemoval.scheduleChanged` notification. Rejection changes nothing else: the course stays mandatory. The student's status is recalculated and the advisor gets a `mandatoryRemoval.decided` notification. |
| `GET /api/advising-courses/students/:studentId/courses` | Advisor, coordinator | The draft's non-mandatory courses (the added ones, plus any course whose slots were picked), each with its hours, the slots picked and whether it is still offered; the eligible courses that can still be added (REQ-070, in the bachelor term only the project's approved courses); `addBlockedReason` while mandatory courses are not chosen yet (REQ-071/072). Optional `termId`. |
| `POST /api/advising-courses/students/:studentId/courses` | Advisor, coordinator | Add an eligible non-mandatory course to the open draft: `{ termId?, courseCode }` (REQ-071). Refused with the reason (400) when the course is not eligible, is mandatory, mandatory courses are not chosen yet, it is not one of the bachelor project's courses in the bachelor term, or it would take the schedule above the allowed hours plus the approved extra hours (REQ-063; no limit for a semester without an allowance, the same as the processing check); 409 when it is already in the draft. The draft's version is not changed. |
| `DELETE /api/advising-courses/students/:studentId/courses/:courseCode` | Advisor, coordinator | Remove a non-mandatory course and its slots from the open draft (REQ-072). A mandatory course is refused (409): it leaves only through an approved removal request (REQ-064 to 069). The answer carries `draft`, the whole draft as `GET /api/advising-schedules` returns it, because its slots and its version changed. |

Advisors work only on their assigned students; coordinators on any advising student. The mandatory courses are stored on the
schedule (`AdvisingSchedule.mandatoryCourses`, the source of truth); `entries[].isMandatory` is kept in step by the REQ-063 save.
Choosing them does not change the editor's `version`, so an unsaved slot selection is never made outdated. The hours summary
(REQ-073) is calculated in the editor (`utils/creditHours.js`) from the server's allowance and what is picked right now.
The allowance is `allowedCreditHours()` of REQ-059 (`creditRules.service.js`); it is `null` for semesters without one.
Marking ready (REQ-080) and processing (REQ-081) are blocked by `creditHourBlockers()` (`advisingCourses.service.js`, code
`CREDIT_HOURS_OVER`) while the schedule's hours are above the allowance plus the student's approved extra hours (REQ-063);
the draft's validation list (REQ-079) shows it from the draft stage. Demo data:
`seeds/16-mandatory-removals-demo.seed.js` (pending and rejected for Mariam Khaled, approved for Tarek Wael). The evaluation
seed (`npm run seed:eval`, `removalPlan` in `seeds/eval/data.js`) has one in every state and two pending, so one can be
approved and one rejected live: pending for Khalid Khedr (CSEN 501, chosen as mandatory in his draft) and Farida Samir
(CSEN 403), rejected for Ahmed Hassan (CSEN 602) and Mostafa Adel (COMM 401), approved for Tarek Wael (ENGD 301).
Mandatory courses come first (REQ-061/063): a draft save that adds a non-mandatory course is refused while a mandatory course
offered in the term is not chosen, and the draft cannot be marked ready while one is left out (`MANDATORY_LEFT_OUT`) or has
no slots (`MANDATORY_NO_SLOTS`). A mandatory course without a published offering in the term is not required. Only an approved
removal takes a course out; a pending or rejected one leaves it mandatory.

The Coordinator's page is `/mandatory-removals` ("Mandatory course removals" in the Scheduling menu): `areas/mandatoryRemovals.jsx` and
`pages/mandatoryRemovals/MandatoryRemovalsPage.jsx`. Search, filters and page are kept in the URL (`?q=&advisor=&status=&from=&to=&page=`).
A request opens by clicking its row (or its Open button) at `/mandatory-removals/:id`, `pages/mandatoryRemovals/MandatoryRemovalDetailsPage.jsx` (REQ-068). Approve and Reject are in the page header while the request is pending; each opens `MandatoryRemovalDecisionDialog.jsx` (a `FormDialog`, UI_GUIDE recipe 4.4) that says what the decision does and asks for the response note (REQ-069).

## Course offerings: current implementation (REQ-022 / REQ-023 / USS-35)

| File | Responsibility |
| --- | --- |
| `server/src/models/Offering.js` | Course/Term references, instructor names, eligibility/publication, embedded teaching slots, unique course/term index and remaining-capacity virtual. See [schema.md](schema.md). |
| `server/src/config/constants.js` | Shared offering majors, slot types, days and `HH:mm` pattern, alongside the merged catalogue and term constants. |
| `server/src/middleware/offering.validation.js` | Required creation fields, existing-record ID format (one ID, or offering + slot IDs for REQ-026), the REQ-027 publication body (`isPublished`, a strict boolean), the REQ-025 edit bodies (`updateOfferingSchema`, `updateSlotSchema`, `addSlotSchema`), eligibility and slot validation; rejects client-supplied assignment/remaining counts. |
| `server/src/routes/offerings.routes.js` | Administrator-only authenticated GET list/detail, POST creation, DELETE offering/slot (REQ-026), PATCH publication (REQ-027), PATCH offering/slot and POST slot (REQ-025) routes, mounted at `/api/offerings`. |
| `server/src/controllers/offering.controller.js` | Returns the established creation, paginated-list, detail, delete (REQ-026), publication (REQ-027), update and add-slot (REQ-025) response envelopes. |
| `server/src/services/offering.service.js` | Resolves Course/Term, creates one offering with all slots and zero assignments, lists a selected term's offerings, loads populated details, deletes offerings and slots under the REQ-026 rules, publishes and unpublishes under the REQ-027 rule, updates an offering or one slot under the REQ-025 rules (`updateOffering`, `updateSlot`, `checkPickedSlotMove`, `addSlot`; reads `ScheduleTemplate` for the clash checks) and exports the publication guard used by scheduling services. |
| `server/src/models/Course.js`, `server/src/models/Term.js` | Persisted dependencies owned by catalogue and term requirements; offering creation performs no dependency writes. |
| `client/src/api/offerings.js` | Authenticated creation, selected-term list, detail, delete (REQ-026), publication (REQ-027) and update (REQ-025: `updateOffering`, `updateSlot`, `addSlot`) requests using the shared HTTP client. |
| `client/src/utils/offerings.js` | Blank Course/Term reference draft, dynamic rows, payload conversion, precise local validation and mapping of server paths/reference errors to fields. |
| `client/src/pages/OfferingsPage.jsx` | Administrator form with API-backed Course/Term dropdowns, retryable lookup states, returned offering/slot table, inline field errors and smooth scrolling/focus to the first affected field. |
| `client/src/pages/ViewOfferingsPage.jsx`, `client/src/components/OfferingDetails.jsx` | Administrator REQ-023 view: academic-term dropdown, paginated offering selection and complete persisted metadata/slot-capacity display. REQ-026 adds Delete offering and per-slot Delete buttons with a confirmation dialog that shows the server's refusal reason. REQ-027 adds a Publish / Unpublish button that updates the status chip in the details and in the list, and shows the server's refusal reason. REQ-025 adds an Edit offering button (instructors and eligible groups) and a per-slot Edit button; the slot dialog sends only the changed fields, and on a refusal the dialog stays open with the server's reason. An Add slot button opens the same dialog empty and sends every field. |
| `client/src/api/courses.js`, `client/src/api/terms.js` | Existing paginated catalogue and academic-term APIs used to populate the offering reference dropdowns. |
| `server/seeds/03-courses.seed.js`, `server/seeds/04-terms.seed.js` | Repeat-safe local catalogue and academic-term fixtures used by the offering workflow. |
| `client/src/App.jsx`, `client/src/layouts/navItems.js` | Administrator-only `/offerings` creation and `/offerings/view` read pages with separate navigation links. |
| `server/tests/offering.test.js`, `server/tests/req022-catalogue-dependency.test.js` | HTTP/service/model/dependency regressions, publication guard and supported teaching-group combinations. |
| `server/tests/offering-update.test.js` | REQ-025 offering and slot updates: access, validation, partial updates, capacity, type/group lock and template/room clash rules (no database). |
| `client/tests/offerings-edit.test.jsx` | REQ-025 Edit offering and Edit slot dialogs: sent values, local errors, Cancel, server refusals and the page notice. |
| `client/tests/offerings.test.jsx`, `client/tests/offerings-api.test.js` | Form/API/role/error/focus/scroll regression checks. |
| `client/tests/offerings-view.test.jsx`, `client/tests/offerings-view-api.test.js` | REQ-023 dropdown, pagination, detail, retry and stale-response interaction checks. |
| `server/tests/offering-atlas.live.js`, `server/tests/offering-browser-server.live.js`, `server/tests/offering-browser-readback.live.js` | Opt-in live persistence/browser fixtures and independent readback; use only with a configured test database and retain created records. |

### Offering API and frontend contract

`POST /api/offerings` requires a valid administrator bearer token. Required body fields
are `course`, `term`, `instructors`, `eligibleGroups`, `isPublished` and `slots`.
The first two fields are existing 24-character hexadecimal catalogue/term IDs, not
course codes or new dependency objects. The offering form loads existing records through
`GET /api/courses` and `GET /api/terms`, then submits the selected record IDs; administrators
do not need to copy or type identifiers manually. Course options display their code and name,
while term options display their academic year and season. Both dropdowns show loading and
retryable error states when their lookups are unavailable.
Catalogue list responses use `data: courses` plus `meta`;
term list responses use `data: terms` plus `meta`. Both are paginated.

Successful creation returns `201`, `{ "success": true, "data": { "offering": ... } }`.
The offering includes Course/Term IDs, instructors, eligible groups, publication status,
timestamps, and slot identifiers/counts. Every new slot has assigned count zero and
remaining capacity equal to its maximum. Errors use the shared
`{ "success": false, "message": "...", "details": [...] }` envelope, with `details`
present when supplied by validation. Expected statuses: `400` for invalid/missing input
or supplied server-owned counts; `401` for missing/invalid/revoked authentication; `403`
for a non-administrator; `404` for a missing Course or Term; `409` for a duplicate
course/term pair. Unknown fields are stripped by shared validation.

At least one instructor, eligible group and teaching slot is required. Lecture,
tutorial and lab combinations are optional; lab-only is valid. Exact field rules and
Invalid fields display inline messages;
local errors, server validation paths, missing references and duplicate reference
errors focus and center the first affected control after rendering. Unmapped request
errors appear in the feedback area. Failed requests preserve entered values; successful
creation resets the draft and displays the authoritative server record.

`GET /api/offerings?term=<Term ObjectId>&page=<positive integer>&limit=<1-100>` returns
the selected term's published and unpublished offerings using
`{ success: true, data: [...], meta: { page, limit, total, pages } }`. The term is
required; it is validated before querying, and an existing term with no offerings returns
an empty list. `GET /api/offerings/:offeringId` returns the selected populated Course and
Term records plus every persisted slot in `{ success: true, data: { offering } }`. Both
read routes require an administrator token. The view page gets terms through the existing
term API and displays `academicYear — season` in a dropdown, so administrators never type
identifiers to browse offerings.

REQ-026 adds two administrator-only deletes. `DELETE /api/offerings/:offeringId` removes
the offering with all its slots and returns `{ success: true, data: { offeringId } }`.
`DELETE /api/offerings/:offeringId/slots/:slotId` removes one slot and returns the updated
offering in `{ success: true, data: { offering } }`. Both refuse with 409 while any affected
slot has `assignedCount > 0`, and the slot delete refuses the offering's last slot with 400
("delete the whole offering instead"). The checks are repeated in the delete query itself, so
a student assigned meanwhile still blocks it (409, "reload and try again"). Both also refuse with
409 while a schedule template (draft or published) picked the offering or slot; the message names
the templates to fix first.

REQ-027 adds `PATCH /api/offerings/:offeringId/publication` (administrator only) with body
`{ "isPublished": true }` or `{ "isPublished": false }`; the value must be a real boolean
(the strings `"true"`/`"false"` give 400). It returns the updated populated offering in
`{ success: true, data: { offering } }`. Publishing is always allowed. Unpublishing is
refused with 409 while any slot has `assignedCount > 0`, because processed schedules use
that offering. The update query repeats the condition, so a student assigned meanwhile
still blocks it (409, "reload and try again"). Expected statuses: `400` invalid ID or body,
`401`/`403` authentication and role, `404` unknown offering, `409` students assigned.
Unpublishing is also refused with 409 while a schedule template (draft or published) picked the
offering, as for REQ-026; the message names the templates to fix first.

REQ-025 adds two administrator-only updates, both returning the updated populated offering in
`{ success: true, data: { offering } }`. `PATCH /api/offerings/:offeringId` takes `instructors`
and/or `eligibleGroups` (at least one; `course`, `term`, `isPublished` and `slots` give 400).
`PATCH /api/offerings/:offeringId/slots/:slotId` takes any of `type`, `groupNumber`, `day`,
`startTime`, `endTime`, `room` and `maxCapacity` (at least one; `assignedCount` and
`remainingCapacity` give 400) and changes only those fields. Start must stay before end after
merging with the saved times (400), and capacity can't go below the assigned students (409, also
repeated in the update query). A slot picked by a schedule template of the term keeps its type and
group number (409), and a new day, time or room must not clash with its templates' other sessions
or with a room used by another template-picked slot (409, except in opposite weeks A/B). Expected
statuses: `400` invalid ID or body, `401`/`403` authentication and role, `404` unknown offering or
slot, `409` capacity or clash. Full rules and known gaps: [schema.md](schema.md).

REQ-025 also adds `POST /api/offerings/:offeringId/slots` (administrator only). The body is one slot
with the creation fields (`type`, `groupNumber`, `day`, `startTime`, `endTime`, `room`,
`maxCapacity`; `assignedCount` and `remainingCapacity` give 400). It returns `201` with the updated
populated offering in `{ success: true, data: { offering } }`. The new slot starts with no assigned
students. An exact copy of an existing slot of the offering (same type, group, day, times and room)
is refused with 400 "Slots must be distinct", like creation and the slot edit refuse it. Expected
statuses: `400` invalid ID, body or duplicate, `401`/`403` authentication and role, `404` unknown
offering.

Scheduling has its own routes/services:
template options select only published offerings in the requested term, and seat assignment
atomically requires the offering to remain published. An unpublished offering stays visible
to an administrator but cannot be used for scheduling.

post-merge automated run passed 345 backend and 55 client cases plus build/lint; earlier
REQ-022 live database/browser checks establish creation persistence before the final
merge. Live checks were not rerun after that merge. Documentation-only changes do not
alter those recorded results. Run `npm --prefix server test`, `npm --prefix client test`,
`npm --prefix client run lint -- src` and `npm run build` to repeat the automated checks.

## Schedule assignments: current implementation (REQ-030)

The Coordinator assigns or reassigns normal students to a standard schedule group of a term. Model: `Schedule`
(see `docs/schema.md`, "Implemented Schedule contract"). Every endpoint below is Coordinator only.

| Endpoint                                                   | What it does                                                                                                       |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /api/schedule-assignments/terms`                      | Terms to assign students in.                                                                                       |
| `GET /api/schedule-assignments/cohort?term&major&semester` | The published groups (student count, seats left) and the eligible normal students with their current group.        |
| `POST /api/schedule-assignments/auto`                      | Places every eligible student without a schedule in the least-full group; reports who could not be placed and why. |
| `PUT /api/schedule-assignments/students/:studentId`        | Assigns or reassigns one student to a group (`{ term, groupNumber }`); 409 when a slot is full.                    |

| Path                                                                  | What it is                                                                                                  |
| --------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `server/src/models/Schedule.js`                                       | A normal student's schedule for one term.                                                                   |
| `server/src/routes/schedule-assignments.routes.js`                    | The URLs above, with role checks and Joi validation.                                                        |
| `server/src/controllers/scheduleAssignment.controller.js`             | Calls the service and sends `{ success: true, data }`.                                                      |
| `server/src/services/scheduleAssignment.service.js`                   | Eligibility, atomic seat taking and releasing, assign, reassign and auto-assign.                            |
| `server/src/services/scheduleSessions.service.js`                     | `getScheduleSessions(schedule)`: a schedule's sessions with day, time and room, for every schedule view.    |
| `server/seeds/05-normal-students-demo.seed.js`                        | 21 invented active normal students (66-30001 to 66-30021) so cohorts have people to assign.                 |
| `server/tests/schedule-assignments.test.js`, `schedule-model.test.js` | Tests for the endpoints, the seat rules and the model.                                                      |
| `client/src/api/scheduleAssignments.js`                               | The API calls.                                                                                              |
| `client/src/pages/scheduleAssignments/ScheduleAssignmentsPage.jsx`    | The Assign Students page (`/schedule-assignments`): groups, auto-assign and per-student assign or reassign. |

## Academic history and transcripts (REQ-054, REQ-055, REQ-056, REQ-061)

Advising students see their own history, advisors and coordinators any advising student's. `ref` is `me`, a Student `_id` or a student ID like `64-10001`.

| Endpoint                                                           | What it does                                                                                                                                     |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/academic-history/:ref`                                   | Completed (with grades), current and remaining courses, plus advisor, major, GPA, completed hours, current semester and attended years. REQ-054. |
| `GET /api/academic-history/:ref/transcript?academicYear=2025/2026` | Results of one year grouped by season, including first and second makeups. REQ-055.                                                              |
| `GET /api/academic-history/:ref/transcript/pdf?academicYear=...`   | The same transcript as a PDF. REQ-056.                                                                                                           |
| `GET /api/academic-history/:ref/mandatory-candidates` | Courses whose latest attempt is failed or unattended. Advisor and coordinator only. REQ-061. |

Files: `models/AcademicRecord.js`, `services/academicHistory.service.js` (rules and access), `services/transcriptPdf.service.js`, `controllers/academicHistory.controller.js`, `routes/academic-history.routes.js`, `seeds/05-academic-records.seed.js`, `client/src/pages/academicHistory/`, `client/src/api/academicHistory.js`, `client/src/pages/academicHistory/MandatoryCandidates.jsx`, `seeds/06-unattended-records.seed.js`.

Rules: remaining courses = core and huma courses of the student's major that are not passed or in progress (electives are chosen by the student, so they are not listed). A course failed and then passed in a makeup counts as completed.
How to test: `npm run seed`, log in as `ahmed.hassan@student.guc.edu.eg` -> Academic History -> pick a year -> Download PDF. Then log in as `advisor1@guc.edu.eg` -> Advising Students -> View.

## Graduation plans (REQ-103 to REQ-109, REQ-113)

An advisor puts the remaining courses of an advising student in the student's **next 3 terms**: the next Winter, the next Spring and the next Summer, one year in total (confirmed with the PM; it matches REQ-107, 108 and 113). The advisor chooses the term of each course; the server only checks the choice. The plan is saved as a draft only its creator sees (REQ-106), and it may be unfinished: every remaining course must have a term only when the plan is submitted (REQ-107). A plan can be submitted with or without a saved draft. Any advisor may plan for any advising student (REQ-053). Advisors only: 401 without login, 403 for any other role.

The plan starts from the **Go to graduation plan** button on the Advising Student details page (`/graduation-plans/new?studentId=<student ID>`, advisors only), which skips the Student ID step. The route also works by its URL, with the Student ID step. There is no sidebar item.

One advisor has at most one draft and one submitted plan per student. An **accepted** plan of any advisor closes the student: nobody can create or submit a plan for them. Another advisor's draft or submitted plan does not block you.

**Exit exams (REQ-108, 109):** an advisor requests an exit exam for one failed remaining course from the Advising Student details page (a reason is required), and the Coordinator approves or rejects it, with a response note, on the "Exit exam requests" page; an approved exit exam is the one a plan can use to leave that course out (REQ-103, 107).

**Plan decision (REQ-113):** the Coordinator accepts or rejects a submitted plan, with a response note, from the graduation plan details page; accepting is final, and rejecting sends the plan back to a private draft for the advisor who made it, with the note shown on the plan page.

| Endpoint | Request body | What it does |
| --- | --- | --- |
| `GET /api/graduation-plans/terms/:studentId` | - | The next 3 terms `{ success, data: { terms: [{ season, semester, limit }] } }`, each with its credit-hour limit. |
| `GET /api/graduation-plans/exit-exam/:studentId` | - | The latest APPROVED exit exam `{ _id, courseCode, reason, decidedAt, responseNote }` or `null`, in `data.exitExam`. |
| `GET /api/graduation-plans/draft/:studentId` | - | The plan to show for the student, in `data.plan` (`_id`, `status`, `terms`, `exitExamRequest`, `history`, `updatedAt`), or `null`. In order: an ACCEPTED plan (its owner gets it; any other advisor gets their own draft or submitted plan marked `acceptedElsewhere: true`, or, with neither, only `{ _id, status: 'accepted', terms: [], hidden: true }`), then the caller's own draft, then the caller's own submitted plan. Never another advisor's draft or submitted plan. |
| `POST /api/graduation-plan-drafts` | `{ studentId, terms: [{ season, semester, courseCodes: [...] }], coveredByExitExam? }`: 0 to 3 terms, at least 1 course in each term sent | Creates the draft (REQ-103, 106) and answers 201 `{ success, data: plan }`. |
| `PATCH /api/graduation-plan-updates/:id` | `{ terms: [...], coveredByExitExam? }`: 0 to 3 terms | Replaces the terms of a draft you created and adds the history entry "Plan updated" (REQ-104). Answers 200 `{ success, data: plan, meta: { changed } }`; `changed` is false when the same courses are in the same terms (nothing is written). |
| `DELETE /api/graduation-plan-deletes/:id` | - | Deletes a draft you created (REQ-105) and answers 200 `{ success, data: { deleted: true } }`. |
| `POST /api/graduation-plan-submits` | `{ studentId, terms: [...], coveredByExitExam? }`, the same body as creating | Submits the plan on the screen (REQ-107), with or without a saved draft, and answers 200 `{ success, data: plan }`. The terms are checked with `requireComplete: true`. Your draft for the student, if any, becomes the submitted plan with these terms (one atomic update filtered by status draft); otherwise the submitted plan is created. History entry "Plan submitted". Nothing is created or changed when a check fails. No notification (REQ-120). |
| `POST /api/exit-exam-requests` | `{ studentId, courseCode, reason }` | Any advisor requests an exit exam for ONE failed remaining course of an advising student (REQ-108) and gets 201 `{ success, data: request }`: status `pending`, first history entry. 400 when the course is not a failed remaining course (the student may have other failed courses); 409 when the student already has an approved exit exam (any advisor) or this advisor already has a pending request for the student. No notification (REQ-120). |
| `GET /api/exit-exam-reviews?status&page&limit` | - | Coordinator only (REQ-109): the requests, pending first and then the decided ones, newest first inside each group, with the student, the advisor and who decided. `status` filters one group. |
| `PATCH /api/exit-exam-reviews/:id` | `{ decision, responseNote }`: `decision` is `approved` or `rejected`; the note is required for both | Coordinator only (REQ-109): decides a pending request, saves `decidedBy`, `decidedAt`, `responseNote` and appends a history entry. 404 unknown request; 409 already decided, or an approval when the student already has an approved exit exam (a rejection is always allowed). |
| `PATCH /api/graduation-plan-decisions/:id` | `{ decision, responseNote }`: `decision` is `accepted` or `rejected`; the note is required for both | Coordinator only (REQ-113): accepts a SUBMITTED plan (status `accepted`) or rejects it (status back to `draft`, still owned by its advisor, terms and exit exam link kept). Saves `decidedBy`, `decidedAt`, `responseNote` and appends a history entry; a rejection entry has status `draft` and the Coordinator in `by`. 404 unknown plan; 409 when the plan is not submitted, or an acceptance when the student already has an accepted plan. The advisor sees the rejection note on the plan page. |

`studentId` is a student ID such as `64-10001` or a Student `_id`. `season` is `Winter`, `Spring` or `Summer` and `semester` is a whole number of at least 1 (there is no last semester: a student may plan semesters 11, 12 and more). Each course is sent once; `order` and `creditHours` are never sent: the server works them out and drops empty terms.

Rules (`graduationPlanRules.js`; every problem is listed in one 400 message "Cannot save the plan: ...; ..."):

- the terms are the next 3 after the one the student is in now. This year's Summer comes first only when the student is in Spring now. "Now" is the season of the latest academic term (`findLatestTerm`);
- a course must be a remaining course of the student (REQ-054) and placed only once; a term can appear only once;
- a course goes only in a season it is offered in (`Course.offeringSeasons`);
- a prerequisite that is still remaining must be placed in an EARLIER term (a prerequisite already passed or being taken is fine);
- the credit hours of a Winter or Spring term may not pass the allowance of its semester (`allowedCreditHours`, REQ-059; lower on probation, GPA 3.7 or higher). A Summer holds 12 hours, whatever the semester. Each plan term also gets its own extra hours: the largest `hoursAboveAllowance` among the student's APPROVED extra-hours requests for that same academic term whose settlement is paid or deferred to the next installment (a pending, rejected or awaiting-payment-choice request adds nothing). A plan term names its academic term by walking forward from the latest term, and counts only when a Term document exists for it;
- an approved exit exam is linked to the plan (`exitExamRequest`) only when the advisor marks its course as covered (`coveredByExitExam: true`) AND that course is a FAILED remaining course that is not placed in any term (`exitExamCovers`). Otherwise `exitExamRequest` is `null`, whatever the client sends;
- completeness (`requireComplete`: every remaining course in a term, except the course of a linked exit exam) is not checked when saving a draft; submitting (REQ-107) checks it. When submitting, the exit exam is linked only if `coveredByExitExam` is true and the course is a failed remaining course left out of the terms; otherwise every course must be placed.

| Status | When |
| --- | --- |
| 400 | The body is invalid ("Validation failed" with the field details, including a malformed plan id); the student has no declared major; POST: the student has no remaining courses; any rule above is broken. |
| 403 | The user is not an advisor, or the student is not an advising student. |
| 404 | The student does not exist. PATCH and DELETE: the plan does not exist, or another advisor created it (a draft is private, so the answer is the same). |
| 409 | POST (create): you already have a draft or a submitted plan for this student (a draft also when two requests arrive at the same moment: unique index), or any advisor has an accepted plan. POST (submit): you already submitted a plan for the student, or any advisor has an accepted plan, or your draft was submitted a moment ago. PATCH and DELETE: the plan is no longer a draft. |

After a submit the page shows the submitted plan, read-only: no Create, Save, Update, Delete or Submit button. For an accepted plan it shows the same, and another advisor sees only a message that the student already has an accepted plan.

How to test: run `npm run seed` (it skips the graduation plan demo), then, from the `server` folder (the seeds read `server/.env`), `node seeds/14-graduation-plan-demo.seed.js`. Log in as `advisor1@guc.edu.eg`, open Advising Students, pick a student and press Go to graduation plan (or open `/graduation-plans/new?studentId=67-10001`); the table at the top of the seed lists every scenario. Seed 14 adds core CSEN scenario courses and a Winter 2027/2028 term, so remove it after the demo with `node seeds/14-graduation-plan-demo.seed.js --cleanup`. Students past semester 10: `node seeds/17-graduation-plan-late-semesters.seed.js --season=Spring` (or `Summer`, `Winter`), removed with `--cleanup`. Per-term extra hours: `node seeds/18-graduation-plan-extra-hours.seed.js` (students 67-30001 to 67-30004), removed with `--cleanup`.

| Path | What it is |
| --- | --- |
| `server/src/models/GraduationPlan.js` | The plan: student, advisor, status, terms (`order`, `season`, `semester`, `courseCodes`, `creditHours`), linked exit exam, history; one draft and one submitted plan per advisor and student (partial unique indexes; a second submit at the same moment gets 409). |
| `server/src/models/ExitExamRequest.js` | The exit exam request: REQ-108 creates it, REQ-109 decides it. REQ-103 and REQ-107 read an approved one. |
| `server/src/routes/graduation-plans.routes.js` | The three reads above (terms, exit exam, draft). |
| `server/src/routes/graduation-plan-drafts.routes.js` | `POST` (create) and the Joi term schema shared with the update route. |
| `server/src/routes/graduation-plan-updates.routes.js` | `PATCH` (update a draft). |
| `server/src/routes/graduation-plan-deletes.routes.js` | `DELETE` (delete a draft). |
| `server/src/routes/graduation-plan-submits.routes.js` | `POST` (submit a plan; reuses the create body schema from the drafts route). |
| `server/src/routes/exit-exam-requests.routes.js`, `exit-exam-reviews.routes.js`, `graduation-plan-decisions.routes.js` | REQ-108 (`POST`), REQ-109 (`GET` list, `PATCH` decide), REQ-113 (`PATCH` decide a plan), with their controllers `exitExamRequest`, `exitExamReview`, `graduationPlanDecision` and services of the same names. |
| `server/src/controllers/graduationPlan.controller.js`, `graduationPlanSave.controller.js`, `graduationPlanUpdate.controller.js`, `graduationPlanDelete.controller.js`, `graduationPlanSubmit.controller.js` | Call the service and send `{ success: true, data }`. |
| `server/src/services/graduationPlan.service.js` | The reads, the terms and their limits (`plannedTermsFor`), the extra hours of each term (`academicTermsOf`), exit exam, and the messages that close a student (`blockedMessage`). Exports `PLAN_SEASONS`, `SUMMER_MAX_HOURS`. |
| `server/src/services/graduationPlanSave.service.js`, `graduationPlanUpdate.service.js`, `graduationPlanDelete.service.js`, `graduationPlanSubmit.service.js` | `createGraduationPlan`, `updateGraduationPlan`, `deleteGraduationPlan`, `submitGraduationPlan`: access, remaining courses, rules, saving. |
| `server/src/services/graduationPlanRules.js` | Pure: `remainingTerms` (the next 3 terms), `checkPlanTerms` (seasons, prerequisites, hours, completeness) and `exitExamCovers`. |
| `server/seeds/14-graduation-plan-demo.seed.js` | Opt-in demo (skipped by `npm run seed`): the 67-1 students built from the catalogue in the database, the scenario courses, exit exam requests (approved, pending for the Coordinator, rejected; at most one approved per student) and extra hours, and `--cleanup`. Every run resets the plans and exit exam requests of these students to the table. |
| `server/seeds/17-graduation-plan-late-semesters.seed.js` | Demo students in semesters 10 and 11 (`--season` sets the latest term), and `--cleanup`. |
| `server/seeds/18-graduation-plan-extra-hours.seed.js`, `server/seeds/planExtraHours.js` | Opt-in demo of per-term extra hours (students 67-30001 to 67-30004) and its helper (stand-in Term documents, extra-hours requests), with `--cleanup`. |
| `server/tests/graduation-plan-rules.test.js` | The rules, pure. |
| `server/tests/graduation-plan-create.test.js`, `graduation-plan-update.test.js`, `graduation-plan-delete.test.js`, `graduation-plan-submit.test.js`, `graduation-plans.routes.test.js` | Every endpoint: access, validation, every error code, exit exam, extra hours, accepted and submitted plans. |
| `server/tests/graduation-plan-model.test.js`, `graduation-plan-services.test.js`, `graduation-plan-seed.test.js`, `helpers/graduationPlan.fixtures.js` | The model, the service helpers, the demo seed on both catalogues, shared fixtures. |
| `client/src/api/graduationPlans.js`, `client/src/api/graduationPlanDelete.js` | The calls above. |
| `client/src/pages/graduationPlans/NewGraduationPlanPage.jsx` | The page (`/graduation-plans/new`; `?studentId=` skips the Student ID step and loads that student, `?student=` only fills the ID): remaining courses with a term select each, hours per term, the exit exam, server problems; opens and updates the saved draft; "Submit plan" (with a confirmation) next to "Save as draft" and on the draft card; shows a submitted or accepted plan read-only; an empty state with "Create plan" when there is no plan. |
| `client/src/pages/graduationPlans/DeleteDraftButton.jsx` | Delete draft, with a confirmation. |
| `client/src/pages/advisingStudents/AdvisingStudentDetailsPage.jsx` | Has the advisor-only "Go to graduation plan" button. |
| `client/src/layouts/trail.js`, `client/src/layouts/AppLayout.jsx` | The breadcrumb can take the trail of the page the user came from (navigation state `trail` and `label`), so the plan page shows "Advising Students > Details > Graduation plan" and Back returns to the student. |
| `client/src/areas/graduationPlans.jsx` | Registers the route for advisors. It has no sidebar item. |
| `client/src/pages/advisingStudents/RequestExitExamDialog.jsx` | The advisor's "Request exit exam" dialog on the Advising Student details page (REQ-108): one failed remaining course and a required reason. |
| `client/src/pages/exitExamReviews/`, `client/src/areas/exitExamReviews.jsx`, `client/src/api/exitExamReviews.js` | The Coordinator's "Exit exam requests" page (REQ-109): list with a status filter, and a dialog to approve or reject with a note (sidebar, group Students). |
| `client/src/pages/graduationPlans/DecideGraduationPlanDialog.jsx`, `client/src/utils/planRejection.js` | The Coordinator's Accept and Reject dialog, opened from the graduation plan details page (REQ-113), and the rejection note the advisor sees on a draft that was sent back. |
| `server/tests/exit-exam-requests.test.js`, `exit-exam-request.service.test.js`, `exit-exam-reviews.test.js`, `exit-exam-review.service.test.js`, `client/tests/exitExamRequest.test.jsx`, `exitExamReviews.test.jsx` | REQ-108 and REQ-109. |
| `client/tests/graduationPlanCreate.test.jsx`, `graduationPlanUpdate.test.jsx`, `graduationPlanDelete.test.jsx`, `graduationPlanSubmit.test.jsx`, `graduationPlanFromStudent.test.jsx`, `graduationPlanView.test.jsx`, `helpers/graduationPlanPage.jsx` | The page. |

## Graduation plans list (REQ-110, REQ-111, REQ-112)

Advisors and the Coordinator see submitted and accepted graduation plans with their status. An Advisor sees only the plans they created; the Coordinator sees every one. A draft never shows here (it stays on its advisor's plan page, REQ-106), so a plan the Coordinator rejects (REQ-113, back to draft) leaves the list. 401 without login, 403 for any other role. Sidebar: **Graduation plans** (group Students). Advisors get a **Create graduation plan** button there that opens `/graduation-plans/new` (REQ-103) at its Student ID step; Back returns to the list.

The Coordinator can also search by student ID, advisor name or GUC email (REQ-112) and filter by status, Advisor and a submission date range (REQ-111). An Advisor gets only the Status filter; the server ignores their `advisor`, `q`, `submittedFrom` and `submittedTo`.

| Endpoint | What it does |
| --- | --- |
| `GET /api/graduation-reviews` | `?page=`, `?limit=`, `?status=submitted\|accepted`; Coordinator only: `?advisor=<user id>`, `?submittedFrom=` and `?submittedTo=` (ISO dates, inclusive; 400 when the end is before the start) and `?q=` (at most 100 characters, matched literally, case-insensitive). Answers `{ success, data: { items, meta } }`, newest change first; `status=draft` answers an empty list. |
| `GET /api/graduation-reviews/advisors` | `{ success, data: { items: [{ _id, fullName, email }] } }`: the advisors with a submitted or accepted plan, by name, for the Advisor filter. Coordinator only (403 otherwise). |
| `GET /api/graduation-reviews/:id` | `{ success, data: { plan } }` with the student, the advisor, the terms and the history (who and when). 404 for a draft, for another advisor's plan, or for an unknown id. |

How to test: `npm run seed`, then, from the `server` folder (the seed reads `server/.env`), `node seeds/20-graduationReview-demo.seed.js` (opt-in; students 67-50001 to 67-50004: submitted, accepted and draft for advisor1, submitted for advisor2). Log in as `coordinator@guc.edu.eg` (sees three plans), `advisor1@guc.edu.eg` (two plans; the draft is hidden) and `advisor2@guc.edu.eg` (one plan). The plans were submitted 3, 20 and 60 days ago (67-50001, 67-50002, 67-50004), so as the Coordinator a submission range from 10 days ago shows one plan and from 30 days ago two; the Advisor filter splits advisor1 (two) from advisor2 (one); searching `67-50004`, `Omar` or `advisor2@guc` finds Tarek Badr's plan. Remove it with `node seeds/20-graduationReview-demo.seed.js --cleanup`.

| Path | What it is |
| --- | --- |
| `server/src/routes/graduation-reviews.routes.js` | The list, the advisors and the details reads; Joi for the query and the id. |
| `server/src/controllers/graduationReview.controller.js`, `server/src/services/graduationReview.service.js` | `listGraduationReviews` (filters and search), `listReviewAdvisors`, `getGraduationReview`: drafts excluded, advisor limited to their own plans. |
| `server/seeds/20-graduationReview-demo.seed.js` | Opt-in demo above, with `--cleanup`; its plans pass `checkPlanTerms` and have different submission dates. |
| `server/tests/graduationReview.routes.test.js`, `graduationReview.service.test.js`, `graduationReview.seed.test.js`, `graduationReview.filters.test.js`, `graduationReview.filters.routes.test.js` | Access, drafts hidden, filters and search, validation, 404s, the seed. |
| `client/src/api/graduationReviews.js`, `client/src/areas/graduationReviews.jsx`, `client/src/pages/graduationReviews/` | The list (search, status, Advisor and submission date range) and the details page (terms, history). |
| `client/tests/graduationReviews.test.jsx` | Both pages: list, no Draft filter, search, filters, date range warning, details, error with retry. |

## Wallet: current implementation (REQ-089)
An advising student views their own wallet balance and transaction history (refund credits and payment debits).
Models: `Wallet` and `WalletTransaction` (see `docs/schema.md`, "Implemented Wallet contract"). Advising students only.

| Endpoint | What it does |
|---|---|
| `GET /api/wallets` | The logged-in advising student's `balance` and `transactions`, newest first. Balance 0 and an empty list when the student has no wallet. 401 without login, 403 for any other role. |

| Path | What it is |
|---|---|
| `server/src/config/constants.js` | `WALLET_TRANSACTION_TYPES` (`credit`, `debit`) and `WALLET_TRANSACTION_TYPE_VALUES`. |
| `server/src/models/Wallet.js` | One wallet per student with its balance. |
| `server/src/models/WalletTransaction.js` | One refund credit or payment debit with its amount, description, resulting balance and optional related request. |
| `server/src/routes/wallets.routes.js` | The URL above, with authentication and the advising-student role check. |
| `server/src/controllers/wallet.controller.js` | Calls the service with the logged-in user and sends `{ success: true, data }`. |
| `server/src/services/wallet.service.js` | Finds the student's wallet and history; never creates a wallet when reading. |
| `server/seeds/06-wallets.seed.js` | Demo wallets for 3 advising students; resulting balances are calculated, not typed. Safe to run twice. |
| `client/src/api/wallets.js` | The API call. |
| `client/src/pages/wallet/WalletPage.jsx` | The My wallet page (`/wallet`): balance card and transaction table, amounts in EGP. |

## Extra hours: student settlement, current implementation (REQ-088, REQ-090 to REQ-094, REQ-097, REQ-102)
**REQ-088 (view a Coordinator-approved extra-hours request).** Covered by Eslam's REQ-095 student view, with no separate
code. An advising student opens **Finance → My extra-hours requests** and sets **Decision** to **Approved**
(`/my-extra-hours-requests?status=approved`). Opening a row shows the request's courses, credit hours, rate per hour,
cost per course and total. Agreed with Eslam to keep one entry point for students.

**REQ-097 (payment and deferred-charge history).** An advising student views their own `FinancialRecord`s: one per
payment attempt, deferred charge or reversal, each with its settlement option and status, and the term and course codes of
the request it settles. Reads `FinancialRecord` and, through `populate`, `ExtraHoursRequest` (Eslam's model) and `Term`;
writes nothing.

**REQ-090 (choose how to settle) and REQ-092 (confirm the next installment).** An advising student opens **Finance ->
Settle extra hours**, sees their approved requests and opens one. They choose **Pay now** or **Add to my next installment**
and save; the request stays `awaiting_payment_choice` (the student can still change the choice) until an option is
confirmed. Paying now is REQ-091. Confirming the next installment (REQ-092) runs in one transaction: it creates a
`deferred` `FinancialRecord` (`option next_installment`, `method` empty, `amount` = the request's `totalCost`,
`deferredChargeRef` `DEF-` + 12 characters, `installment` from schema.md decision 22) and moves the request to
`deferred_to_next_installment` with a history entry. Then it recomputes the workflow status (`settlement.rule.js`) and sends
`payment.deferred` to the student. The wallet is never touched. A deferred request no longer blocks processing the term's
schedule (Eslam's `extraHoursProcessingBlockers`), which is what "activates" the hours; no extra field is stored.

**REQ-091 (pay now).** With **Pay now** saved, the settlement page shows the amount and the wallet balance and offers
**Pay from wallet** and **Pay with card** (each behind a `ConfirmDialog`). The wallet pays only when the balance covers
the whole amount (no split payments); in one transaction (schema.md decision 15) it debits the wallet, adds a debit
`WalletTransaction` and a `paid` `FinancialRecord` (`method wallet`, `transactionRef` `WAL-` + 12 characters) and marks the
request `paid` with a history entry. A card payment opens Stripe Checkout (sandbox, schema.md decision 24); Stripe sends
the student back to `/extra-hours-settlement/:id?payment=done&session_id=...` (or `?payment=cancelled`), the page calls
the confirm endpoint, and the server asks Stripe whether that session was paid before it records the payment the same way
(`method gateway`, `transactionRef` = Stripe's `pi_...`). After a payment: `recomputeWorkflowState` and `payment.paid` to
the student. A `paid` request no longer blocks processing the term's schedule, which applies the hours.

**REQ-093 (retry a failed or cancelled card payment).** Before leaving for Stripe the page keeps the session id in
`sessionStorage`. When Stripe sends the student back with `?payment=cancelled` (Back at once, or after a declined card),
the page calls the cancel endpoint: the server closes the session at Stripe (it can no longer be paid) and records a
`failed` `FinancialRecord` with Stripe's reason in `failureReason`, or a `cancelled` one. The request stays
`awaiting_payment_choice` (schema.md decision 24) and nothing is sent; in the same transaction the attempt is added to
the request's `history` (`failed` or `cancelled`, with a note), so Eslam's REQ-095 history shows it. A request settled
meanwhile (another tab) gets no attempt. The Pay now card then shows the last attempt (why, and that nothing was
charged) and **Retry card payment**, which opens a new Checkout session; the wallet and the next installment stay
available. The attempts are listed in Payment history (REQ-097) with the reason in Details. A card payment that was
charged but cannot settle the request (settled another way meanwhile, no longer approved, or an amount or currency
other than the approved `totalCost` in EGP) is still recorded as `paid`, the request is not changed, and the reply is
409 with `details: { cardCharged: true, transactionRef }`; the page shows that message as it is (never "not
recorded"), and the student asks for a refund.

**REQ-094 (payment receipt or deferred-payment confirmation).** A `paid` `FinancialRecord` has a **payment receipt**
(payment method, transaction reference, amount paid, paid on); a `deferred` one has a **deferred-payment
confirmation** (installment and its due date, amount due, deferred-charge reference, confirmation date), which is
never labelled a receipt: its page and PDF both say it is not a payment receipt. Both also show the student, the term
and the courses. Failed and cancelled card attempts have no document; a refunded payment keeps its receipt and a cancelled deferred charge its confirmation (REQ-102). The
student opens one from the settled card of the settlement page (**View receipt** / **View confirmation**) or from its
row in Payment history, sees it at `/extra-hours-payments/:recordId` and downloads it as a PDF (`receiptPdf.service.js`,
pdfkit, dates in Cairo time). Read-only: nothing is written.

**REQ-102 (cancel paid or deferred extra hours, option two chosen by the PM; schema.md decision 25).** On the settled
card of a `paid` or `deferred_to_next_installment` request, the advising student clicks **Request cancellation** and
writes a reason (`CancellationSection.jsx`). That creates a `pending` `CancellationRequest`; only one may wait per
request, the student may **Withdraw** it (confirmed) and may ask again after a rejection or a withdrawal. The
Coordinators get `reversal.requested`. The Coordinator or Administrator opens **Finance -> Extra-hours cancellations**
(`/extra-hours-refunds`), filters by request status or searches by student ID, opens a request and either
**approves** it (optional note) or **rejects** it (note required). There is no refund without a student request.
Approving runs in one transaction: the request is claimed (`pending` -> `approved`), then a refund credits the wallet
(created if missing) with a credit `WalletTransaction`, the `paid` `FinancialRecord` becomes `refunded` with its
`reversal` (`by`, `at`, the student's `reason`, `walletTransaction`) and the request's settlement becomes `refunded`
with a history entry (reason and staff note); a deferred charge does the same without the wallet (record and settlement
`cancelled`). Only a `paid` record with no reversal is refunded, so it can never be refunded twice, and any failure rolls
the approval back. The request then holds no hours (`ACTIVE` in `extraHours.service.js`, `isActiveRequest` in
`bachelorTerm.js`, `creditHourBlockers` in `advisingCourses.service.js`), and its courses leave the term's advising
schedule while it is a draft or ready for review (their seats are given back and the student's pending slot-change
requests for them are closed); a processed schedule is left as it is. Then `recomputeWorkflowState` runs and the student
gets `payment.refunded` or `payment.deferralCancelled` with the staff note. Rejecting changes nothing else and sends
`reversal.rejected` with the note. The student sees the request and its outcome on the settlement page, the reversal in
Payment history (Details) and on the receipt or confirmation and its PDF.

| Endpoint | What it does |
|---|---|
| `GET /api/my-extra-hours/requests?page=&limit=` | REQ-090: the logged-in student's approved extra-hours requests, newest first: `{ items, meta }`. Each item: `id`, `term`, `courses` (`courseCode`, `courseName` from the catalogue or `null`, `hours`, `isRepeat`, `rate`, `subtotal`), `totalHours`, `totalCost`, `decidedAt`, `responseNote`, `settlement` (`status`, `option`, `method`), `canChooseOption`, `canConfirmDeferral`, `canPay` (REQ-091). 400 for a bad `page` or `limit`, 401 without login, 403 for any other role, 404 without a student profile. |
| `GET /api/my-extra-hours/requests/:id` | REQ-090, 092: one approved request of the student, as above, plus `nextInstallment` (`{ label, dueDate }` while the choice is open, else `null`) and `record` (the record that settled it, a deferred charge or a payment: `id`, `status`, `method`, `amount`, `paidAt`, `deferredChargeRef`, `transactionRef`, `installment`, `createdAt`; else `null`) and `payment` (REQ-091, 093: `{ walletBalance, cardAvailable, lastAttempt }`, where `lastAttempt` is the newest failed or cancelled card payment `{ status, reason, at }` or `null`, while "Pay now" is saved and the request awaits payment, else `null`). 400 for a bad id, 404 when it is not this student's approved request. |
| `PUT /api/my-extra-hours/requests/:id/option` | REQ-090: body `{ option }`, `pay_now` or `next_installment`. Saves the choice and replies like `GET /requests/:id`. 400 for a bad option, 404 as above, 409 when the request is no longer awaiting a choice. |
| `POST /api/my-extra-hours/requests/:id/defer` | REQ-092: empty body. Confirms the next installment (see above) and replies like `GET /requests/:id`. 409 when "Next installment" is not the saved choice, when it was already deferred, or when the request changed meanwhile. |
| `POST /api/my-extra-hours/requests/:id/pay/wallet` | REQ-091: empty body. Pays the whole `totalCost` from the wallet (see above) and replies like `GET /requests/:id`. 409 when "Pay now" is not the saved choice, when the request is no longer awaiting payment, when the wallet balance is lower than the amount (the message gives both), or when the request changed meanwhile. |
| `POST /api/my-extra-hours/requests/:id/pay/card` | REQ-091: empty body. Opens a Stripe Checkout session for `totalCost` in EGP and replies `{ checkoutUrl, sessionId }`; nothing is saved yet (a retry, REQ-093, is simply a new session). 409 as for the wallet, 503 when card payment is not set up (no test key), 502 when Stripe refuses or cannot be reached (the reason is logged on the server). |
| `POST /api/my-extra-hours/requests/:id/pay/card/cancel` | REQ-093: body `{ sessionId }` (`cs_test_...`). The student came back from Stripe without paying: closes the session at Stripe, then, in one transaction, records a `failed` (with `failureReason`) or `cancelled` `FinancialRecord` and adds it to the request's `history`, and replies like `GET /requests/:id`; the request stays awaiting payment. A request that is no longer awaiting payment gets no attempt. When Stripe says the session was paid after all, the payment is recorded instead (as confirm). Recording the same session again adds nothing. 400 for a bad `sessionId`, 404 for a session of another request or student. |
| `POST /api/my-extra-hours/requests/:id/pay/card/confirm` | REQ-091: body `{ sessionId }` (`cs_test_...`). Asks Stripe about the session; when it is paid and belongs to this student and request, records the payment and replies like `GET /requests/:id`. Confirming the same payment again records nothing. 400 for a bad `sessionId`, 404 for a session of another request or student, 409 when the card payment was not completed or was declined (with Stripe's reason; nothing is saved), or when the charged payment cannot settle the request: settled another way meanwhile, no longer approved, or an amount or currency other than the approved total (the card payment is still recorded, the reply has `details: { cardCharged: true, transactionRef }` and tells the student to ask for a refund). |
| `GET /api/my-extra-hours/history?page=&limit=` | The logged-in student's `FinancialRecord`s, newest first: `{ items, meta }`. Each item: `createdAt`, `option`, `method`, `amount`, `status`, `transactionRef`, `deferredChargeRef`, `installment` (or `null`), `paidAt`, `failureReason` (REQ-093, or `null`), `reversal` (`at`, `reason`, or `null`) and `request` (`_id`, `courseCodes`, `courses` (`courseCode`, `courseName` or `null`), `term`, or `null`). 400 for a bad `page` or `limit`, 401 without login, 403 for any other role, 404 without a student profile. |
| `GET /api/my-extra-hours/records/:id` | REQ-094: the payment receipt or deferred-payment confirmation of one of the student's records: `{ id, kind ('payment_receipt' or 'deferred_payment_confirmation'), title, status, option, amount, student { fullName, studentId }, request { id, term, courses [{ courseCode, courseName (or null), hours, isRepeat, subtotal }], totalHours } (or `null`), payment { method, transactionRef, paidAt } (receipt only), deferral { deferredChargeRef, installment { label, dueDate }, amountDue, confirmedAt } (confirmation only) }`. 400 for a bad id; 404 for another student's record or one without a document (failed, cancelled, refunded). |
| `POST /api/my-extra-hours/requests/:id/cancellation` | REQ-102, the advising student: body `{ reason }` (1 to 500 characters, required). Asks to cancel a `paid` or deferred request: 201 and replies like `GET /requests/:id`, which now also gives `cancellation` (the newest request: `id`, `status`, `reason`, `createdAt`, `decidedAt`, `decisionNote`, or `null`) and `canRequestCancellation`. 409 when it is not paid or deferred, already reversed, or a request already waits; 404 for another student's or an unapproved request. |
| `POST /api/my-extra-hours/requests/:id/cancellation/withdraw` | REQ-102: empty body. Withdraws the student's pending cancellation request and replies like `GET /requests/:id`. 409 when none is pending (decided meanwhile). |
| `GET /api/extra-hours-reversals?page=&limit=&status=&studentId=` | REQ-102, Coordinator and Administrator: the cancellation requests, newest first: `{ items, meta }`. Each item: `id`, `status`, `reason`, `createdAt`, `decidedAt`, `student` (`fullName`, `studentId`), `term`, `courseCodes`, `totalHours`, `totalCost`, `settlement`, `action` (`refund` or `cancel_charge` while the settlement can be reversed, else `null`). `status` is `pending`, `approved`, `rejected` or `withdrawn`; `studentId` matches the start of a student ID. 400 for a bad filter, 401, 403 for other roles. |
| `GET /api/extra-hours-reversals/:id` | REQ-102: one cancellation request: `reason`, `status`, `decidedBy` (name), `decidedAt`, `decisionNote`, `history`, `student`, `request` (term, courses with `courseCode` and `courseName` from the catalogue or `null`, totals, settlement), `record` (with `reversal` once approved), `schedule` (`status`, `applied`, `courses` of the request in it), `action` and `canDecide`. 404 for an unknown id. |
| `POST /api/extra-hours-reversals/:id/approve` | REQ-102: body `{ note? }` (at most 500 characters). Approves and refunds or cancels the charge (see above), then replies like `GET /:id` plus `removedCourses`. 409 when the request is no longer pending, or the settlement was already reversed, is not paid or deferred, or changed meanwhile (nothing is saved); 404 for an unknown id. |
| `POST /api/extra-hours-reversals/:id/reject` | REQ-102: body `{ note }` (1 to 500 characters, required). Rejects and replies like `GET /:id`; nothing else changes. 409 when it is no longer pending. |
| `GET /api/my-extra-hours/records/:id/pdf` | REQ-094: the same document as a PDF download (`receipt-<transactionRef>.pdf` or `deferred-payment-confirmation-<deferredChargeRef>.pdf`). Errors as above, in JSON. |

| Path | What it is |
|---|---|
| `server/src/models/FinancialRecord.js` | One payment attempt, deferred charge or reversal (REQ-097, written by 091, 092, 093 and 102). References are unique when set. |
| `server/src/routes/my-extra-hours.routes.js` | The URLs above; authentication and the advising-student role check apply to all of them (`router.use`), plus Joi validation. |
| `server/src/middleware/myExtraHours.validation.js` | Joi schemas for `page` and `limit`, the request id and the settlement option. |
| `server/src/controllers/myExtraHours.controller.js` | Reads the input and the logged-in user, calls the service and sends `{ success: true, data }`. |
| `server/src/services/settlement.service.js` | REQ-090, 092: lists and shows the student's approved requests, saves the choice, confirms the deferral (one transaction), `nextInstallment()` (schema.md decision 22). Gives `canPay` and, while the student can pay, the wallet balance, whether card payment is set up (REQ-091) and the last failed or cancelled card payment (REQ-093). |
| `server/src/services/payment.service.js` | REQ-091: pay from the wallet (one transaction, decision 15), start a card payment, confirm a card payment Stripe reports as paid; REQ-093: record a card payment left unpaid as failed or cancelled. |
| `server/src/services/stripeGateway.js` | REQ-091: the only file that talks to Stripe: creates a Checkout session (EGP, Link hidden, 30-minute lifetime) reads a session back (paid or not, payment id, decline reason) and closes an unpaid one (REQ-093). Logs Stripe's reason when it refuses. |
| `server/src/config/env.js`, `server/.env.example` | REQ-091: the optional `STRIPE_SECRET_KEY` (empty in `.env.example`; the real test key goes only in `server/.env`) and `isStripeConfigured()`, true only for a test key. |
| `server/src/services/workflowRules/settlement.rule.js` | "Awaiting Payment Choice" / "Student payment choice" while an approved request waits; "Deferred to Next Installment" / "Awaiting settlement (next installment)" after a deferral while the term's advising schedule is a draft or not started; once it is Ready for Student Review or Processed the rule steps aside so the schedule, slot-change and ready-to-process statuses show. Priority 50. |
| `server/tests/my-extra-hours-settlement.test.js` | Login, roles, a bad id, another student's request (404), list and details, the fixed installment dates (the `Term` model is never read, even when the next term is missing), saving the choice, refusing a settled request, the deferral transaction with workflow and notification, deferring before choosing or twice, rollback when the request changed meanwhile. |
| `server/tests/settlement-rule.test.js` | The two statuses of the settlement rule, and when it steps aside. |
| `server/tests/my-extra-hours-payment.test.js` | REQ-091: login, roles, 404; the pay options on the details page (wallet balance, card set up, a live key refused); the wallet transaction (conditional debit, records, history, workflow, notification), a balance too low, paying before choosing or twice, rollback; opening Stripe Checkout; confirming a paid session, another student's or request's session, a declined or unfinished one, confirming twice, a payment that arrives after the request was settled; REQ-093: a declined card recorded as failed with its reason, leaving as cancelled under the session id, an expired session not closed again, a session paid after all, recording once, another request's session, a bad session id, the last attempt on the details page; the attempt added to the request's history without changing its settlement, no attempt for a request settled meanwhile; a charged payment kept (with `details.cardCharged`) when the request was settled, is no longer approved, or the amount or currency differs. |
| `server/tests/stripe-gateway.test.js` | REQ-091: what is sent to Stripe (EGP in piastres, Link hidden, never `payment_method_types`, no student details), no key or a live key refused, a refusal logged, a paid or declined session read back, an unknown session; closing an unpaid session, one Stripe will not close, an unknown one. |
| `server/tests/extra-hours-settlement-seed.test.js` | Seed 15's wallet refund for Mariam: added once with the right `balanceAfter`, a missing wallet created, an unknown student skipped; Tarek's declined card payment: the record and its history entry, added once, skipped without the approved request. |
| `server/tests/settlement-activation.test.js` | REQ-092 "activates immediately": runs Eslam's real `extraHoursProcessingBlockers` and `creditHourBlockers` on in-memory requests; a request awaiting the choice blocks processing, a deferred one does not and its hours count in the limit. |
| `server/src/services/myExtraHours.service.js` | Finds the student's records, newest first, with the request's term and course codes in the same query. A reversal shows only when and why. REQ-094: builds the receipt or confirmation of one own `paid` or `deferred` record. |
| `server/src/services/receiptPdf.service.js` | REQ-094: renders the receipt or confirmation as an A4 PDF (pdfkit) and names the file; a confirmation carries a "not a payment receipt" notice. REQ-102: a refunded or cancelled one starts with a notice giving the date and reason. |
| `server/src/models/CancellationRequest.js` | REQ-102: the student's request to cancel paid or deferred extra hours (schema.md, "CancellationRequest"). |
| `server/src/services/settlementReversal.service.js` | REQ-102: the student asks and withdraws; the Coordinator and Administrator list, open, approve (claim, then the reversal in one transaction: wallet credit, record and request statuses, schedule removal with seats and slot changes) and reject; then the workflow and the notifications. |
| `server/src/routes/extra-hours-reversals.routes.js`, `server/src/controllers/extraHoursReversal.controller.js`, `server/src/middleware/extraHoursReversal.validation.js` | REQ-102: the four staff URLs above (Coordinator and Administrator only) and their Joi schemas (filters, id, optional approve note, required reject note). The student's two URLs are in `my-extra-hours.routes.js` (`cancellationSchema`). |
| `server/tests/extra-hours-reversals.test.js` | REQ-102: asking (one pending at a time, only paid or deferred, the reason, the Coordinators told), withdrawing, roles (Administrator allowed, no direct refund), the list and its filters, the details, approving (the claim, the refund transaction, the deferred charge without the wallet, seats and slot changes, a processed schedule left alone, races and rollbacks, failures after the save), rejecting with a note. |
| `server/tests/refund-schedule-seed.test.js` | Seed 19: one schedule per demo student with the table's status and courses on the lecture slot, safe to run twice, an offering created when missing, a missing student or term skipped. |
| `server/tests/my-extra-hours.test.js` | Login, roles, no student profile, own records newest first with paging meta, the reply fields, the populate, what a reversal shows, the empty page, bad `page` or `limit`. |
| `server/tests/my-extra-hours-receipt.test.js` | REQ-094: login, roles, bad id, no student profile, a receipt with method and reference, a confirmation with installment, amount due and confirmation date (never titled a receipt), only own paid or deferred records, 404, a deleted request, both PDF downloads and their file names, a PDF error in JSON, rendering both kinds. |
| `server/seeds/15-extra-hours-settlement-demo.seed.js` | Creates no requests. Adds the `FinancialRecord` for Eslam's two settled demos (seed 11): Ziad Emad paid EGP 3,000 from his wallet (with the wallet refund and payment rows) and Kareem Tamer's EGP 2,400 deferred to the Spring 2027 installment. Amounts are the request's `totalCost`. For trying REQ-091 it adds an EGP 2,000 refund to Mariam Khaled's wallet (EGP 800 -> 2,800), enough for her EGP 2,400 HUMA 201 request once a Coordinator approves it; Tarek Wael's approved request keeps an empty wallet and is paid by card. For REQ-093 it adds one declined card payment (`failed`, "Your card was declined.", `pi_SEED_DECLINED_0001`) to Tarek's request, with its history entry: it shows in Payment history at once and as the last attempt with **Retry card payment** once he saves "Pay now", without a Stripe key. Safe to run twice. |
| `client/src/api/myExtraHours.js` | The API calls (history, list, details, choose, defer, pay from wallet, start and confirm a card payment, record an unfinished one; REQ-094: get a receipt or confirmation and download its PDF). |
| `client/src/areas/myExtraHours.jsx` | Routes `/extra-hours-settlement`, `/extra-hours-settlement/:id` , `/extra-hours-payments` and `/extra-hours-payments/:recordId` (REQ-094), and the "Settle extra hours" and "Payment history" links in the Finance group. |
| `client/src/pages/myExtraHours/ApprovedExtraHoursPage.jsx` | Settle extra hours (list recipe): term, courses, extra hours, total cost, approved on, the saved choice and the settlement status. |
| `client/src/pages/myExtraHours/SettlementPage.jsx` | One request (request and decision recipe): stepper, approved courses with rate and subtotal, the choice and Save choice, the next installment card with Confirm deferral (`ConfirmDialog`), and the settled card with a link to Payment history: a deferred charge ("not a payment receipt", installment and amount due) or a payment (method, transaction reference, amount paid, paid on). With "Pay now" saved, the Pay now card (REQ-091): amount and wallet balance, Pay from wallet (disabled with a warning when the balance is too low) and Pay with card (disabled when card payment is not set up), each behind a `ConfirmDialog`; on the return from Stripe it confirms the payment once, or records the unfinished one and says why nothing was charged (REQ-093); the last failed or cancelled attempt shows with Retry card payment. REQ-094: the settled card links to **View receipt** or **View confirmation**. |
| `client/src/pages/myExtraHours/checkoutRedirect.js` | REQ-091: sends the browser to Stripe's page; REQ-093: keeps the session id in `sessionStorage` (guarded) for the return. Its own file so tests can replace it. |
| `client/tests/myExtraHoursSettlement.test.jsx` | Both pages: the list, empty and error states with retry, courses and totals, saving a choice, server errors, the confirm dialog and its Cancel, the deferred state, a paid request shown as a payment; REQ-091: the Pay now card, paying from the wallet after a confirmation, a balance too low, card payment not set up, going to Stripe and its error, confirming on return, a payment not recorded, a cancelled card payment; REQ-093: a declined card recorded on return with its reason, leaving as cancelled, paid after all, an error, retrying from the last attempt, a card charged after the request was settled (never "not recorded"), the failure reason in Payment history. |
| `client/tests/myExtraHoursReceipt.test.jsx` | REQ-094: a receipt with method and reference, a confirmation never called a receipt, downloading and a failed download, an error with retry, the links in Payment history (none for a failed attempt) and on the settled card. |
| `client/src/pages/myExtraHours/PaymentHistoryPage.jsx` | Payment history (recipe 4.1): date and time, term, courses, settlement option, status, method, amount, reference and installment or reversal details; REQ-094: **View receipt** on a paid row, **View confirmation** on a deferred one. |
| `client/src/pages/myExtraHours/ReceiptPage.jsx` | REQ-094 (recipe 4.2, details): the payment receipt or deferred-payment confirmation, the courses, a link back to the request and **Download PDF**; a confirmation shows "This is not a payment receipt". |
| `client/src/components/CourseCells.jsx` | `CourseCell`: a course as its code with the catalogue name under it (`TwoLines`), used in the course table of every financial details page: the settlement page and the receipt (student), the extra-hours request, financial record and cancellation request details (staff). Lists (Settle extra hours, Payment history, the staff lists) show the codes only, to keep their rows one line tall. The receipt PDF prints "code name", shortened to fit its column. |
| `client/src/api/extraHoursReversals.js` | REQ-102: list, details, approve and reject; `client/src/api/myExtraHours.js` has the student's request and withdraw. |
| `client/src/pages/myExtraHours/CancellationSection.jsx` | REQ-102: under the settled card, **Request cancellation** (a `FormDialog` that says what approving does and requires the reason), the pending request with **Withdraw** (`ConfirmDialog`), a rejection with the staff note. |
| `client/src/pages/extraHoursReversals/ReversalsPage.jsx` | REQ-102 (recipe 4.1, list): **Extra-hours cancellations**, with student ID search and a request status filter; a row opens the request. |
| `client/src/pages/extraHoursReversals/ReversalDetailsPage.jsx` | REQ-102 (recipe 4.4): the student's reason, the extra hours, the payment or deferred charge, the advising schedule and the history, with **Reject** and **Approve and refund** / **Approve and remove charge**; afterwards the decision (who, when, note). |
| `client/src/pages/extraHoursReversals/CancellationDecisionDialog.jsx` | REQ-102: the `FormDialog` for both decisions: approving says what happens (money, hours, schedule, cannot be undone) with an optional note; rejecting requires the note. |
| `client/tests/extraHoursReversals.test.jsx` | REQ-102: the list, error and empty states, approving with the reloaded result, approving without a note, rejecting only with a note, a deferred charge with a processed schedule, a server refusal, a decided request, not found, Cancel; the student asking, withdrawing and seeing a rejection; the refunded receipt and Payment history links. |
| `client/src/pages/myExtraHours/format.js` | Money (`EGP 2,800.00`), dates (`14 Oct 2026`), date and time, term, settlement option and payment method labels. |
| `client/src/ui/statusTone.js` | `deferred` added to the warning tones for `FINANCIAL_RECORD_STATUS.DEFERRED` (agreed with Khalid). |

## Students list, search, filter and details (REQ-006, REQ-007, REQ-008, REQ-009)

A coordinator or administrator sees every GUC student (normal and advising) with their current scheduling workflow
status. The list only reads `Student.workflowStatus` and `Student.blockingStep`; services set them when workflow actions
happen. A student with no stored status shows `Not Started` (advising) or nothing (normal). Search (REQ-007) and filters
(REQ-008) are optional query params on the same endpoint; they combine with each other and with pagination (AND).

| Endpoint                       | What it does                                                                                                                                                                                                                                                                                                                        |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/students?page&limit` | Paginated students (`limit` 1-100, default 20), newest update first: student ID, full name, GUC email, student type, major, semester, standing, advisor, workflow status, blocking step, active flag and last update. `meta: { page, limit, total, pages }`. 400 for invalid page/limit, 401 without login, 403 for any other role. |
| `GET /api/students?q&studentType&advisor&major&currentSemester&academicStanding&workflowStatus&blockingStep&accountStatus` | Same list, searched and filtered. `q` (max 100, empty = no search) matches student ID, full name or GUC email, case-insensitive. Filters: `studentType`, `advisor` (User `_id`), `major`, `currentSemester` (1-12), `academicStanding`, `workflowStatus` (`Not Started` also matches advising students with no stored status), `blockingStep` (one of `BLOCKING_STEPS`, or `none` = no blocking step), `accountStatus` (`active`/`inactive`). `meta.total` counts the filtered set. 400 for any invalid value. |
| `GET /api/students/:id` | One student's details (REQ-009): the list row fields plus faculty, GPA, completed hours, advising reasons, group number and creation date. Never the password hash or reset fields. 400 for a malformed id, 401 without login, 403 for any other role, 404 when the student is missing or its user is not a student. |

| Path                                           | What it is                                                                                                                        |
| ---------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/config/constants.js`               | `NORMAL_WORKFLOW_STATUSES`, `ADVISING_WORKFLOW_STATUSES` and their `*_VALUES` arrays, plus `WORKFLOW_STATUS_VALUES` (all 15); `ACCOUNT_STATUSES` (REQ-008). |
| `server/src/models/Student.js`                 | `blockingStep` added next to `workflowStatus`.                                                                                    |
| `server/src/middleware/student.validation.js`  | `listStudentsQuery`: the Joi schema for `page`, `limit`, `q` and the filters.                                                     |
| `server/src/utils/escapeRegex.js`              | `escapeRegex`: makes the search text match literally (REQ-007).                                                                   |
| `server/src/routes/students.routes.js`         | The URL above, with authentication, the coordinator/administrator role check and query validation.                                |
| `server/src/controllers/student.controller.js` | Calls the service and sends `{ success: true, data, meta }`.                                                                      |
| `server/src/services/student.service.js`       | `listStudents` (one query with `user` and `advisor` populated, plus a count) and `toStudentRow`, which picks the returned fields. |
| `client/src/api/students.js`                   | `getStudents(params)`: the API call; empty params are not sent. `getStudent(id)`: one student's details (REQ-009).                |
| `client/src/pages/students/StudentsPage.jsx`   | The Students page (`/students`): search box, filter dropdowns, blocking step, table and pagination. Search, filters and page are kept in the URL; clicking a row opens the student's details. |
| `client/src/pages/students/StudentDetailsPage.jsx` | One student's details (`/students/:id`, REQ-009) on the UI kit details recipe; the layout's Back goes to `/students`. Advising students also show the probation counter and the warning email (REQ-118). |

## Logging in while developing

Run `npm run seed` once (see the README). It creates one administrator (`admin@guc.edu.eg`), one coordinator
(`coordinator@guc.edu.eg`), five advisors (`advisor1@guc.edu.eg` to `advisor5@guc.edu.eg`), ten advising students and
two normal students (emails like `ahmed.hassan@student.guc.edu.eg`). All use the password set in `SEED_PASSWORD`
(default `Password123!`). Sign in as the role you are building for.

## Swap destinations: current implementation (REQ-034)
A normal student sees the other groups of a term they could swap their whole schedule with, and each group's weekly
timetable. A group is listed when it is a published template of the same term whose set of course codes is exactly the
same as the student's own group (no extra, no missing course). The student's own group is not listed; groups of another
major or semester with the identical course set are listed. Both of these points are provisional until the PO confirms
them and live in one function, `isEligibleDestination` in `swapDestination.service.js`. View only: requesting a swap is
REQ-035, and nothing is written to the database (it reads `Schedule`, `ScheduleTemplate`, `Offering` and `Term`).
No other student's name, id or group size is returned: groups are compared, not students. Every endpoint below is for
normal students only.

| Endpoint | What it does |
|---|---|
| `GET /api/swap-destinations/terms` | The terms in which the student has a standard schedule, with their group number. |
| `GET /api/swap-destinations?term` | The student's own group and every eligible destination group, each with its course codes and full weekly sessions. |

| Path | What it is |
|---|---|
| `server/src/routes/swap-destinations.routes.js` | The URLs above, with the role check and Joi validation. |
| `server/src/middleware/swapDestination.validation.js` | The Joi schema for the `term` query. |
| `server/src/controllers/swapDestination.controller.js` | Calls the service and sends `{ success: true, data }`. |
| `server/src/services/swapDestination.service.js` | Finds the student's group, compares course-code sets and builds each group's sessions (one query per collection), reusing `loadOfferings`, `findSlot` and `templatePicks` from `scheduleSessions.service.js`. |
| `client/src/api/swapDestinations.js` | The API calls. |
| `client/src/pages/swapDestinations/SwapDestinationsPage.jsx` | The Swap Destinations page (`/swap-destinations`): term choice, the student's group and the eligible groups. |
| `client/src/components/WeeklySchedule.jsx` | The shared weekly timetable, used here for every group. Two every-other-week sessions at the same time (week A and week B) share one box, and on wide screens the rows line up by time across the days. |

## Eligible courses: current implementation (REQ-070)
An advisor or coordinator sees the courses an advising student can take in a term. A course is listed when its offering is
published in the term and: the student has not completed it (a
failed course passed in a makeup counts as completed) and is not taking it now; the student has passed every
prerequisite (a failed or current prerequisite does not count; codes are compared ignoring case); the course belongs to
the student's major (`Course.majors` holds the catalogue code, CS -> `CSEN`, `MAJOR_TO_CATALOGUE`; humanities list both);
and the term's season is in the course's `offeringSeasons`. Courses of any semester are listed, later ones too. A course that passes these rules is listed even if it is a mandatory candidate
(a failed or unattended course, REQ-061): PM decision. Any advisor or coordinator can read any advising student (the
student lookup is the one REQ-061 uses). Read only: nothing is written, so there is no transaction, notification or workflow change.
The semester progression is information only (`recommendedSemester` and `recommendedSemesters` are returned, not
used as a filter); the PO has not defined a progression rule. The list is computed in memory and paged with
`parsePage` and `buildMeta`.

| Endpoint | What it does |
|---|---|
| `GET /api/eligible-courses/students/:studentId?termId&page&limit` | The eligible courses of one advising student (`:studentId` looks like 64-10001). `termId` is optional: without it the term open for advising is used. Replies `{ student, term, items, meta }`; each item has the course fields, `instructors` and `slots` with `remainingCapacity`. |

| Path | What it is |
|---|---|
| `server/src/routes/eligible-courses.routes.js` | The URL above, with `authenticate`, the advisor/coordinator role check and Joi validation of the params and query. |
| `server/src/controllers/eligibleCourses.controller.js` | Calls the service and sends `{ success: true, data }`. |
| `server/src/services/eligibleCourses.service.js` | `getEligibleCourses` (role check, term lookup, one query for records and one for offerings) and the pure `computeEligibleCourses`, reusing `findViewableStudent` and `buildAcademicHistory`. |
| `client/src/api/eligibleCourses.js` | `getEligibleCourses(studentId, params)`: the API call; empty params are not sent. |
| `client/src/components/draft/EligibleCoursesPanel.jsx` | The stand-alone "Eligible courses" card (all course fields, loading, empty, error with retry, paging). Not mounted in the draft editor any more: the editor shows the eligible courses, with an Add button, in the one course list of `DraftCoursesPanel.jsx`. |
| `server/seeds/14-eligible-courses-demo.seed.js` | Students 64-14001 to 64-14007 (advisor1): completed, unmet prerequisite, unpublished, mandatory, current and not-offered cases give an empty list; 64-14007 has every case and exactly CSEN 958 and CSEN 959 eligible in Spring 2026/2027. |
| `server/seeds/16-mandatory-removals-demo.seed.js` | Three removal requests for Winter 2026/2027 from two advisors on different days: Mariam Khaled's failed course (pending), her CSEN 802 (rejected), Tarek Wael's CSEN 801 (approved). |
| `server/tests/eligible-courses.test.js`, `eligible-courses-seed.test.js`, `client/tests/eligibleCoursesPanel.test.jsx` | The tests for the rules, roles, paging, seed and panel. |

## Pending-work dashboard and schedule activity history (REQ-122 to REQ-126)

Owner: Omar Elhousseiny. Both areas only read workflow data: `workflowStatus` and `blockingStep` are derived by `recomputeWorkflowState` and never written here.

| Method / endpoint | Roles | What it does |
| --- | --- | --- |
| `GET /api/dashboard/pending-work` | Coordinator | Totals, and counts grouped by student type (with each workflow status), request type (awaiting action and completed) and Advisor (advising students; `advisorId: null` is "Unassigned"). REQ-122. |
| `GET /api/dashboard/pending-work/students?studentType&workflowStatus&blockingStep&requestType&advisor&page&limit` | Coordinator | Every student with workflow status, blocking step, Advisor and requests; `blockingStep=none` = not blocked, `advisor=none` = advising students without an Advisor. Replies `{ items, meta }`. REQ-122. |
| `GET /api/schedule-activity?student&action&from&to&q&page&limit` | Coordinator, administrator | The processing and reopening history, newest first. `student` is a Student id or GUC student ID (adds `data.student`); `action` is `processed` or `reopened`; `from`/`to` are ISO date-times (`to` before `from` is 400); `q` (up to 100 characters, blank ignored) matches the student ID, staff name or staff GUC email, case-insensitive. REQ-123, REQ-124, REQ-125. |
| `GET /api/schedule-activity/export?student&action&from&to&q` | Coordinator, administrator | The same filtered history as a CSV download (`schedule-activity-YYYY-MM-DD.csv`), newest first, at most 5000 rows; `page`/`limit` are rejected (400). Columns: date and time (Cairo), student ID, student name, action, version, staff name, staff email, staff role, reason. REQ-126. |

Request types on the dashboard: group swaps (open, completed), slot-change requests, mandatory-course removals, extra-hours decisions and settlements; graduation plans and exit exams are counted automatically once their models exist.

| Path | What it is |
| --- | --- |
| `server/src/models/ScheduleActivity.js` | The append-only log (see `schema.md`). |
| `server/src/services/scheduleActivity.service.js` | `recordScheduleActivity()` (called by processing, REQ-081, and reopening, REQ-082, after saving), the list with search, and the CSV export. |
| `server/src/utils/csvExport.js` | The shared CSV helper (`toCsv`, `sendCsv`): BOM, CRLF, quoting and formula-injection guard. Reused by REQ-127. |
| `server/src/services/dashboard.service.js` | The pending-work summary and students list. |
| `server/src/routes/schedule-activity.routes.js`, `dashboard.routes.js` | URLs, role checks and Joi validation. |
| `server/seeds/18-schedule-activity-demo.seed.js` | Demo history for up to 3 advising schedules, matching each one's status: processed, reopened and processed again for a processed schedule; processed then reopened for a draft. Runs after seed 15, which creates the schedules. |
| `client/src/pages/dashboard/` | `PendingWorkPage.jsx` (`/pending-work`) and `PendingWorkWidget.jsx` (Coordinator home widget). |
| `client/src/pages/scheduleActivity/ScheduleActivityPage.jsx` | `/schedule-activity`; `?student=<id>` shows one student's history, opened from the "View schedule history" button on an advising student's details (`StudentDetailsPage.jsx`, `/students/:id`). |
| `client/src/areas/pendingWork.jsx`, `scheduleActivity.jsx` | Routes, sidebar links and the home widget. |
| `server/tests/dashboard.test.js`, `schedule-activity.test.js`, `csvExport.test.js`, `client/tests/pendingWork.test.jsx`, `scheduleActivity.test.jsx` | Tests. |

## Student exit-exam responses: current implementation (REQ-115)

An advising student views their own exit-exam requests and the Coordinator's decision (`ExitExamRequest`, see `docs/schema.md`). Advising students only (`401` without login, `403` for any other role); own requests only, returning `404` for other students' requests or unknown IDs. Demo data: `server/seeds/18-exitExam-demo.seed.js`.

| Endpoint | What it does |
| --- | --- |
| `GET /api/my-exit-exam-requests?status&page&limit` | Lists the logged-in advising student's own exit-exam requests, optionally filtered by `status`, paginated (`page`, `limit`). Advising students only; own requests only. |
| `GET /api/my-exit-exam-requests/:id` | Returns one exit-exam request belonging to the logged-in advising student (including status and decision history). Advising students only; own requests only (`404` for others). |

| Path | What it is |
| --- | --- |
| `server/src/routes/my-exit-exam-requests.routes.js` | Mounted at `/api/my-exit-exam-requests` (`GET /` and `GET /:id`), with authentication and advising-student role checks. |
| `server/src/controllers/myExitExam.controller.js` | Calls the service and sends `{ success: true, data }` (and `meta` on the paginated list). |
| `server/src/services/myExitExam.service.js` | Queries `ExitExamRequest` scoped to the logged-in advising student; answers `404` for requests belonging to other students. |
| `server/seeds/18-exitExam-demo.seed.js` | Demo exit-exam requests for REQ-115. |
| `client/src/api/myExitExam.js` | API calls for listing and viewing the student's exit-exam requests. |
| `client/src/areas/myExitExams.jsx` | Registers the client routes and sidebar navigation entry for advising students. |
| `client/src/pages/myExitExams/` | Advising student exit-exam list and details screens. |

## Student's accepted graduation plan (REQ-114)

Owner: Abdulrahman Mohamed. An advising student views their own graduation plan once the Coordinator has accepted it (REQ-113). A draft or a submitted plan is never returned. Advising students only (`401` without login, `403` for any other role). Read-only. Sidebar: **My graduation plan** (group Students).

| Endpoint | What it does |
| --- | --- |
| `GET /api/my-graduation-plan` | `{ success, data: { plan } }`: the logged-in advising student's accepted plan (advisor, submitted and accepted dates, the Coordinator who accepted it and their note, the exit-exam course if any, and the terms in order with courses and hours). `plan` is `null` until the Coordinator accepts one. The history and other internal fields are not sent. |

How to test: from the `server` folder, `node seeds/20-graduationReview-demo.seed.js`, then log in as `hossam.ezz@student.guc.edu.eg` (accepted plan). `laila.sami@student.guc.edu.eg` (submitted) and `nour.fathy@student.guc.edu.eg` (draft) see the empty state.

| Path | What it is |
| --- | --- |
| `server/src/routes/my-graduation-plan.routes.js` | Mounted at `/api/my-graduation-plan`, with authentication and the advising-student role check. |
| `server/src/controllers/myGraduationPlan.controller.js` | Calls the service and sends `{ success: true, data: { plan } }`. |
| `server/src/services/myGraduationPlan.service.js` | Finds the student's accepted plan and shapes what the student sees (`presentMyPlan`). |
| `client/src/api/myGraduationPlan.js` | The API call. |
| `client/src/areas/myGraduationPlan.jsx` | Route `/my-graduation-plan` and the sidebar link for advising students. |
| `client/src/pages/myGraduationPlan/` | `MyGraduationPlanPage.jsx`: the plan details and its terms. |
| `server/tests/my-graduation-plan.test.js`, `client/tests/myGraduationPlan.test.jsx` | Tests. |

## Financial records (REQ-098 to REQ-101, REQ-127)

Owner: Omar Elhousseiny. Read-only: `FinancialRecord` rows are written by the settlement flow (see `schema.md`). The relevant date is `reversal.at` for refunded or cancelled records, `paidAt` for paid ones, otherwise `createdAt`; it is defined once (`RELEVANT_DATE` in the service, with `relevantDateOf` as its tested JS twin for the details page) and used for the date filter and the order (newest first).

| Method / endpoint | Roles | What it does |
| --- | --- | --- |
| `GET /api/financial-records?q&option&status&from&to&page&limit` | Coordinator, administrator | Extra-hours financial records: student, request (`code` = last 8 hex characters of its id, upper case, and `totalHours`), amount, option, method, status, `reference` / `referenceType` (`transaction`, `deferred_charge` or `null`), relevant date. `q` (up to 100 characters) matches the GUC student ID, the request ID (full id, or a 4 to 24 hex fragment at its end), the transaction reference or the deferred-charge reference; `option` is `pay_now` or `next_installment`; `status` is a financial record status; `from`/`to` are ISO date-times on the relevant date (`to` before `from` is 400). Replies `{ items, meta }`. REQ-098, REQ-099, REQ-100. |
| `GET /api/financial-records/export?q&option&status&from&to` | Coordinator, administrator | CSV download (`toCsv`/`sendCsv` from `utils/csvExport.js`) of every record matching the list filters (same stages as the list, newest first, no paging; `page`/`limit` are 400), at most `EXPORT_ROW_LIMIT` (5000) rows. File `financial-records-YYYY-MM-DD.csv`; columns Date (relevant date, Cairo), Student ID, Student name, Request ID (short code), Amount (EGP), Settlement option, Method, Status, Reference type, Reference. REQ-127. |
| `GET /api/financial-records/:id` | Coordinator, administrator | One record's details: amounts, references, dates, installment, reversal (with the staff user), student, request (code, hours, cost, decision, settlement status, courses with `courseName` from the catalogue or `null`, term) and `otherAttempts` (the request's other records, newest first). Invalid id 400, unknown id 404. Replies `{ record }`. REQ-101. |

| Path | What it is |
| --- | --- |
| `server/src/routes/financial-records.routes.js` | URL, role check and Joi validation (unknown query keys are 400). |
| `server/src/controllers/financialRecord.controller.js` | Calls the service and sends `{ success: true, data }`. |
| `server/src/services/financialRecord.service.js` | `buildFinancialRecordStages` (filters, relevant date, sort) shared by the list (`$facet` page and total) and the export (`$limit`), then one batched lookup each for students and requests; `getFinancialRecord` for the details. |
| `server/tests/financial-records.test.js` | Tests. |

## Notifications and the probation warning: current implementation (REQ-117, REQ-118, REQ-119)

**Notifications (REQ-117, 119).** Every event in `NOTIFICATION_EVENTS` has an `audience`; `notifyEvent` drops a named
recipient whose role is not in it. Students hear only about their own requests: callers pass the request's student
(`notifyStudent` for requests that store a Student id). Advisors hear when a student is assigned to them and when an
assigned student submits or withdraws a slot-change request. The notifications page (`/notifications`) is on the UI kit:
All/Unread in the URL (`?show=unread&page=2`), and an **Open** button per notification that goes to the request's page
for the viewer's role (`utils/notificationLinks.js`, keyed by `Notification.event`); opening marks it as read.

**Probation warning (REQ-118).** See `docs/schema.md`, decision 26.

| Method and path | Who | What it does |
| --- | --- | --- |
| `POST /api/terms/:termId/standings` | Administrator, Coordinator | Counts every active advising student's standing for this Winter or Spring term once and emails the warnings that are due. Replies `{ term: { id, label }, recorded, onProbation, reset, alreadyRecorded, warned: [{ studentId, email }], failed: [...] }`. 400 for a bad id or a Summer term, 404 for an unknown term, 409 for a term not started yet. A failed email is in `failed`, not an error; recording again retries it. |
| `npm run jobs:run` | (command) | Runs the jobs once and prints their outcomes, including `probationWarnings` (who was emailed for the latest ended semester). Exits non-zero when a job failed. |

| Path | What it is |
| --- | --- |
| `server/src/services/probationStanding.service.js` | The counter rule (`nextStanding`, `needsWarning`), the email (`warningEmail`), `recordSemesterStanding`, `recordStandingsForTerm`, `latestEndedSemester`. |
| `server/src/jobs/probationWarning.job.js` | The hourly job: the latest ended semester. `jobs/index.js` runs each job on its own, so one failure does not stop the others. |
| `server/src/utils/sendEmail.js` | Sends as `APP_NAME` (Wovn). |
| `server/seeds/probationStart.js`, `server/seeds/10-probation-streaks.seed.js` | Starting counters: students on probation start at 1, Tarek Wael (good standing) at 1 to show the reset. |
| `client/src/pages/terms/TermStandingsSection.jsx` | "Record standings" on a term's details, with confirmation and the result. |
| `client/src/utils/notificationLinks.js` | Event key -> page for the Open button. |
| `client/src/pages/advisors/AdvisorManagementPage.jsx` | `/advisor-management` on the UI kit (replaces `components/AdvisorManagementPanel.jsx`); unassigning and removing an advisor are confirmed. |
| `server/tests/notify-event.test.js`, `probation-standing.service.test.js`, `term-standings.test.js`, `probation-warning.job.test.js`, `probation-seed.test.js`, `send-email.test.js` | Server tests. |
| `client/tests/notificationsPage.test.jsx`, `termStandings.test.jsx`, `advisorManagement.test.jsx`, `students.test.jsx` | Client tests. |

## Final exam schedule (Sprint 3)

Owner: Omar Elhousseiny. The Coordinator generates one final exam timetable per term from the counted enrolments, moves exams
by hand, and publishes it; students then see their own exams. Rules, fields and the API: `docs/schema.md`, "Implemented exam
schedule contract". No notification, calendar sync or workflow rule.

| Method / endpoint | Roles | What it does |
| --- | --- | --- |
| `GET /api/exam-schedules?term=` | Coordinator, administrator | The term, the suggested settings (`defaults`) and the saved timetable (or `null`), with `stale` when enrolments changed since it was generated. |
| `POST /api/exam-schedules/generate` | Coordinator | Builds the timetable and creates or replaces the term's draft (409 when published). |
| `PATCH /api/exam-schedules/:id/exams/:examId` | Coordinator | Moves (and optionally locks) one exam of a draft; the summary is recomputed. |
| `POST /api/exam-schedules/:id/publish`, `/unpublish` | Coordinator | Publish (clashes need `acceptClashes: true`) or take it back to a draft. |
| `GET /api/exam-schedules/:id/conflicts?type&page&limit` | Coordinator, administrator | Students with a clash, two exams on one day, or exams on consecutive days, with the exams involved. |
| `GET /api/exam-schedules/:id/conflicts/export?type` | Coordinator, administrator | CSV of the conflict report, every kind (or one with `type`): one row per student and kind with the exams involved (`exam-conflicts-<year>-<season>.csv`). |
| `GET /api/exam-schedules/:id/export` | Coordinator, administrator | CSV download (`exam-schedule-<year>-<season>.csv`). |
| `GET /api/my-exams?term=` | Normal and advising students | The student's own exams once the timetable is published. |

| Path | What it is |
| --- | --- |
| `server/src/config/examSchedule.js` | The feature's constants (statuses, weekdays, default periods, limits, penalties). To be moved into `constants.js` by the Scrum Master. |
| `server/src/models/ExamSchedule.js` | One timetable per term (see `schema.md`). |
| `server/src/services/examTimetable/solver.js` | The pure timetabling solver (DSatur start, late-acceptance hill climbing, seeded, deterministic) and `evaluate()`. |
| `server/src/services/examTimetable/enrolments.js` | Who sits which exam: the only database reads of enrolments (`buildTermEnrolments`, `countedOfferingIdsOf`). |
| `server/src/services/examTimetable/examWindow.js` | Usable days, slots and the default window (pure). |
| `server/src/services/examTimetable/present.js` | The reply shape and the CSV columns (pure). |
| `server/src/services/examSchedule.service.js`, `myExams.service.js` | The Coordinator actions and the student view. |
| `server/src/controllers/examSchedule.controller.js`, `myExams.controller.js` | Call the services and send `{ success: true, data }` (CSV for the export). |
| `server/src/routes/exam-schedules.routes.js`, `my-exams.routes.js` | URLs, role checks and Joi validation. |
| `server/tests/examSolver.test.js`, `examSchedule.test.js`, `myExams.test.js`, `tests/helpers/examScheduleWorld.js` | Tests (solver, Coordinator routes, student route) and their shared fake data. |

## Sprint 2: shared foundation, ownership and file map

Sprint 2 adds 82 requirements (REQ-062, 074, 080 and 081 are already in). So that ten people can work without editing each
other's files, every area below has one owner and its own files. Anything used by three or more people is built first by
Khalid ("Wave 0") and merged into `dev` before the others depend on it. The database side of every row is in
[schema.md](schema.md), "Sprint 2 design (contract)".

### Wave 0: shared foundation (Khalid, merged into dev first)

| Item | Where | What it gives everyone |
| --- | --- | --- |
| Constants | `server/src/config/constants.js` | Every Sprint 2 status enum, rate and credit limit, in one PR. Nobody else edits this file for Sprint 2. |
| Notifications | `server/src/services/notification.service.js` (`notifyEvent`), `server/src/config/notificationEvents.js` | One call per event, one catalogue of events, titles and recipients. |
| Workflow state | `server/src/services/workflowState.service.js` (`recomputeWorkflowState`), `server/src/services/workflowRules/*.rule.js` | `workflowStatus` and `blockingStep` are derived. Each area adds one rule file; rule files load automatically. |
| List helper | `server/src/utils/pagination.js` (`parsePage`, `paginate`, `buildMeta`) | The `{ page, limit, total, pages }` meta used by every list, search and filter endpoint. |
| Transactions | `server/src/utils/transaction.js` (`runInTransaction`) | Safe multi-document changes: swap, slot change, slot assignment, payment, refund. |
| Client areas | `client/src/areas/<area>.jsx`, collected by `App.jsx` and `layouts/navItems.js` | Each area exports its own `routes` and `navItems`, so nobody edits `App.jsx` or `navItems.js` (the biggest merge-conflict spots). |
| UI kit and theme | `client/src/ui/`, `client/src/theme.js` | Same layout, tables, filters, dialogs, states and colours on every page. See "UI kit" below. |
| AI and style rules | `AGENTS.md`, `CLAUDE.md`, `docs/UI_GUIDE.md`, `npm run check:ui` | The rules every AI tool reads, the page recipes, and a check that fails the PR when the kit is bypassed. |
| Docs and PR template | this file, `schema.md`, `.github/pull_request_template.md` | A UI checklist and a screenshot per new page in every PR. |

### Ownership and file map

Route files are mounted automatically at `/api/<file name>`. A route file belongs to one owner; when two people work in the
same area they get separate route files, so there is never a shared file to edit. Server files are in
`server/src/<folder>/` and client files in `client/src/<folder>/`.

| Area | REQ | Owner | Route file (URL) | Server files | Client files |
| --- | --- | --- | --- | --- | --- |
| Notification events | 117, 119 | Khalid | `notifications.routes.js` (existing) | `notification.service.js` (`notifyEvent`, `notifyStudent`, the audience rule), `notificationEvents.js`; senders in `graduationPlanDecision.service.js`, `exitExamReview.service.js`, `advisor.controller.js` | `NotificationBell.jsx`, `pages/notifications/NotificationsPage.jsx` (UI kit, "Open" links), `utils/notificationLinks.js`, `pages/advisors/AdvisorManagementPage.jsx` |
| Calendar sync | 116 | Khalid | `calendar.routes.js` (`/api/calendar`) | `calendar.controller.js`, `calendar.service.js`, `calendarEvents.js` (event builder), `calendar/google.provider.js` (Google OAuth and events), `calendar.validation.js` (middleware), `CalendarConnection.js`, `utils/tokenCrypto.js` | `api/calendar.js`, `components/calendar/`, `utils/calendarSync.js`, on `pages/schedule/MySchedulePage.jsx` (no page of its own) |
| Swap requests | 035-039 | Youssef Rafik | `swap-requests.routes.js` (`/api/swap-requests`) | `swapRequest.controller.js`, `swapRequest.service.js`, `SwapRequest.js`, `swapRequest.validation.js` (middleware), `workflowRules/swap.rule.js` | `api/swapRequests.js`, `pages/swapRequests/`, `areas/swapRequests.jsx`, `utils/swapSessions.js` |
| Slot change, student | 040-042 | Youssef Rafik | `slot-change-requests.routes.js` (`/api/slot-change-requests`) | `slotChangeRequest.controller.js`, `slotChangeRequest.service.js`, `SlotChangeRequest.js` | `api/slotChangeRequests.js`, `pages/slotChangeRequests/` |
| Slot change, staff | 043-048 | Aly | `slot-change-reviews.routes.js` (`/api/slot-change-reviews`) | `slotChangeReview.controller.js`, `slotChangeReview.service.js` (same model) | `api/slotChangeReviews.js`, `pages/slotChangeReviews/` |
| Draft slots, validation, reopen | 075-079, 082 | Youssef Roshdy | `advising-schedules.routes.js` (existing: `.../draft/offerings/:offeringId`, `.../draft/validation`, `.../draft/reopen`) | `advisingSchedule.service.js` (existing; keeps the `BACHELOR_TERM` issues, schema decision 22), `advisingSeats.js` (seats), `draftValidation.js` (REQ-079 checks), `draftAccess.js` (who may edit a draft), `workflowRules/reopened.rule.js`, `scripts/hold-advising-seats.js` | `pages/advisingSchedules/SlotPickerDialog.jsx`, the validation card in `DraftEditorPage.jsx`; he owns `DraftEditorPage.jsx` |
| Draft courses, mandatory courses, hours | 063, 071-073 | Abdelrahman Ossama | `advising-courses.routes.js` (`/api/advising-courses`) | `advisingCourses.service.js`, `draftCourses.service.js`, `draftCourseIssues.js` (REQ-071 follows the bachelor term through `bachelorAddProblem`, schema decision 22) | `components/draft/DraftCoursesPanel.jsx` (the editor's one course list: mandatory, added and eligible courses with Add / Remove, Request removal, Pick slots), `CreditHoursSummary.jsx`, `RemovalRequestForm.jsx` |
| Eligible courses | 070 | Zeiad | `eligible-courses.routes.js` (`/api/eligible-courses`) | `eligibleCourses.service.js` | `components/draft/EligibleCoursesPanel.jsx` |
| Mandatory-course removal | 064-069 | Abdelrahman Ossama | `mandatory-removals.routes.js` (`/api/mandatory-removals`) | `mandatoryRemoval.controller.js`, `mandatoryRemoval.service.js`, `mandatoryRemovalList.service.js`, `mandatoryRemovalReview.service.js`, `mandatoryRemovalReview.controller.js`, `MandatoryRemovalRequest.js` | `api/mandatoryRemovals.js`, `pages/mandatoryRemovals/` |
| Advising summary, allowance, bachelor project | 059, 060 | Abdulrahman Mohamed | `advising-students.routes.js` (`/api/advising-students/:id/advising-summary` and `/api/advising-students/find`), `bachelor-projects.routes.js` (`/api/bachelor-projects`) | `creditRules.service.js` (`allowedCreditHours`), `bachelorProject.service.js`, `bachelorTerm.js` (the bachelor term rule, decision 22), `BachelorProject.js`, `bachelorProject.controller.js`; seed `18-bachelor-project-demo.seed.js`; the bachelor-project mode of `requestExtraHours` (agreed with Eslam) | `AdvisingStudentDetailsPage.jsx` (only a "View advising summary" button), `AdvisingSummaryPage.jsx`, `areas/advisingSummary.jsx`, `pages/bachelorProjects/BachelorProjectPage.jsx`, `api/bachelorProjects.js`, `areas/bachelorProjects.jsx` |
| Extra hours: advisor and Coordinator | 083-087, 095, 096 | Eslam | `extra-hours.routes.js` (`/api/extra-hours`) | `extraHours.controller.js`, `extraHours.service.js`, `ExtraHoursRequest.js`, `workflowRules/approval.rule.js`; also adds the extra-hours blocker to `advisingSchedule.service.js` (REQ-081); seed `11-extraHours-demo.seed.js` | `api/extraHours.js`, `areas/extraHours.jsx`, `pages/extraHours/` (requests list, details with history, request and decision dialogs); the "Request extra hours" button is on `AdvisingStudentDetailsPage.jsx` |
| Extra hours: student settlement | 088 (see above), 090-094, 097 | Omar Ahmed | `my-extra-hours.routes.js` (`/api/my-extra-hours`) | `myExtraHours.controller.js`, `myExtraHours.service.js`, `myExtraHours.validation.js` (middleware), `settlement.service.js`, `workflowRules/settlement.rule.js`, `payment.service.js`, `stripeGateway.js`, `receiptPdf.service.js`, `FinancialRecord.js` (built), `seeds/15-extra-hours-settlement-demo.seed.js` | `api/myExtraHours.js`, `pages/myExtraHours/`, `areas/myExtraHours.jsx` |
| Financial reversals | 102 | Omar Ahmed | `financial-reversals.routes.js` (`/api/financial-reversals`) | `reversal.service.js` | `pages/financialRecords/ReversalDialog.jsx` |
| Financial records | 098-101, 127 | Omar Elhousseiny | `financial-records.routes.js` (`/api/financial-records`) | `financialRecord.controller.js`, `financialRecord.service.js` | `api/financialRecords.js`, `pages/financialRecords/` |
| Schedule activity history | 123-126 | Omar Elhousseiny | `schedule-activity.routes.js` (`/api/schedule-activity`) | `scheduleActivity.controller.js`, `scheduleActivity.service.js` (`recordScheduleActivity`), `ScheduleActivity.js`, `utils/csvExport.js` | `api/scheduleActivity.js`, `pages/scheduleActivity/` |
| Pending-work dashboard | 122 | Omar Elhousseiny | `dashboard.routes.js` (`/api/dashboard`) | `dashboard.controller.js`, `dashboard.service.js` | `pages/dashboard/PendingWorkPage.jsx` |
| Graduation plans, plan decision | 103-107, 113 | Zeiad | `graduation-plans.routes.js` (`/api/graduation-plans`) | `graduationPlan.controller.js`, `graduationPlan.service.js`, `GraduationPlan.js` | `api/graduationPlans.js`, `pages/graduationPlans/` |
| Exit exams | 108, 109 | Zeiad | `exit-exams.routes.js` (`/api/exit-exams`) | `exitExam.controller.js`, `exitExam.service.js`, `ExitExamRequest.js` | `api/exitExams.js`, `pages/exitExams/` |
| Student’s exit-exam response | 115 | Abdulrahman Mohamed | `my-exit-exam-requests.routes.js` (`/api/my-exit-exam-requests`) | `myExitExam.controller.js`, `myExitExam.service.js` | `api/myExitExam.js`, `areas/myExitExams.jsx`, `pages/myExitExams/` |
| Graduation lists | 110, 111, 112 | Abdulrahman Mohamed | `graduation-reviews.routes.js` (`/api/graduation-reviews`) | `graduationReview.service.js` | `api/graduationReviews.js`, `areas/graduationReviews.jsx`, `pages/graduationReviews/` |
| Student's accepted graduation plan | 114 | Abdulrahman Mohamed | `my-graduation-plan.routes.js` (`/api/my-graduation-plan`) | `myGraduationPlan.controller.js`, `myGraduationPlan.service.js` | `api/myGraduationPlan.js`, `areas/myGraduationPlan.jsx`, `pages/myGraduationPlan/` |
| Notifications for Coordinators | 120 | Eslam | `notifications.routes.js` (existing) | calls `notifyEvent` where each action happens (the events are already in the catalogue) | none |
| Duplicate offerings | 024 | Aly | `offering-duplication.routes.js` (`/api/offering-duplication`) | `offeringDuplication.controller.js`, `offeringDuplication.service.js` | `pages/offerings/DuplicateOfferingsPage.jsx` |
| Advising-deadline reminders | 121 | Aly | none (job) | `server/src/jobs/index.js` (runner), `reminders.job.js`, `ReminderLog.js` | none |
| Probation warning email | 118 | Khalid (moved from Abdulrahman Mohamed) | `terms.routes.js` (`POST /api/terms/:termId/standings`) | `services/probationStanding.service.js`, `jobs/probationWarning.job.js`, `term.controller.js`, `Student.js` (3 fields); seeds `10-probation-streaks.seed.js`, `probationStart.js`, `eval/steps.js` | `pages/terms/TermStandingsSection.jsx` (on the Terms page), `pages/students/StudentDetailsPage.jsx`, `utils/probation.js`, `api/terms.js` |

Rules for working in this map:

- Draft editor: Youssef Roshdy owns `DraftEditorPage.jsx`. Other people build their part as a component in
  `components/draft/` and add one line to the page.
- Add your own row to this table when you create a new area, and update the docs in the same PR (existing rule).
- Seed files: Sprint 2 uses the numbers 10 to 19, one per slot (see schema.md, decision 21).
- Every API reply, role check, validation and test follows the "How to add a feature" checklist below.

### UI kit (`client/src/ui/`)

One barrel file, `client/src/ui/index.js`. Pages import from it and never build their own tables, dialogs or status colours.
`/ui-kit` (development only) shows every component and is the visual reference. The page recipes, the design language and
the rubric mapping are in [UI_GUIDE.md](UI_GUIDE.md); the rules for AI tools are in `AGENTS.md` at the repository root.

| Group | Components and helpers |
| --- | --- |
| Layout | `PageContainer`, `PageHeader` (title, description, status chips, actions), `SectionCard`, `DetailsList`, `StatCard`, `WorkflowStepper` |
| Lists | `DataTable` (columns, loading, empty and error states, row click, pagination), `FilterBar` (search that waits while typing, filters, clear), `useUrlListState` (search, filters and page kept in the URL) |
| Feedback | `StatusChip` (the single mapping from every status to a colour; add statuses in `ui/statusTone.js`), `useNotify` (success and error messages), `ConfirmDialog`, `FormDialog`, `EmptyState`, `ErrorState` (with retry), `LoadingState`, `InlineAlert` |
| Forms | `FormActions` (Cancel and Save in the same place and order); `getErrorMessage` and `getFieldErrors` for server errors |

The layout (`client/src/layouts/`) gives every page, without any work from the page author: the grouped sidebar, a top bar with page search
(Ctrl+K), notifications, light and dark mode and the account menu, and a breadcrumb trail with an on-screen Back button built from the URL.
The theme (`client/src/theme.js`) holds the palette, font (Inter), shape and component defaults for both colour modes.

Client areas: each area has `client/src/areas/<area>.jsx` exporting `routes`, `navItems` and optionally `homeWidgets` (cards for the home
page). `App.jsx` and `layouts/navItems.js` collect them. Sprint 1 pages stay in `App.jsx` until the revamp week moves them.

The rules, also written in `AGENTS.md` and `docs/UI_GUIDE.md`:

- Colours, spacing and type come from `theme.js` only: no hex colours, no inline `style`, no `sx` colour literals.
- Every page is `PageContainer` > `PageHeader` > `SectionCard`s, built from one recipe in `docs/UI_GUIDE.md` (list, details, form, request and decision, dashboard).
- Every data view shows loading, empty and error states. Every destructive action uses `ConfirmDialog`. Never `alert()` or `window.confirm()`.
- Every status shown to a user goes through `StatusChip`.
- `npm run check:ui` (client) runs in CI and fails the PR on bypasses (raw MUI table imports, hex colours, inline styles, `alert`). Sprint 1 files that
  still break the rules are listed in `client/scripts/check-ui-baseline.json` until the revamp week; new files must be clean.

## How to add a feature (checklist)

**Backend** (for example "course catalogue")

1. `src/models/Course.js` defines the Mongoose model. Check `docs/schema.md` first and update it with your change.
2. `src/services/course.service.js` holds the logic and database queries; throw `ApiError` for problems.
3. `src/controllers/course.controller.js` calls the service and replies `{ success: true, data }`.
4. `src/routes/courses.routes.js` defines the URLs. The existing catalogue uses administrator authorization; for example, `router.post('/', authenticate, authorize(ROLES.ADMINISTRATOR), validate(schema), controller.create)`. It is mounted at `/api/courses` automatically.
5. The existing catalogue seed is `seeds/03-courses.seed.js`. For a new area, use an unused numbered seed if others need test data, and add a test in `tests/` for the tricky rules.

**Frontend**

1. `src/api/courses.js` for the API calls (use `http` from `api/http.js`).
2. `src/pages/courses/CoursesPage.jsx` for the screen (use MUI components; `useAuth()` gives you the user).
3. Add a `<Route>` for it in `src/App.jsx` (inside a `<ProtectedRoute roles={[...]}>` if only some roles may open it).
4. Add a sidebar link in `src/layouts/navItems.js`.
5. Anything reused by other pages goes in `src/components/`.

**Rules**

- Every API reply has one of these shapes (lists also include `meta`):
  `{ "success": true, "data": ... }`, `{ "success": true, "data": [...], "meta": { "page": 1, "limit": 20, "total": 57, "pages": 3 } }`
  or `{ "success": false, "message": "...", "details": [{ "path": "email", "message": "Required" }] }`.
- Check permissions on the server (`authenticate` + `authorize`), not only in the UI.
- A requirement only counts when the frontend, backend and database changes all work together.

The `GET /api/advisors/my-advisor` endpoint is restricted to `advising_student` users.
The home page must only render its `AdvisorInfo` component for that role; the server-side
authorization remains mandatory because UI visibility is not an access-control boundary.
