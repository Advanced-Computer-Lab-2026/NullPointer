# How we work

This file is for everyone who changes the code: the NullPointer team and outside contributors. Rules that only apply to
the team are in [Team rules](#team-rules-nullpointer-members).

## Branches
- `main`: always working; this is what gets evaluated. Only the Scrum Master merges `dev` into it.
- `dev`: integration branch. Every feature branch starts from it and returns to it.
- `feature/REQ-<number>-<short-name>`, for example `feature/REQ-022-course-offering`. One requirement per branch is the default.
  Bug fixes: `fix/REQ-<number>-<short-name>`. Branches are about work, not people.
- Work that belongs to no requirement (dependency updates, performance, wording): `fix/<short-name>` or `chore/<short-name>`, for example `fix/code-splitting`.
- **Several requirements in one branch** is allowed only when they are closely related (they share a model or a page, or they cannot be tested separately). Write every number after a single `REQ-`, in ascending order, using the three-digit number, then the short name:
  `feature/REQ-022-023-course-offering`, `feature/REQ-028-029-030-schedule-templates`.
  The same rule applies to `fix/` branches.
- A branch holds at most 3 requirements. If it needs more, or the requirements are unrelated, split it into separate branches. Never bundle requirements just for convenience.

Nobody pushes directly to `main` or `dev`. Never `git push --force`, never rebase shared branches.

## Daily flow
```bash
git checkout dev && git pull
git checkout -b feature/REQ-022-course-offering
# work and commit often; each commit should be a real step (model, endpoint, page, fix)
git push -u origin feature/REQ-022-course-offering
# open a Pull Request into dev
```
- PR title: `REQ-022: Implement course offering creation`. For a multi-requirement branch list all of them: `REQ-022, REQ-023: Implement course offering creation and viewing`. The PR description lists each requirement with its own "how to test" steps.
- Commit messages start with the requirement that commit works on (`REQ-022: add Offering model`). If a commit truly serves several, list them (`REQ-022, REQ-023: ...`). This is how the Product Manager traces who did what. Work outside a requirement starts with `fix:`, `chore:` or `docs:`.
- Merge a multi-requirement branch only when every requirement in it works end to end. If one is blocked, tell the Scrum Master instead of merging it half-finished.
- Someone else reviews and approves; never approve your own PR. Merge with a normal merge commit (no squash, no rebase), then delete the branch.
- Before opening a PR: merge `dev` into your branch and run everything CI runs, then try the feature in the browser:
  ```bash
  npm run format
  npm --prefix client run lint && npm --prefix client run check:ui
  npm --prefix client test && npm --prefix client run build
  npm --prefix server test
  ```
- A requirement counts only when frontend, backend and database all work. Test the whole path.

## Code conventions
- Follow [docs/PROJECT_STRUCTURE.md](docs/PROJECT_STRUCTURE.md): where each kind of file goes, and the "How to add a feature" checklist. The code style is summarised in the README and written in full in [AGENTS.md](AGENTS.md) and [docs/UI_GUIDE.md](docs/UI_GUIDE.md).
- Shared files (`server/src/app.js`, `server/src/config`, `client/src/main.jsx`, `client/src/theme.js`) are edited rarely, in small PRs.
- API replies are `{ success: true, data }` or `{ success: false, message }`.
- Protect endpoints on the server (`authenticate` + `authorize`), not only in the UI.
- Update `docs/` when you add something the team must know (a model, an endpoint, a top-level folder).
- Run `npm run format` before committing. Never commit `.env`.

## Reporting a bug
Open an issue with: what you did, what you expected, what happened, and the account (role) you used. Check the
[Known issues](README.md#known-issues) list in the README first: the problem may already be listed.

## Code of conduct
Be respectful in issues, reviews and comments. Review the change, not the person.

## Team rules (NullPointer members)
These rules come from the course and apply to the team only.
- Only the Scrum Master merges `dev` into `main`.
- `REPORTS` is a branch for weekly meeting reports only.
- Everyone needs at least 3 meaningful commits per sprint (one-line or cosmetic edits do not count).
- Releasing to `main`: about 3 days before each deadline, freeze `dev`, test everything together on one laptop, fix, then merge `dev` into `main`. Never leave this to the last day.
