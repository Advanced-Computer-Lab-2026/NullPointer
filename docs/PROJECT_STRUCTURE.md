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
| `AGENTS.md`, `CLAUDE.md`       | The rules every AI tool reads before it writes code (backend flow, UI kit, tests, git). `CLAUDE.md` only points to `AGENTS.md`.                    |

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
| `src/routes/`             | **URL definitions.** One file per area, named `<name>.routes.js`, is mounted automatically at `/api/<name>` (`students.routes.js` becomes `/api/students`). A route file only wires a URL and its middleware to a controller function. Existing: `health.routes.js`, `auth.routes.js`, `advising-students.routes.js` (advising students: list, search, filter, details and preferences, REQ-050 to 053, 058), `profile.routes.js` (the logged-in user's own profile, REQ-004), `notifications.routes.js` (REQ-005), `users.routes.js` (administrator: list accounts, activate or deactivate), `courses.routes.js`, `terms.routes.js`, `advisors.routes.js`, `offerings.routes.js`, `schedule-assignments.routes.js`, `schedule-templates.routes.js`, `wallets.routes.js` (the advising student's own wallet, REQ-089), `preferences.routes.js` (REQ-057), `schedules.routes.js` (REQ-031/032/033/049), `students.routes.js` (coordinator/administrator students list, REQ-006), `advising-schedules.routes.js` (REQ-062/074/080/081). |
| `src/controllers/`        | Receive the request, call a service, send `{ success: true, data }`. No business rules here. Existing: `auth.controller.js`, `advisingStudents.controller.js` (REQ-050 to 053, 058), `profile.controller.js` (the logged-in user's own profile, REQ-004), `notifications.controller.js` (REQ-005), `users.controller.js`, `course.controller.js`, `term.controller.js`, `advisor.controller.js`, `offering.controller.js`, `scheduleAssignment.controller.js`, `scheduleTemplate.controller.js`, `wallet.controller.js` (REQ-089), `preference.controller.js` (REQ-057), `schedule.controller.js` (REQ-031/032/033/049), `student.controller.js` (REQ-006), `advisingSchedule.controller.js` (REQ-062/074/080/081).                                                                                                                                                                                                                                                                                                                   |
| `src/services/`           | The real logic: business rules, database queries, calling other services (email, PDF). No `req` or `res` here. Existing: `advisingStudents.service.js` (REQ-050 to 053, 058), `profile.service.js` (the logged-in user's own profile, REQ-004), `notification.service.js` (REQ-005; also exports `createNotification()` for other features), `users.service.js` (accounts list and activate/deactivate, REQ-010), `course.service.js`, `term.service.js`, `offering.service.js`, `scheduleAssignment.service.js`, `scheduleSessions.service.js`, `scheduleTemplate.service.js`, `wallet.service.js` (REQ-089), `preference.service.js` + `termLookup.js` (REQ-057), `schedule.service.js` + `scheduleLookup.js` (REQ-031/032/033; all schedule database reads are in `scheduleLookup.js`), `schedulePdf.service.js` (REQ-049), `student.service.js` (students list, search and filter, REQ-006 to 008), `advisingSchedule.service.js` (REQ-062/074/080/081).                                                                          |
| `src/models/`             | Mongoose models (the database collections), one file per model. Existing: `User.js` (login identity of all 5 roles), `Student.js` (student academic profile), `RevokedToken.js` (logged-out login tokens, REQ-003), `Notification.js` (in-app notifications, REQ-005), `Term.js`, `Course.js`, `Offering.js`, `Schedule.js`, `ScheduleTemplate.js`, `Wallet.js` and `WalletTransaction.js` (wallet balance and its history, REQ-089), `Preference.js` (an advising student's ranked scheduling preferences, REQ-057), `AdvisingSchedule.js` (an advising student's schedule built by staff, REQ-062 on). See `docs/schema.md`.                                                                                                                                                                                                                                                                                                                                                                                                        |
| `src/middleware/`         | Code that runs before controllers. `authenticate` (valid, not logged-out login token required; sets `req.user` and `req.token`), `authorize(...roles)` (only these roles), `validate(joiSchema)` (checks the request body), `notFound`, `errorHandler`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/utils/`              | Small helpers. `ApiError` (throw errors with a status code), `asyncHandler` (lets async controllers throw safely), `jwt` (sign and verify tokens; every token has a unique id), `password` (hash and compare).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `seeds/`                  | Scripts that fill the database with test data. `npm run seed` runs every `NN-name.seed.js` in order; `01-users.seed.js`, `02-notifications.seed.js`, `02-schedule-template-demo.seed.js`, `03-courses.seed.js`, `04-terms.seed.js`, `05-advising-reasons.seed.js`, `05-normal-students-demo.seed.js`, `06-wallets.seed.js` (demo wallets for 3 advising students, REQ-089), `02-schedule-template-demo.seed.js` (CS semester 6 templates, students and one assignment for trying REQ-028/029/030), and `index.js` (the runner that executes every `NN-name.seed.js` in order).                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `tests/`                  | Automated backend tests (Vitest + Supertest), files end with `.test.js`. They run without a database.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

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
| `src/api/`        | Talking to the backend. `http.js` is the shared axios instance (adds the login token, logs the user out when the token expires, gives `getErrorMessage`). `auth.js` has the login, logout and current-user calls. `advisingStudents.js` has the advising students calls: list, search, filter, details and preferences (REQ-050 to 053, 058), `profile.js` (the logged-in user's own profile, REQ-004), `notifications.js` (REQ-005), `courses.js`, `terms.js`, `offerings.js`, `scheduleAssignments.js`, `scheduleTemplates.js`, `preferences.js` (REQ-057), `schedules.js` (REQ-031/032/033/049), `wallets.js` (REQ-089). Add one file per area, for example `courses.js` with `getCourses()`, `users.js` (accounts list and activate/deactivate), `students.js` (students list, search and filter, REQ-006 to 008; `getStudent` for one student's details, REQ-009), `advisingSchedules.js` (REQ-062/074/080/081). |
| `src/pages/`      | **One file per screen**, for example `CoursesPage.jsx` (files that contain JSX use `.jsx`, all others `.js`). Group in subfolders when an area has several pages. Existing: `auth/LoginPage.jsx`, `HomePage.jsx`, `NotFoundPage.jsx`, `advisingStudents/AdvisingStudentsPage.jsx` (list with search and filters, REQ-050 to 052), `advisingStudents/AdvisingStudentDetailsPage.jsx` (one student's details and scheduling preferences, REQ-053, REQ-058), `profile/ProfilePage.jsx` (the logged-in user's own profile, REQ-004), `notifications/NotificationsPage.jsx` (REQ-005), `users/UserAccountsPage.jsx` (administrator), `courses/CourseDetailsDialog.jsx`, `courses/CourseFormDialog.jsx`, `courses/CoursesPage.jsx`, `terms/TermsPage.jsx`, `OfferingsPage.jsx`, `scheduleAssignments/ScheduleAssignmentsPage.jsx`, `scheduleTemplates/CreateScheduleTemplatePage.jsx`, `scheduleTemplates/EditScheduleTemplatePage.jsx`, `scheduleTemplates/ScheduleTemplatesPage.jsx`, `wallet/WalletPage.jsx` (the advising student's wallet, REQ-089), `preferences/PreferencesPage.jsx` (REQ-057), `schedule/MySchedulePage.jsx` (a student's own schedule, REQ-031/032/033/049; Google Calendar sync and the OAuth return, REQ-116), `schedule/StudentSchedulePage.jsx` (staff look up a student's schedule, REQ-031), `advisingSchedules/CreateDraftPage.jsx` (REQ-062), `advisingSchedules/DraftEditorPage.jsx` (REQ-074/080/081), `students/StudentDetailsPage.jsx` (one student's details, REQ-009).                                 |
| `src/components/` | Reusable UI pieces used by more than one page (tables, dialogs, forms, the weekly calendar). Existing: `ForgotPassword.jsx`, `NotificationBell.jsx` (unread count bell in the top bar, REQ-005), `AdvisorInfo.jsx`, `ScheduleTemplateEditor.jsx`, `WeeklySchedule.jsx`, `PageHeader.jsx` (page title block), `WeeklyCalendar.jsx`, `ScheduleHeader.jsx`, `RegisteredCoursesTable.jsx`, `CourseDetailsDialog.jsx`, `SchedulePdfButtons.jsx` (REQ-031/032/033/049), `calendar/CalendarSyncButton.jsx` and `calendar/CalendarSyncDialog.jsx` (Google Calendar sync on My schedule, REQ-116).                                                                                                                                                                                                                                               |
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

| Path                                                                      | What it is                                                                                                                                     |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/models/ScheduleTemplate.js`                                   | The template model.                                                                                                                            |
| `server/src/routes/schedule-templates.routes.js`                          | The URLs above, with role checks and Joi validation.                                                                                           |
| `server/src/controllers/scheduleTemplate.controller.js`                   | Calls the service and sends `{ success: true, data }`.                                                                                         |
| `server/src/services/scheduleTemplate.service.js`                         | Create, read and update, the duplicate check and the edit lock.                                                                                |
| `server/src/services/scheduleTemplateRules.js`                            | The pure rules: sessions needed from the hours, clashes, group match, completeness. No database.                                               |
| `server/src/services/templateUsage.js`                                    | Which templates a student schedule already uses (reads `schedules.template`).                                                                  |
| `server/seeds/02-schedule-template-demo.seed.js`                          | Demo terms, courses and offerings for trying templates. Invented times and rooms.                                                              |
| `server/seeds/02-schedule-template-demo.seed.js`                          | CS semester 6 (Winter 2026/2027): 6 students, groups 1 and 2 published (one student in group 1, small CSEN 603 labs), group 3 a partial draft. |
| `server/tests/schedule-templates*.test.js`, `schedule-template-*.test.js` | Tests for the rules, the endpoints, the model and the seed.                                                                                    |
| `client/src/api/scheduleTemplates.js`                                     | The API calls.                                                                                                                                 |
| `client/src/pages/scheduleTemplates/`                                     | The list, create and edit pages (`/schedule-templates`, `/schedule-templates/new`, `/schedule-templates/:id/edit`).                            |
| `client/src/components/ScheduleTemplateEditor.jsx`                        | The editor shared by the create and edit pages.                                                                                                |
| `client/src/components/WeeklySchedule.jsx`                                | Weekly timetable (Saturday to Thursday) that other schedule views can reuse.                                                                   |
| `client/src/utils/scheduleTemplate.js`                                    | Live checks in the editor (limits, clashes, partner suggestions); the server repeats every rule.                                               |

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
| `server/src/routes/terms.routes.js`                                      | Wires GET/POST/PATCH with authentication, administrator authorization and request validation. Automatically mounted at `/api/terms`.                                                    |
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

| Method and URL                              | Who                                 | What it does                                                                                                                   |
| ------------------------------------------- | ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `GET /api/preferences/me`                   | Advising student                    | The open advising term, its deadline and my saved preferences (REQ-057).                                                       |
| `PUT /api/preferences/me`                   | Advising student                    | Submit or update my ranked preferences before the advising deadline; an empty list with no note withdraws them (REQ-057).      |
| `GET /api/schedules/me`                     | Students                            | My current weekly schedule, Saturday to Thursday, with days off (REQ-031).                                                     |
| `GET /api/schedules/me/courses`             | Students                            | My registered courses, their credit hours and the total (REQ-032).                                                             |
| `GET /api/schedules/me/courses/:offeringId` | Students                            | One registered course's lecture, tutorial and lab details (REQ-033).                                                           |
| `GET /api/schedules/me/pdf`                 | Students                            | My processed schedule as a PDF; `?disposition=inline` opens it for printing (REQ-049).                                         |
| `GET /api/schedules/students/:studentId`    | Advisor, coordinator, administrator | A student's weekly schedule. Advisors see only the advising students assigned to them; administrators are read-only (REQ-031). |

A normal student only sees their own processed schedule. An advising student sees their own schedule once it is
Ready for Student Review or processed, never a draft. The PDF (REQ-049) is only for processed schedules.
A standard (normal student) schedule takes its classes from the group's `ScheduleTemplate`; an advising schedule
lists them in `entries`. Classes held every other week are marked Week A or Week B. Terms, courses, offerings, schedule templates and schedules are all read through their models,
only in `scheduleLookup.js`. Advising schedules built by staff live in `AdvisingSchedule` (see below).

## Advising schedules (REQ-062/074/080/081)

| Method and URL                                                   | Who                  | What it does                                                                                                                                                                          |
| ---------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/advising-schedules/students/:studentId`                | Advisor, coordinator | The advising student, the term being advised, their submitted preferences and their schedule for that term, if any. After the deadline: their latest schedule and its term (REQ-062). |
| `POST /api/advising-schedules/students/:studentId`               | Advisor, coordinator | Create an open, empty draft for the term being advised, before its advising deadline (REQ-062).                                                                                       |
| `GET /api/advising-schedules/students/:studentId/draft`          | Advisor, coordinator | Open the saved draft, with the term's published offerings and their slots to pick from. Without `termId`: the term being advised, otherwise the latest schedule (REQ-074).            |
| `PUT /api/advising-schedules/students/:studentId/draft`          | Advisor, coordinator | Save the picked slots, even if the draft is still incomplete; send back the `termId` and `version` you loaded (`version` is required) (REQ-074).                                      |
| `POST /api/advising-schedules/students/:studentId/draft/ready`   | Advisor, coordinator | Mark the saved draft Ready for Student Review once it is complete and valid; the student can then see it, read-only; send the `termId` and `version` you loaded (REQ-080).            |
| `POST /api/advising-schedules/students/:studentId/draft/process` | Advisor, coordinator | Process a schedule that is Ready for Student Review; it becomes final and the student can download it as a PDF; send the `termId` and `version` you loaded (REQ-081).                 |

Advisors work only on the advising students assigned to them; coordinators on any advising student; administrators and
students are refused. There is one advising schedule per student per term (unique index), so two drafts can never be
created. Saving checks that every slot belongs to a published offering of the term and is listed once, and takes the
course code and slot type from the database. It is atomic and only succeeds if nobody saved the draft since it was
opened (`409` otherwise). Saving does not take seats yet: capacity, clashes and completeness are checked when slots are
assigned (REQ-076/077/078) and before processing (REQ-079). Only a `draft` can be edited.

REQ-080 marks a draft `ready_for_review` only when it has at least one course, exactly the lecture, tutorial and lab
sessions each picked course needs, only published offerings of the term, and no timetable clash (week A and week B
sessions never clash). The sessions a course needs come from its hours through `sessionPlan()` (REQ-028,
`scheduleTemplateRules.js`): 2 hours = 1 weekly session, and a leftover odd hour = 1 session every other week
(week A or B). Too many or too few sessions of a kind block it. Mandatory courses and credit-hour limits
(REQ-063/073) and seats (REQ-076) are added by their REQs. The draft returned by `GET .../draft` includes `readiness: { canMarkReady, issues }`, so the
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

## Course offerings: current implementation (REQ-022 / REQ-023 / USS-35)

| File                                                                                                                                    | Responsibility                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/models/Offering.js`                                                                                                         | Course/Term references, instructor names, eligibility/publication, embedded teaching slots, unique course/term index and remaining-capacity virtual. See [schema.md](schema.md).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `server/src/config/constants.js`                                                                                                        | Shared offering majors, slot types, days and `HH:mm` pattern, alongside the merged catalogue and term constants.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `server/src/middleware/offering.validation.js`                                                                                          | Required creation fields, existing-record ID format (one ID, or offering + slot IDs for REQ-026), the REQ-027 publication body (`isPublished`, a strict boolean), the REQ-025 edit bodies (`updateOfferingSchema`, `updateSlotSchema`, `addSlotSchema`), eligibility and slot validation; rejects client-supplied assignment/remaining counts.                                                                                                                                                                                                                                                                                                                                                             |
| `server/src/routes/offerings.routes.js`                                                                                                 | Administrator-only authenticated GET list/detail, POST creation, DELETE offering/slot (REQ-026), PATCH publication (REQ-027), PATCH offering/slot and POST slot (REQ-025) routes, mounted at `/api/offerings`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `server/src/controllers/offering.controller.js`                                                                                         | Returns the established creation, paginated-list, detail, delete (REQ-026), publication (REQ-027), update and add-slot (REQ-025) response envelopes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `server/src/services/offering.service.js`                                                                                               | Resolves Course/Term, creates one offering with all slots and zero assignments, lists a selected term's offerings, loads populated details, deletes offerings and slots under the REQ-026 rules, publishes and unpublishes under the REQ-027 rule, updates an offering or one slot under the REQ-025 rules (`updateOffering`, `updateSlot`, `checkPickedSlotMove`, `addSlot`; reads `ScheduleTemplate` for the clash checks) and exports the publication guard used by scheduling services.                                                                                                                                                                                                                |
| `server/src/models/Course.js`, `server/src/models/Term.js`                                                                              | Persisted dependencies owned by catalogue and term requirements; offering creation performs no dependency writes.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `client/src/api/offerings.js`                                                                                                           | Authenticated creation, selected-term list, detail, delete (REQ-026), publication (REQ-027) and update (REQ-025: `updateOffering`, `updateSlot`, `addSlot`) requests using the shared HTTP client.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `client/src/utils/offerings.js`                                                                                                         | Blank Course/Term reference draft, dynamic rows, payload conversion, precise local validation and mapping of server paths/reference errors to fields.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `client/src/pages/OfferingsPage.jsx`                                                                                                    | Administrator form with API-backed Course/Term dropdowns, retryable lookup states, returned offering/slot table, inline field errors and smooth scrolling/focus to the first affected field.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `client/src/pages/ViewOfferingsPage.jsx`, `client/src/components/OfferingDetails.jsx`                                                   | Administrator REQ-023 view: academic-term dropdown, paginated offering selection and complete persisted metadata/slot-capacity display. REQ-026 adds Delete offering and per-slot Delete buttons with a confirmation dialog that shows the server's refusal reason. REQ-027 adds a Publish / Unpublish button that updates the status chip in the details and in the list, and shows the server's refusal reason. REQ-025 adds an Edit offering button (instructors and eligible groups) and a per-slot Edit button; the slot dialog sends only the changed fields, and on a refusal the dialog stays open with the server's reason. An Add slot button opens the same dialog empty and sends every field. |
| `client/src/api/courses.js`, `client/src/api/terms.js`                                                                                  | Existing paginated catalogue and academic-term APIs used to populate the offering reference dropdowns.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `server/seeds/03-courses.seed.js`, `server/seeds/04-terms.seed.js`                                                                      | Repeat-safe local catalogue and academic-term fixtures used by the offering workflow.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `client/src/App.jsx`, `client/src/layouts/navItems.js`                                                                                  | Administrator-only `/offerings` creation and `/offerings/view` read pages with separate navigation links.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `server/tests/offering.test.js`, `server/tests/req022-catalogue-dependency.test.js`                                                     | HTTP/service/model/dependency regressions, publication guard and supported teaching-group combinations.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `server/tests/offering-update.test.js`                                                                                                  | REQ-025 offering and slot updates: access, validation, partial updates, capacity, type/group lock and template/room clash rules (no database).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `client/tests/offerings-edit.test.jsx`                                                                                                  | REQ-025 Edit offering and Edit slot dialogs: sent values, local errors, Cancel, server refusals and the page notice.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `client/tests/offerings.test.jsx`, `client/tests/offerings-api.test.js`                                                                 | Form/API/role/error/focus/scroll regression checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `client/tests/offerings-view.test.jsx`, `client/tests/offerings-view-api.test.js`                                                       | REQ-023 dropdown, pagination, detail, retry and stale-response interaction checks.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `server/tests/offering-atlas.live.js`, `server/tests/offering-browser-server.live.js`, `server/tests/offering-browser-readback.live.js` | Opt-in live persistence/browser fixtures and independent readback; use only with a configured test database and retain created records.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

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
| `GET /api/academic-history/:ref/mandatory-candidates`              | Courses whose latest attempt is failed or unattended. Advisor and coordinator only. REQ-061.                                                     |

Files: `models/AcademicRecord.js`, `services/academicHistory.service.js` (rules and access), `services/transcriptPdf.service.js`, `controllers/academicHistory.controller.js`, `routes/academic-history.routes.js`, `seeds/05-academic-records.seed.js`, `client/src/pages/academicHistory/`, `client/src/api/academicHistory.js`, `client/src/pages/academicHistory/MandatoryCandidates.jsx`, `seeds/06-unattended-records.seed.js`.

Rules: remaining courses = core and huma courses of the student's major that are not passed or in progress (electives are chosen by the student, so they are not listed). A course failed and then passed in a makeup counts as completed.
How to test: `npm run seed`, log in as `ahmed.hassan@student.guc.edu.eg` -> Academic History -> pick a year -> Download PDF. Then log in as `advisor1@guc.edu.eg` -> Advising Students -> View.

## Wallet: current implementation (REQ-089)

An advising student views their own wallet balance and transaction history (refund credits and payment debits).
Models: `Wallet` and `WalletTransaction` (see `docs/schema.md`, "Implemented Wallet contract"). Advising students only.

| Endpoint           | What it does                                                                                                                                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/wallets` | The logged-in advising student's `balance` and `transactions`, newest first. Balance 0 and an empty list when the student has no wallet. 401 without login, 403 for any other role. |

| Path                                          | What it is                                                                                                       |
| --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `server/src/config/constants.js`              | `WALLET_TRANSACTION_TYPES` (`credit`, `debit`) and `WALLET_TRANSACTION_TYPE_VALUES`.                             |
| `server/src/models/Wallet.js`                 | One wallet per student with its balance.                                                                         |
| `server/src/models/WalletTransaction.js`      | One refund credit or payment debit with its amount, description, resulting balance and optional related request. |
| `server/src/routes/wallets.routes.js`         | The URL above, with authentication and the advising-student role check.                                          |
| `server/src/controllers/wallet.controller.js` | Calls the service with the logged-in user and sends `{ success: true, data }`.                                   |
| `server/src/services/wallet.service.js`       | Finds the student's wallet and history; never creates a wallet when reading.                                     |
| `server/seeds/06-wallets.seed.js`             | Demo wallets for 3 advising students; resulting balances are calculated, not typed. Safe to run twice.           |
| `client/src/api/wallets.js`                   | The API call.                                                                                                    |
| `client/src/pages/wallet/WalletPage.jsx`      | The My Wallet page (`/wallet`): balance card and transaction table, amounts in EGP.                              |

## Students list, search, filter and details (REQ-006, REQ-007, REQ-008, REQ-009)

A coordinator or administrator sees every GUC student (normal and advising) with their current scheduling workflow
status. The list only reads `Student.workflowStatus` and `Student.blockingStep`; services set them when workflow actions
happen. A student with no stored status shows `Not Started` (advising) or nothing (normal). Search (REQ-007) and filters
(REQ-008) are optional query params on the same endpoint; they combine with each other and with pagination (AND).

| Endpoint                                                                                                                   | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/students?page&limit`                                                                                             | Paginated students (`limit` 1-100, default 20), newest update first: student ID, full name, GUC email, student type, major, semester, standing, advisor, workflow status, blocking step, active flag and last update. `meta: { page, limit, total, pages }`. 400 for invalid page/limit, 401 without login, 403 for any other role.                                                                                                                                                                            |
| `GET /api/students?q&studentType&advisor&major&currentSemester&academicStanding&workflowStatus&blockingStep&accountStatus` | Same list, searched and filtered. `q` (max 100, empty = no search) matches student ID, full name or GUC email, case-insensitive. Filters: `studentType`, `advisor` (User `_id`), `major`, `currentSemester` (1-12), `academicStanding`, `workflowStatus` (`Not Started` also matches advising students with no stored status), `blockingStep` (one of `BLOCKING_STEPS`, or `none` = no blocking step), `accountStatus` (`active`/`inactive`). `meta.total` counts the filtered set. 400 for any invalid value. |
| `GET /api/students/:id`                                                                                                    | One student's details (REQ-009): the list row fields plus faculty, GPA, completed hours, advising reasons, group number and creation date. Never the password hash or reset fields. 400 for a malformed id, 401 without login, 403 for any other role, 404 when the student is missing or its user is not a student.                                                                                                                                                                                           |

| Path                                               | What it is                                                                                                                                                                                    |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/config/constants.js`                   | `NORMAL_WORKFLOW_STATUSES`, `ADVISING_WORKFLOW_STATUSES` and their `*_VALUES` arrays, plus `WORKFLOW_STATUS_VALUES` (all 15); `ACCOUNT_STATUSES` (REQ-008).                                   |
| `server/src/models/Student.js`                     | `blockingStep` added next to `workflowStatus`.                                                                                                                                                |
| `server/src/middleware/student.validation.js`      | `listStudentsQuery`: the Joi schema for `page`, `limit`, `q` and the filters.                                                                                                                 |
| `server/src/utils/escapeRegex.js`                  | `escapeRegex`: makes the search text match literally (REQ-007).                                                                                                                               |
| `server/src/routes/students.routes.js`             | The URL above, with authentication, the coordinator/administrator role check and query validation.                                                                                            |
| `server/src/controllers/student.controller.js`     | Calls the service and sends `{ success: true, data, meta }`.                                                                                                                                  |
| `server/src/services/student.service.js`           | `listStudents` (one query with `user` and `advisor` populated, plus a count) and `toStudentRow`, which picks the returned fields.                                                             |
| `client/src/api/students.js`                       | `getStudents(params)`: the API call; empty params are not sent. `getStudent(id)`: one student's details (REQ-009).                                                                            |
| `client/src/pages/students/StudentsPage.jsx`       | The Students page (`/students`): search box, filter dropdowns, blocking step, table and pagination. Search, filters and page are kept in the URL; clicking a row opens the student's details. |
| `client/src/pages/students/StudentDetailsPage.jsx` | One student's details (`/students/:id`, REQ-009), with a Back button to the same list results.                                                                                                |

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

| Endpoint                           | What it does                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `GET /api/swap-destinations/terms` | The terms in which the student has a standard schedule, with their group number.                                   |
| `GET /api/swap-destinations?term`  | The student's own group and every eligible destination group, each with its course codes and full weekly sessions. |

| Path                                                         | What it is                                                                                                                                                                                                    |
| ------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `server/src/routes/swap-destinations.routes.js`              | The URLs above, with the role check and Joi validation.                                                                                                                                                       |
| `server/src/middleware/swapDestination.validation.js`        | The Joi schema for the `term` query.                                                                                                                                                                          |
| `server/src/controllers/swapDestination.controller.js`       | Calls the service and sends `{ success: true, data }`.                                                                                                                                                        |
| `server/src/services/swapDestination.service.js`             | Finds the student's group, compares course-code sets and builds each group's sessions (one query per collection), reusing `loadOfferings`, `findSlot` and `templatePicks` from `scheduleSessions.service.js`. |
| `client/src/api/swapDestinations.js`                         | The API calls.                                                                                                                                                                                                |
| `client/src/pages/swapDestinations/SwapDestinationsPage.jsx` | The Swap Destinations page (`/swap-destinations`): term choice, the student's group and the eligible groups.                                                                                                  |
| `client/src/components/WeeklySchedule.jsx`                   | The shared weekly timetable, used here for every group. Two every-other-week sessions at the same time (week A and week B) share one box, and on wide screens the rows line up by time across the days.       |

## Sprint 2: shared foundation, ownership and file map

Sprint 2 adds 82 requirements (REQ-062, 074, 080 and 081 are already in). So that ten people can work without editing each
other's files, every area below has one owner and its own files. Anything used by three or more people is built first by
Khalid ("Wave 0") and merged into `dev` before the others depend on it. The database side of every row is in
[schema.md](schema.md), "Sprint 2 design (contract)".

### Wave 0: shared foundation (Khalid, merged into dev first)

| Item                 | Where                                                                                                                    | What it gives everyone                                                                                                            |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| Constants            | `server/src/config/constants.js`                                                                                         | Every Sprint 2 status enum, rate and credit limit, in one PR. Nobody else edits this file for Sprint 2.                           |
| Notifications        | `server/src/services/notification.service.js` (`notifyEvent`), `server/src/config/notificationEvents.js`                 | One call per event, one catalogue of events, titles and recipients.                                                               |
| Workflow state       | `server/src/services/workflowState.service.js` (`recomputeWorkflowState`), `server/src/services/workflowRules/*.rule.js` | `workflowStatus` and `blockingStep` are derived. Each area adds one rule file; rule files load automatically.                     |
| List helper          | `server/src/utils/pagination.js` (`parsePage`, `paginate`, `buildMeta`)                                                  | The `{ page, limit, total, pages }` meta used by every list, search and filter endpoint.                                          |
| Transactions         | `server/src/utils/transaction.js` (`runInTransaction`)                                                                   | Safe multi-document changes: swap, slot change, slot assignment, payment, refund.                                                 |
| Client areas         | `client/src/areas/<area>.jsx`, collected by `App.jsx` and `layouts/navItems.js`                                          | Each area exports its own `routes` and `navItems`, so nobody edits `App.jsx` or `navItems.js` (the biggest merge-conflict spots). |
| UI kit and theme     | `client/src/ui/`, `client/src/theme.js`                                                                                  | Same layout, tables, filters, dialogs, states and colours on every page. See "UI kit" below.                                      |
| AI and style rules   | `AGENTS.md`, `CLAUDE.md`, `docs/UI_GUIDE.md`, `npm run check:ui`                                                         | The rules every AI tool reads, the page recipes, and a check that fails the PR when the kit is bypassed.                          |
| Docs and PR template | this file, `schema.md`, `.github/pull_request_template.md`                                                               | A UI checklist and a screenshot per new page in every PR.                                                                         |

### Ownership and file map

Route files are mounted automatically at `/api/<file name>`. A route file belongs to one owner; when two people work in the
same area they get separate route files, so there is never a shared file to edit. Server files are in
`server/src/<folder>/` and client files in `client/src/<folder>/`.

| Area | REQ | Owner | Route file (URL) | Server files | Client files |
| --- | --- | --- | --- | --- | --- |
| Notification events | 117, 119 | Khalid | `notifications.routes.js` (existing) | `notification.service.js`, `notificationEvents.js` | `NotificationBell.jsx`, `NotificationsPage.jsx` (existing) |
| Calendar sync | 116 | Khalid | `calendar.routes.js` (`/api/calendar`) | `calendar.controller.js`, `calendar.service.js`, `calendarEvents.js` (event builder), `calendar/google.provider.js` (Google OAuth and events), `calendar.validation.js` (middleware), `CalendarConnection.js`, `utils/tokenCrypto.js` | `api/calendar.js`, `components/calendar/`, `utils/calendarSync.js`, on `pages/schedule/MySchedulePage.jsx` (no page of its own) |
| Swap requests | 035-039 | Youssef Rafik | `swap-requests.routes.js` (`/api/swap-requests`) | `swapRequest.controller.js`, `swapRequest.service.js`, `SwapRequest.js`, `swapRequest.validation.js` (middleware), `workflowRules/swap.rule.js` | `api/swapRequests.js`, `pages/swapRequests/`, `areas/swapRequests.jsx` |
| Slot change, student | 040-042 | Youssef Rafik | `slot-change-requests.routes.js` (`/api/slot-change-requests`) | `slotChangeRequest.controller.js`, `slotChangeRequest.service.js`, `SlotChangeRequest.js` | `api/slotChangeRequests.js`, `pages/slotChangeRequests/` |
| Slot change, staff | 043-048 | Aly | `slot-change-reviews.routes.js` (`/api/slot-change-reviews`) | `slotChangeReview.controller.js`, `slotChangeReview.service.js` (same model) | `api/slotChangeReviews.js`, `pages/slotChangeReviews/` |
| Draft slots, validation, reopen | 075-079, 082 | Youssef Roshdy | `advising-slots.routes.js` (`/api/advising-slots`); reopen is added to `advising-schedules.routes.js` | `advisingSlots.service.js`, `advisingValidation.service.js`, `advisingSchedule.service.js` (existing) | `components/draft/SlotPicker.jsx`, `ValidationIssuesPanel.jsx`; he owns `DraftEditorPage.jsx` |
| Draft courses, mandatory courses, hours | 063, 071-073 | Abdelrahman Ossama | `advising-courses.routes.js` (`/api/advising-courses`) | `advisingCourses.service.js` | `components/draft/MandatoryCoursesPanel.jsx`, `CreditHoursSummary.jsx` |
| Eligible courses | 070 | Zeiad | `eligible-courses.routes.js` (`/api/eligible-courses`) | `eligibleCourses.service.js` | `components/draft/EligibleCoursesPanel.jsx` |
| Mandatory-course removal | 064-069 | Abdelrahman Ossama | `mandatory-removals.routes.js` (`/api/mandatory-removals`) | `mandatoryRemoval.controller.js`, `mandatoryRemoval.service.js`, `MandatoryRemovalRequest.js` | `api/mandatoryRemovals.js`, `pages/mandatoryRemovals/` |
| Advising summary, allowance, bachelor project | 059, 060 | Abdulrahman Mohamed | `advising-students.routes.js` (existing), `bachelor-projects.routes.js` (`/api/bachelor-projects`) | `creditRules.service.js` (`allowedCreditHours`), `bachelorProject.service.js` | `AdvisingStudentDetailsPage.jsx` (existing), `pages/bachelorProjects/` |
| Extra hours: advisor and Coordinator | 083-087, 095, 096 | Eslam | `extra-hours.routes.js` (`/api/extra-hours`) | `extraHours.controller.js`, `extraHours.service.js`, `ExtraHoursRequest.js` | `api/extraHours.js`, `pages/extraHours/` |
| Extra hours: student settlement | 088, 090-094, 097 | Omar Ahmed | `my-extra-hours.routes.js` (`/api/my-extra-hours`) | `myExtraHours.controller.js`, `payment.service.js`, `receiptPdf.service.js`, `FinancialRecord.js` | `api/myExtraHours.js`, `pages/myExtraHours/` |
| Financial reversals | 102 | Omar Ahmed | `financial-reversals.routes.js` (`/api/financial-reversals`) | `reversal.service.js` | `pages/financialRecords/ReversalDialog.jsx` |
| Financial records | 098-101, 127 | Omar Elhousseiny | `financial-records.routes.js` (`/api/financial-records`) | `financialRecord.controller.js`, `financialRecord.service.js` | `api/financialRecords.js`, `pages/financialRecords/` |
| Schedule activity history | 123-126 | Omar Elhousseiny | `schedule-activity.routes.js` (`/api/schedule-activity`) | `scheduleActivity.controller.js`, `scheduleActivity.service.js` (`recordScheduleActivity`), `ScheduleActivity.js`, `utils/csvExport.js` | `api/scheduleActivity.js`, `pages/scheduleActivity/` |
| Pending-work dashboard | 122 | Omar Elhousseiny | `dashboard.routes.js` (`/api/dashboard`) | `dashboard.controller.js`, `dashboard.service.js` | `pages/dashboard/PendingWorkPage.jsx` |
| Graduation plans, plan decision | 103-107, 113 | Zeiad | `graduation-plans.routes.js` (`/api/graduation-plans`) | `graduationPlan.controller.js`, `graduationPlan.service.js`, `GraduationPlan.js` | `api/graduationPlans.js`, `pages/graduationPlans/` |
| Exit exams | 108, 109 | Zeiad | `exit-exams.routes.js` (`/api/exit-exams`) | `exitExam.controller.js`, `exitExam.service.js`, `ExitExamRequest.js` | `api/exitExams.js`, `pages/exitExams/` |
| Graduation lists, student views | 110-112, 114, 115 | Abdulrahman Mohamed | `graduation-reviews.routes.js` (`/api/graduation-reviews`), `my-graduation.routes.js` (`/api/my-graduation`) | `graduationReview.service.js`, `myGraduation.service.js` | `api/graduationReviews.js`, `pages/graduationReviews/`, `pages/myGraduation/` |
| Notifications for Coordinators | 120 | Eslam | `notifications.routes.js` (existing) | calls `notifyEvent` where each action happens (the events are already in the catalogue) | none |
| Duplicate offerings | 024 | Aly | `offering-duplication.routes.js` (`/api/offering-duplication`) | `offeringDuplication.controller.js`, `offeringDuplication.service.js` | `pages/offerings/DuplicateOfferingsPage.jsx` |
| Advising-deadline reminders | 121 | Aly | none (job) | `server/src/jobs/index.js` (runner), `reminders.job.js`, `ReminderLog.js` | none |
| Probation warning email | 118 | Abdulrahman Mohamed | none (job) | `server/src/jobs/probationWarning.job.js` | none |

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

| Group    | Components and helpers                                                                                                                                                                                                                               |
| -------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Layout   | `PageContainer`, `PageHeader` (title, description, status chips, actions), `SectionCard`, `DetailsList`, `StatCard`, `WorkflowStepper`                                                                                                               |
| Lists    | `DataTable` (columns, loading, empty and error states, row click, pagination), `FilterBar` (search that waits while typing, filters, clear), `useUrlListState` (search, filters and page kept in the URL)                                            |
| Feedback | `StatusChip` (the single mapping from every status to a colour; add statuses in `ui/statusTone.js`), `useNotify` (success and error messages), `ConfirmDialog`, `FormDialog`, `EmptyState`, `ErrorState` (with retry), `LoadingState`, `InlineAlert` |
| Forms    | `FormActions` (Cancel and Save in the same place and order); `getErrorMessage` and `getFieldErrors` for server errors                                                                                                                                |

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
