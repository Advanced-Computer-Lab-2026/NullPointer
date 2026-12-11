# Ask Wovn: AI service and backend contract

## What changed and why

- `server/src/routes/ask-wovn.routes.js` exposes an authenticated question endpoint to all five USS roles and an Administrator-only confirmation endpoint.
- `server/src/controllers/ask-wovn.controller.js` returns the normal `{ success, data }` response.
- `server/src/services/askWovn.service.js` owns the bounded agent loop. It validates model arguments, applies a role-specific tool allowlist, calls existing Node services and supplies fixed UI source paths. It also owns account-status proposals and confirmations.
- `server/src/config/env.js` supplies `AI_URL`, defaulting to `http://127.0.0.1:8001`.
- `ai/config.py`, `ai/agent.py`, `ai/server.py`, and `ai/requirements.txt` add the model decision service using LangChain with OpenAI or Anthropic. LangGraph is unnecessary because Node owns the short, sequential tool loop and permission boundary.
- The AI Python environment is separate from npm. Python 3.14 is required for the configured checks and local environment. Runtime packages in `ai/requirements.txt` are `langchain-openai` 1.x, `langchain-anthropic` 1.x and `python-dotenv` 1.x; their dependencies supply LangChain Core. Development checks use Ruff and Coverage when installed in `ai/.venv`.
- `server/tests/ask-wovn.test.js` covers authentication, validation, role-scoped reads, account-status proposals and confirmation safeguards.

The assistant reads through existing Node services. It can also prepare selected common actions, each requiring a separate explicit confirmation before Node calls a write service. Python has no database connection or USS credential. Node does not pass the browser bearer token or provider key to Python.

## Frontend API

Send `POST /api/ask-wovn` to the Node backend with the usual `Authorization: Bearer <session token>` header and JSON body:

```json
{ "question": "When is my next lab and where?", "history": [] }
```

The question must contain 1 to 1000 characters. A successful response is:

```json
{
  "success": true,
  "data": {
    "answer": "Your next lab is ...\n\nSources: [Open page](/my-schedule)",
    "sources": ["/my-schedule"]
  }
}
```

Render `answer` as Markdown and each `sources` path as a link. Source paths are relative to the frontend origin. The browser sends up to 12 prior user and assistant text messages with each question, scoped to the signed-in account's chat. Node validates and forwards this bounded history; the Python service itself remains stateless. Earlier answers provide conversational reference, while live facts and proposed actions require fresh role-allowed service lookups. HTTP errors use the existing `{ success: false, message }` shape: 400 invalid question, history or tool arguments, 401 unauthenticated, 403 unauthorized role, and 503 AI service/provider unavailable or invalid tool decision.

For a proposed action, the response also includes `confirmation: { token, summary, expiresAt }`. The browser shows `summary` in a confirmation dialog. Only an explicit click sends `POST /api/ask-wovn/confirm` with `{ "token": "..." }`. Node binds the five-minute signed token to the user and action arguments, claims it once in the TTL token registry, rechecks the role and current state, then calls the existing service. A new question, chat clear or account switch discards the pending token. Other writes remain on their normal pages.

## Available tools by role

| Role | Available reads | Confirmed action |
| --- | --- | --- |
| Normal student | Visible schedule, notifications, profile, swap terms and destinations | Submit an eligible swap request; mark own notifications read |
| Advising student | Visible schedule, notifications, profile, academic history, preferences, wallet, slot requests, payment and extra-hours records, accepted plan, exit-exam requests | Submit a slot-change request; mark own notifications read |
| Advisor | Notifications, profile, advising-student search, permitted academic history, student schedules and advising summaries, extra-hours requests, assigned-student payment blockers | Mark an assigned draft ready for student review; mark own notifications read |
| Coordinator | Pending work and students, financial records, notifications, profile, student search, permitted academic history, schedules and advising summaries, extra-hours requests, schedule activity | Approve or reject a pending extra-hours request with a note; mark an advising draft ready; mark own notifications read |
| Administrator | Financial records, notifications, profile, terms, accounts, students, permitted schedules and advising summaries, schedule activity, courses and offerings | Activate or deactivate an account; mark own notifications read |

Example questions include “What can you do for my role?”, “Which academic terms are available?” (Administrator), “What is waiting for me?” (Coordinator), and “What is my wallet balance?” (advising student). Live answers come from the corresponding role-allowed Node tool. Examples of requests that lead to a separate confirmation are “Deactivate the account for [person]”, “Request a swap to group 2 this term”, “Ask to change my Tuesday lab, with a note that mornings work better”, “Mark [student]'s draft ready for review”, and “Approve [student]'s pending extra-hours request with the note [reason]”. The assistant asks for a missing person, term, slot, request or note before it can prepare an exact change.

