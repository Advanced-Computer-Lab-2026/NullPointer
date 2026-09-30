# Project structure: what everything is and what it is for

This repo is a monorepo: one Git repository with two apps.
`server/` is the backend (Node + Express + Mongoose, talking to MongoDB Atlas) and `client/` is the frontend
(React + Vite). Everything is plain JavaScript (no TypeScript). Only the shared basics exist so far. **Feature code is added by whoever implements
the requirement**, following the "How to add a feature" steps at the bottom.

Folders that contain only a `.gitkeep` file are intentionally empty. Put your files in them and leave the `.gitkeep` alone.

## Root

| Item | What it is / what it is for |
|---|---|
| `package.json` | Root scripts only: `npm run install:all` (install everything), `npm run dev` (start server + client together), `npm test`, `npm run build`, `npm run format`. |
| `server/` | The backend app (own `package.json`). |
| `client/` | The frontend app (own `package.json`). |
| `docs/` | Team documentation (this file, Atlas setup, and later the database schema and API notes). |
| `.github/` | GitHub settings: pull request template and the CI workflow that runs tests and builds on every PR. |
| `.gitignore` | Files Git must never track (`node_modules`, `.env`, build output). |
| `.editorconfig`, `.prettierrc` | Shared formatting rules so everyone's code looks the same. Run `npm run format` before committing. |
| `README.md` | Quick start, plus the sections the course requires for the Sprint 2 README. |
| `CONTRIBUTING.md` | Branching and pull request rules. Read it before your first branch. |

## server/ (backend)

| Path | What it is / what it is for |
|---|---|
| `.env.example` | Template for `server/.env` (database link, JWT secret, port). Copy it to `.env` and fill it in. **Never commit `.env`.** |
| `package.json` | Backend dependencies and scripts (`npm run dev` uses nodemon to restart on save, `npm test`). |
| `src/server.js` | Entry point. Connects to MongoDB Atlas, then starts Express. |
| `src/app.js` | Builds the Express app: security headers, CORS, JSON parsing, routes, error handling. Shared, edit rarely. |
| `src/config/env.js` | Reads and checks environment variables. Import `env` from here instead of using `process.env`. |
| `src/config/db.js` | The MongoDB Atlas connection. |
| `src/routes/` | **URL definitions.** One file per area, named `<name>.routes.js`, is mounted automatically at `/api/<name>` (for example `students.routes.js` becomes `/api/students`). A route file only wires a URL and its middleware to a controller function. `health.routes.js` is the working example. |
| `src/controllers/` | *(empty)* Receive the request, call a service, send the response `{ success: true, data }`. No business rules here. |
| `src/services/` | *(empty)* The real logic: business rules, database queries, calling other services (email, PDF). No `req` or `res` here. |
| `src/models/` | *(empty)* Mongoose models (the database collections). One file per model, for example `Course.js`. |
| `src/middleware/` | Code that runs before controllers. `notFound.js` (unknown URL to 404) and `errorHandler.js` (every error to a JSON reply) exist. Add `authenticate` (checks the login token) and `authorize` (checks the role) here when the login feature is built. |
| `src/utils/` | Small helpers with no business meaning. `ApiError.js` (throw errors with a status code) and `asyncHandler.js` (lets async controllers throw safely) exist. |
| `seeds/` | *(empty)* Scripts that fill the database with test data (users, courses...) so everyone can test their feature. |
| `tests/` | Automated backend tests (Vitest + Supertest). `health.test.js` is the example. Files end with `.test.js`. |

Request flow: **route -> (middleware) -> controller -> service -> model -> MongoDB**. Errors are thrown with
`ApiError` and caught by `errorHandler.js`.

### Installed backend packages
`express` web framework, `mongoose` MongoDB models, `dotenv` loads `.env`, `cors` lets the frontend call the API,
`helmet` security headers, `morgan` request logging, `jsonwebtoken` login tokens, `bcryptjs` password hashing,
`zod` validating request bodies, `nodemailer` sending emails (OTP, advisor notices), `multer` file upload (CSV import),
`csv-parse` reading CSV files, `pdfkit` generating PDFs (transcript, printed schedule), `express-rate-limit` limiting
repeated requests (login, OTP). Dev only: `nodemon` auto-restart, `vitest` + `supertest` tests.

