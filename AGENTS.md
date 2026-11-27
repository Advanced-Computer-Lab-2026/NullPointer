# AGENTS.md - rules for every AI tool working in this repo

Read this file first. It applies to Claude Code, Copilot, Cursor, Gemma and any other assistant. Humans follow it too.
Project: Wovn, the University Scheduling System (USS), MERN, plain JavaScript. Full structure: `docs/PROJECT_STRUCTURE.md`.
Database: `docs/schema.md`. UI: `docs/UI_GUIDE.md`.

## Hard rules

1. Do not run `git add`, `git commit`, `git checkout`, `git push` or any command that changes git history. The developer makes the commits.
2. Do not touch `.env` files, run seeds, or change the database unless the task says so.
3. Work only inside the files your task names. Shared files (`constants.js`, `notificationEvents.js`, `notification.service.js`, `workflowState.service.js`, `theme.js`, `src/ui/*`, `App.jsx`, `navItems.js`) belong to the Scrum Master (Wave 0). If you need a change there, say so instead of editing.
4. New files use LF line endings. If an edit fails once, rewrite the whole file.
5. Finish by running the verify commands below and report the result. Stop and report if something fails; do not paper over it.

## Backend rules (server/)

- Flow: route -> middleware (`authenticate`, `authorize`, `validate`) -> controller -> service -> model. No `req`/`res` in services.
- A route file `server/src/routes/<name>.routes.js` is mounted at `/api/<name>`. One owner per route file.
- Reply shape is `{ success, data, meta? }`; errors use `ApiError`. Lists return `meta: { page, limit, total, pages }`.
- Validate input with Joi. Check the role on the server for every endpoint.
- Seat counts change atomically on `Offering.slots` (`assignedCount`). A change that touches several documents (swap, slot change, payment, refund) runs inside `runInTransaction()`.
- A change a user must hear about calls `notifyEvent('<event.key>', { users, actor, requestId, ... })` AFTER it is saved and outside any transaction. Events live in `config/notificationEvents.js`; ask the Scrum Master for a new one.
- Never write `workflowStatus` or `blockingStep` by hand. Add one rule file in `services/workflowRules/` for your area and call `recomputeWorkflowState(studentId)` after your action.
- Lists use `parsePage()` and `paginate()` from `utils/pagination.js` and reply `{ items, meta: { page, limit, total, pages } }`.
- Bachelor term (REQ-060): anything that adds a course to a student's term or counts its hours calls `bachelorTermOf()` (`services/bachelorTerm.js`). In that term the schedule holds only the bachelor project and its approved courses. Rule: `docs/schema.md`, decision 22.
- Constants and statuses come from `server/src/config/constants.js`; never repeat the strings. Do not edit the Sprint 2 block there; ask.
- Usage and test snippets for all of these helpers: `docs/SERVER_HELPERS.md`.
- Every endpoint gets a Vitest test in `server/tests/`.

## Frontend rules (client/)

The UI/UX is graded in Sprint 2 (UX 60, UI 20 and 20 for a flow where every earlier requirement still works), and a Product Manager judges it by eye.
So the rules below are strict.

1. Import UI pieces ONLY from `src/ui` (`import { PageHeader, DataTable, StatusChip } from '../../ui'`). Do not build your own table, dialog, snackbar or status colour.
2. Colours, fonts and spacing come from `src/theme.js`. No hex colours, no `style={{ }}`, no colour literals in `sx`. Use theme names: `primary.main`, `text.secondary`, `success.main`, `divider`.
3. Every page: `PageContainer` > `PageHeader` (title, one-line description, actions) > `SectionCard`s (flat, numbered sections). Pick the recipe in `docs/UI_GUIDE.md` (list, details, form, request and decision, dashboard) and copy its structure.
4. Every data view handles loading, empty and error. `DataTable` does it for tables; use `LoadingState`, `EmptyState`, `ErrorState` (with retry) otherwise.
5. Every action that changes data ends with `useNotify()` success or error, and disables its button while it runs (`loading` prop).
6. Every destructive or irreversible action (delete, reject, withdraw, reverse, pay) uses `ConfirmDialog` that says what will happen. Never `alert()` or `window.confirm()`.
7. Every status shown to a user is a `<StatusChip status="..." />`.
8. Navigation: the layout adds breadcrumbs automatically (there is no Back button; the breadcrumb is the way back) and the tab strip of a tab group. Every dialog and form has a visible Cancel. Do not rely on the browser Back button. Read `docs/UI_GUIDE.md` 2.1 (UI revamp rules) before changing a page.
9. A page is added in your own area file `src/areas/<area>.jsx` (`routes`, `navItems`, optional `homeWidgets`). Do not edit `App.jsx` or `navItems.js`.
10. Server errors shown to users use `getErrorMessage()` (`api/http.js`); field errors use `getFieldErrors()` (`utils/formErrors.js`).
11. Texts: sentence case, plain words, say what happened and what to do next ("Could not save. Check the highlighted fields."). No "Error 400".
12. Open `/ui-kit` in development to see every component. It is hidden by default: add `VITE_SHOW_UI_KIT=true` to
    `client/.env.local` and restart `npm run dev`.
13. Weekly schedules are drawn ONLY by the shared timetable (`WeeklyCalendar`, `WeeklySchedule` or `Timetable` from `src/ui`). Never build another grid of days and slots.
14. The product is called Wovn. Use `APP_NAME` / `APP_TAGLINE` from `src/ui` instead of typing the name, and never show "University Scheduling System" in the UI.

## Verify before you finish

```
npm --prefix client run lint
npm --prefix client run check:ui
npm --prefix client test
npm --prefix client run build
npm --prefix server test
```

All must pass. In the pull request, add a screenshot of every new or changed page (light mode) and fill the whole template.