For example, after “List inactive accounts” returns Ziad Emad, “Reactivate that account” includes the previous exchange as context. Ask Wovn can identify the intended name, search the current account record, and prepare an activation preview. The activation still needs the separate confirmation click.

For term offerings, questions such as “What courses are present in Winter 2026/2027?” accept any stored term's readable season and academic year. Node resolves that pair to the term's ID before calling the existing offerings service. The catalogue `courses` tool also uses the term offerings service when the model includes a term. If the model supplies malformed tool arguments, Node returns validation feedback to the model for a bounded retry instead of displaying an internal argument error to the user.

Ask Wovn cannot make a payment, complete or withdraw a swap, change advising preferences, edit a draft schedule, decide other request types, or create terms and offerings through chat. Those actions use their existing pages. It also cannot read another student's private data or bypass a role, deadline, assignment, capacity or workflow rule.

The Advisor payment tool filters by logged-in Advisor ID and the `Student payment choice` or `Awaiting settlement (next installment)` workflow blocks; it is not a complete unpaid-balance list. Paged results are capped at 20 per call and may need more pages. Swap-request list services currently expire requests during GET, so Ask Wovn does not expose those reads. Specialized reads such as transcripts, staff decision queues and templates, and other write workflows remain on their normal pages. The five `ai/*.md` role guides describe app capabilities and restrictions; only the matching role's stable sections are loaded into the Python prompt. Node's allowlist and service checks remain the authorization source of truth.

## Internal flow and API calls

1. The browser calls Node `POST /api/ask-wovn`; `authenticate`, `authorize`, and Joi validation run first.
2. Node sends `POST http://127.0.0.1:8001/v1/turn` with `{ version: 1, role, now, messages, tools }`. `now` is UTC; `tools` contains only names, descriptions and argument schemas allowed for this role. No browser token or user ID is sent. The call has a 15 second timeout.
3. Python loads the matching `ai/<role>.md` capability sections and provider configuration through `ai/config.py`. It selects `ChatOpenAI` or `ChatAnthropic` and calls `bind_tools(...).invoke(...)`. Provider calls use a 10 second timeout with retries disabled. Python returns either `{ type: "tool", name, id, arguments }` or `{ type: "answer", content }`.
4. On a tool request, Node checks the name against the current role, validates arguments, calls the matching existing service, records a fixed source path, and sends the tool output in the next `/v1/turn` call. A write proposal returns a confirmation object without writing. The loop permits at most four tool calls.
5. Node returns the answer with source links. The Python service returns structured 400 or 503 errors without logging user questions, tool results, keys, or provider exceptions. Node maps Python failure to 503.

## Local setup

Use the default Python 3.14 interpreter to create and install the isolated AI environment:

```powershell
python -m venv ai/.venv
ai/.venv/Scripts/python.exe -m pip install -r ai/requirements.txt
```

Add exactly one provider key to the existing private `ai/.env`:

```dotenv
OPENAI_API_KEY=your_openai_api_key
AI_MODEL=gpt-4o-mini
```

or:

```dotenv
ANTHROPIC_API_KEY=your_anthropic_api_key
AI_MODEL=claude-haiku-4-5-20251001
```

`AI_MODEL` is optional. If both keys are present, add `AI_PROVIDER=openai` or `AI_PROVIDER=anthropic` to select one. If neither key is present, model requests return 503. Start Python separately with `ai/.venv/Scripts/python.exe -m ai.server` from the repository root. `npm run dev` starts only Node and the client. If the Python service uses another URL, set `AI_URL` for Node. Keep the Python listener on loopback; it has no public authentication and is intended only for Node-to-AI calls.

No `.env` file was manually opened or edited while implementing this feature. The live model test uses the configured key at runtime without displaying it.

## Verification on Python 3.14

- The isolated `ai/.venv` uses the default Python 3.14 interpreter. Its installed requirements pass `pip check`.
- On 8 December 2026, the focused Python agent and HTTP contract checks passed (25 tests); Ruff and syntax checks passed.
- The authenticated Node endpoint completed read-only calls to the configured database for both student roles, advisor payment workflow, coordinator pending work and financial records, and administrator financial records. A visible schedule was found for each student role. The model decisions were stubbed for these database checks, and no user records were printed.
- On 8 December 2026, the focused Node Ask Wovn route tests passed (22 tests) with mocked data services; the focused frontend tests passed (13 tests), edited-file lint and UI kit checks passed. The full suites were not rerun for this change, following the user's targeted-testing instruction.
- This change has not been verified against the live provider and connected database together. A targeted live role-guide call was rejected by automatic approval review because it would send the internal guide and system context to an unspecified external model provider. No such call was made. The provider-and-database observations above are from the earlier read-only version and do not establish coverage for the new tools or confirmation flow.