## client/ (frontend)

| Path | What it is / what it is for |
|---|---|
| `.env.example` | Optional frontend settings (API address). Not needed in normal development. |
| `package.json` | Frontend dependencies and scripts: `npm run dev` (dev server), `npm run build`, `npm run lint`, `npm run preview`. |
| `.oxlintrc.json` | Lint rules used by `npm run lint` (catches React mistakes such as wrong hook usage). |
| `vite.config.js` | Vite settings. Forwards `/api` requests to the backend on port 5000 so there are no CORS problems. |
| `index.html` | The single HTML page React mounts into. |
| `src/main.jsx` | Entry point: wraps the app in the MUI theme and the router. Shared, edit rarely. |
| `src/App.jsx` | The list of pages: one `<Route>` per page. Add your page's route here. |
| `src/theme.js` | The shared MUI theme (colours, fonts). Change the look here, not per page. |
| `src/index.css` | Global CSS only. |
| `src/api/` | Talking to the backend. `http.js` is the shared axios instance (adds the login token, gives `getErrorMessage`). Add one file per area for its calls, for example `courses.js` with `getCourses()`. |
| `src/pages/` | **One file per screen** (route target), for example `CoursesPage.jsx` (files that contain JSX use `.jsx`, all others `.js`). Group in subfolders when an area has several pages. `HomePage.jsx` is a temporary status page. |
| `src/components/` | *(empty)* Reusable UI pieces used by more than one page (tables, dialogs, forms, the weekly calendar). |
| `src/layouts/` | *(empty)* Page frames such as the sidebar and top bar shown around pages. |
| `src/context/` | *(empty)* React contexts for app-wide state, mainly the logged-in user. |
| `src/hooks/` | *(empty)* Reusable React hooks (custom `use...` functions). |
| `src/routes/` | *(empty)* Route guards, for example a `ProtectedRoute` that redirects users without the right role. |
| `src/utils/` | *(empty)* Small helper functions and constants (date formatting, role names). |

### Installed frontend packages
`react` + `react-dom` UI library, `vite` dev server and build, `react-router-dom`
pages and navigation, `axios` HTTP calls, `@mui/material` + `@mui/icons-material` + `@emotion/*` ready-made UI
components and icons (all pages should use these so the UI stays consistent), `dayjs` date and time handling,
`oxlint` linting (`npm run lint`).

## docs/
| File | What it is |
|---|---|
| `PROJECT_STRUCTURE.md` | This file. Update it when you add a new top-level folder. |
| `ATLAS_SETUP.md` | How to create and connect the MongoDB Atlas database. |

Add `schema.md` (database design) and `api.md` (endpoint list) here when they exist.

## How to add a feature (checklist)

**Backend** (for example "course catalogue")
1. `src/models/Course.js` defines the Mongoose model. If a model changes later, say so in your PR.
2. `src/services/course.service.js` holds the logic and database queries; throw `ApiError` for problems.
3. `src/controllers/course.controller.js` calls the service and replies `{ success: true, data }`.
4. `src/routes/courses.routes.js` defines URLs, and adds `authenticate` and `authorize(...)` once they exist. It is mounted at `/api/courses` automatically.
5. Validate request bodies with `zod` before the controller runs.
6. Add `seeds/` data and a test in `tests/` if your feature needs them.

**Frontend**
1. `src/api/courses.js` for the API calls (use `http` from `api/http.js`).
2. `src/pages/courses/CoursesPage.jsx` for the screen (use MUI components).
3. Add a `<Route>` for it in `src/App.jsx`.
4. Anything reused by other pages goes in `src/components/`.

**Rules**
- Every API reply has one of these shapes (lists also include `meta`):
  `{ "success": true, "data": ... }`, `{ "success": true, "data": [...], "meta": { "page": 1, "limit": 20, "total": 57, "pages": 3 } }`
  or `{ "success": false, "message": "...", "details": [{ "path": "email", "message": "Required" }] }`.
- Check permissions on the server, not only in the UI.
- A requirement only counts when the frontend, backend and database changes all work together.
