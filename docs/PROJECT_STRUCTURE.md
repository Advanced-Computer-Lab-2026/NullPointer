# Project structure: what everything is and what it is for

This repo is a monorepo: one Git repository with two apps.
`server/` is the backend (Node + Express + Mongoose, talking to MongoDB Atlas) and `client/` is the frontend
(React + Vite). Everything is plain JavaScript (no TypeScript).

The shared foundation exists: login, the `User` and `Student` models, role checks, the app shell and seed accounts.
**Everything else is added by whoever implements the requirement**, following the "How to add a feature" steps at the bottom.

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

## server/ (backend)

| Path                      | What it is / what it is for                                                                                                                                                                                                                                                                                                                                                                                                 |
| ------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.env.example`            | Template for `server/.env` (database link, JWT secret, port, seed password). Copy it to `.env` and fill it in. **Never commit `.env`.**                                                                                                                                                                                                                                                                                     |
| `package.json`            | Backend dependencies and scripts (`npm run dev` restarts on save via nodemon, `npm test`, `npm run seed`).                                                                                                                                                                                                                                                                                                                  |
| `src/server.js`           | Entry point. Connects to MongoDB Atlas, then starts Express.                                                                                                                                                                                                                                                                                                                                                                |
| `src/app.js`              | Builds the Express app: security headers, CORS, JSON parsing, routes, error handling. Shared, edit rarely.                                                                                                                                                                                                                                                                                                                  |
| `src/config/env.js`       | Reads and checks environment variables. Import `env` from here instead of using `process.env`.                                                                                                                                                                                                                                                                                                                              |
| `src/config/db.js`        | The MongoDB Atlas connection.                                                                                                                                                                                                                                                                                                                                                                                               |
| `src/config/constants.js` | Shared enums and rules: `ROLES`, email domains, student ID format, majors. Add new shared values here.                                                                                                                                                                                                                                                                                                                      |
| `src/routes/`             | **URL definitions.** One file per area, named `<name>.routes.js`, is mounted automatically at `/api/<name>` (`students.routes.js` becomes `/api/students`). A route file only wires a URL and its middleware to a controller function. Existing: `health.routes.js`, `auth.routes.js`, `advising-students.routes.js` (advising students: list, search, filter and details, REQ-050 to 053), `profile.routes.js` (the logged-in user's own profile, REQ-004), `notifications.routes.js` (REQ-005). |
| `src/controllers/`        | Receive the request, call a service, send `{ success: true, data }`. No business rules here. Existing: `auth.controller.js`, `advisingStudents.controller.js` (REQ-050 to 053), `profile.controller.js` (the logged-in user's own profile, REQ-004), `notifications.controller.js` (REQ-005).                                                                                                                                                |
| `src/services/`           | The real logic: business rules, database queries, calling other services (email, PDF). No `req` or `res` here. Existing: `auth.service.js`, `advisingStudents.service.js` (REQ-050 to 053), `profile.service.js` (the logged-in user's own profile, REQ-004), `notification.service.js` (REQ-005; also exports `createNotification()` for other features).                                                                                   |
| `src/models/`             | Mongoose models (the database collections), one file per model. Existing: `User.js` (login identity of all 5 roles), `Student.js` (student academic profile), `RevokedToken.js` (logged-out login tokens, REQ-003), `Notification.js` (in-app notifications, REQ-005). See `docs/schema.md`.                                                                                                                                |
| `src/middleware/`         | Code that runs before controllers. `authenticate` (valid, not logged-out login token required; sets `req.user` and `req.token`), `authorize(...roles)` (only these roles), `validate(joiSchema)` (checks the request body), `notFound`, `errorHandler`.                                                                                                                                                                     |
| `src/utils/`              | Small helpers. `ApiError` (throw errors with a status code), `asyncHandler` (lets async controllers throw safely), `jwt` (sign and verify tokens; every token has a unique id), `password` (hash and compare).                                                                                                                                                                                                              |
| `seeds/`                  | Scripts that fill the database with test data. `npm run seed` runs every `NN-name.seed.js` in order; `01-users.seed.js` creates the test accounts, `02-notifications.seed.js` (REQ-005), `03-advising-reasons.seed.js` (sample advising reasons for testing the advising-students filter, REQ-052). Add the next free number (`04-...`) for your own data and keep them safe to run twice.                                                                                                                                                          |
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
| `src/api/`        | Talking to the backend. `http.js` is the shared axios instance (adds the login token, logs the user out when the token expires, gives `getErrorMessage`). `auth.js` has the login, logout and current-user calls. `advisingStudents.js` has the advising students calls: list, search, filter and details (REQ-050 to 053), `profile.js` (the logged-in user's own profile, REQ-004), `notifications.js` (REQ-005). Add one file per area, for example `courses.js` with `getCourses()`. |
| `src/pages/`      | **One file per screen**, for example `CoursesPage.jsx` (files that contain JSX use `.jsx`, all others `.js`). Group in subfolders when an area has several pages. Existing: `auth/LoginPage.jsx`, `HomePage.jsx`, `NotFoundPage.jsx`, `advisingStudents/AdvisingStudentsPage.jsx` (list with search and filters, REQ-050 to 052), `advisingStudents/AdvisingStudentDetailsPage.jsx` (one student's details, REQ-053), `profile/ProfilePage.jsx` (the logged-in user's own profile, REQ-004), `notifications/NotificationsPage.jsx` (REQ-005).                                     |
| `src/components/` | Reusable UI pieces used by more than one page (tables, dialogs, forms, the weekly calendar). Existing: `ForgotPassword.jsx`, `NotificationBell.jsx` (unread count bell in the top bar, REQ-005).                                                                                                                                                                                                                                               |
| `src/layouts/`    | The frame around logged-in pages. `AppLayout.jsx` (top bar with `NotificationBell` + sidebar); `navItems.js` lists the sidebar links and which roles see them.                                                                                                                                                                                                                                                                                 |
| `src/context/`    | App-wide state. `AuthContext.js` + `AuthProvider.jsx` hold the logged-in user and the login/logout functions.                                                                                                                                                                                                                                                                                                                                  |
| `src/hooks/`      | Reusable hooks. `useAuth.js` gives any component `{ user, login, logout }`.                                                                                                                                                                                                                                                                                                                                                                    |
| `src/routes/`     | Route guards. `ProtectedRoute.jsx` sends people who are not logged in to `/login`, and can limit a page to certain roles.                                                                                                                                                                                                                                                                                                                      |
| `src/utils/`      | Small helpers and constants. `constants.js` has `ROLES` and `ROLE_LABELS`.                                                                                                                                                                                                                                                                                                                                                                     |

### Installed frontend packages

`react` + `react-dom` UI library, `vite` dev server and build, `react-router-dom` pages and navigation, `axios` HTTP
calls, `@mui/material` + `@mui/icons-material` + `@emotion/*` ready-made UI components and icons (all pages should use
these so the UI stays consistent), `dayjs` date and time handling, `oxlint` linting (`npm run lint`).

## docs/

| File                   | What it is                                                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `PROJECT_STRUCTURE.md` | This file. Update it when you add a new top-level folder.                                                          |
| `schema.md`            | The database design: every collection, key fields and relationships. Update it in the same PR as any model change. |
| `ATLAS_SETUP.md`       | How to create and connect the MongoDB Atlas database.                                                              |

## Logging in while developing

Run `npm run seed` once (see the README). It creates one administrator (`admin@guc.edu.eg`), one coordinator
(`coordinator@guc.edu.eg`), five advisors (`advisor1@guc.edu.eg` to `advisor5@guc.edu.eg`), ten advising students and
two normal students (emails like `ahmed.hassan@student.guc.edu.eg`). All use the password set in `SEED_PASSWORD`
(default `Password123!`). Sign in as the role you are building for.

## How to add a feature (checklist)

**Backend** (for example "course catalogue")

1. `src/models/Course.js` defines the Mongoose model. Check `docs/schema.md` first and update it with your change.
2. `src/services/course.service.js` holds the logic and database queries; throw `ApiError` for problems.
3. `src/controllers/course.controller.js` calls the service and replies `{ success: true, data }`.
4. `src/routes/courses.routes.js` defines the URLs. Protect them: `router.post('/', authenticate, authorize(ROLES.COORDINATOR), validate(schema), controller.create)`. It is mounted at `/api/courses` automatically.
5. Add `seeds/02-courses.seed.js` if others need data to test your feature, and a test in `tests/` for the tricky rules.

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
