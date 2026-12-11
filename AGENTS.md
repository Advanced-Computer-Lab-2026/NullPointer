# AGENTS.md - core rules (always read; kept short on purpose)

Applies to Claude Code, Copilot, Cursor, Codex, Gemma and humans.
Project: University Scheduling System (USS). The main app is MERN, plain JavaScript (ES modules, no TypeScript). The separate AI backend lives in `ai/` and uses Python.

## Load only what your task needs

Read this file, then ONLY the row(s) matching your task. Do not read other files "just in case". Use grep and read the relevant section of a doc, not the whole doc. Do not re-read a file already in context.

| Your task | Also read |
| --- | --- |
| Small fix or question | Nothing else |
| Backend code (`server/`) | `docs/agents/backend.md`; `docs/SERVER_HELPERS.md` only for the helper you use; `docs/schema.md` only for the model you touch |
| AI backend (`ai/`) | `docs/agents/ai.md` |
| Node-to-AI integration (`server/` and `ai/`) | `docs/agents/backend.md` and `docs/agents/ai.md`; each owner reads only the parts needed for their side |
| Terms, deadlines, term admin | `docs/agents/domain-rules.md` |
| Frontend code (`client/`) | `docs/agents/frontend.md`; only the needed recipe in `docs/UI_GUIDE.md` |
| Tests, QA run, QA log | `docs/agents/qa.md` |
| Multi-agent work, `FFAT:`, review, handoff | `docs/agents/pipeline.md` |
| Database connection | `docs/ATLAS_SETUP.md` |
| Continuing or changing an existing feature | `codex-agent-notes/context.md` and that feature's log in `codex-agent-notes/features/` only |
| Cannot find where a file lives | `docs/PROJECT_STRUCTURE.md` |

Priority: current user instruction > approvals recorded in `context.md` > these docs. Notes can be stale; verify against source.

## Hard rules

1. No git commands that change state (`add`, `commit`, `checkout`, `push`, `revert`, `reset`, ...). The developer commits.
2. No `.env` edits, seeds, DB changes or resets unless the task says so. Never open or expose secrets. Node reads config through `server/src/config/env.js`; Python reads its own environment through a config module in `ai/`. The existing `ai/.env` is private runtime configuration, not an agent instruction file.
3. Edit only files the task names. Default scope is `server/`; `ai/` belongs to the AI backend owner and `client/` to frontend work. Do not edit `docs/` unless asked. No refactors or dependency changes.
4. Shared files belong to the Scrum Master (Wave 0): `constants.js` (including its Sprint 2 block), `notificationEvents.js`, `notification.service.js`, `workflowState.service.js`, `theme.js`, `src/ui/*`, `App.jsx`, `navItems.js`. Need a change? Say so, do not edit.
5. Unclear business rule: ask the user before coding. Reuse approvals already recorded; do not ask twice.
6. New files use LF endings. If an edit fails once, rewrite the whole file.
7. No emojis or emoticons in code, logs, docs or UI text.
8. On any failure: stop, report the evidence, never mark a skipped or unrun check as passed.

## Style and commands

Node 20+. `npm run dev:server` for development. Prettier: 2 spaces, single quotes, semicolons, trailing commas, 100 columns. Format only changed files (the root format command also writes `docs/`).

For AI features, one AI backend owner handles `ai/`. The existing backend developer owns any `server/` endpoint that calls it. Agree on a small request/response contract before cross-service implementation; hand off a summary, not source files. Do not create extra agents for AI-only work.

## Verify before finishing

Run the checks for the area you changed and report each real result:

```
Backend:  node --check <changed file>;  npm --prefix server test
Frontend: npm --prefix client run lint; npm --prefix client run check:ui; npm --prefix client test; npm --prefix client run build
AI backend: run the configured syntax, lint and test checks in `ai/`; report any check that is not yet configured as unrun
```

Run all of them for `FFAT:` or cross-area work. All must pass. For a PR, attach a light-mode screenshot of every new or changed page and fill the whole template.

Finish by stating fulfilled requirements, checks run, and unresolved limitations.
