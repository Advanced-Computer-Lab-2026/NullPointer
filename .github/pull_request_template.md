## Requirement(s)
REQ-___ (Jira story, e.g. USS-__)

## What changed
- [ ] Database (models / seeds)
- [ ] Backend (routes / controller / service)
- [ ] Frontend (pages / components)

## How to test
1.
2.

## Screenshots
New or changed pages in light mode (and a dialog or error state if the page has one):

## Checklist
- [ ] Works end to end: frontend, backend and the database change are all visible
- [ ] Branched from the latest `dev` and this PR targets `dev`
- [ ] No `.env` or secrets committed
- [ ] `docs/` updated if I added a model, endpoint or folder
- [ ] Someone other than me will review this

## UI checklist (frontend changes)
- [ ] Built from a recipe in `docs/UI_GUIDE.md`; imports only from `src/ui`; no hex colours or inline styles
- [ ] Loading, empty and error states each checked on screen
- [ ] Every action shows a success or error message; destructive actions ask for confirmation
- [ ] Statuses use `StatusChip`; the page has a clear title and one-line description
- [ ] Looks right in light and dark mode and at phone width
- [ ] `npm run lint`, `npm run check:ui`, `npm test` and `npm run build` pass in `client/`
