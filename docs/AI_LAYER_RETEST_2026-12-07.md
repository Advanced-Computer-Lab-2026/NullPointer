# AI layer retest and capability map

Date: 7 December 2026. Scope: `ai/` Ask Wovn service, the AI-facing Node gateway read-only contract, and the role/action matrix in `docs/functionalreqs.xlsx` (Functional Requirements, requirements 1-128). Only AI code, tests, check configuration, and this report changed. No frontend, Node, database, or provider configuration was edited. The user confirmed the configured database contains fake demo data.

## Result

**AI boundary defect fixed; configured checks and demo end-to-end role matrix pass.** A non-object JSON request such as `[]` previously returned 503. `ai/server.py` now validates the request envelope, nested history, and tool definitions before model access, so that request returns 400. The configured Python gate reports **100% statement and branch coverage** over the three production AI modules. Seven authenticated demo-data requests passed through Node, the configured database, Python, and Anthropic across all five roles and all six distinct tools. This establishes the tested AI paths, **not** compliance with all 128 workbook requirements. Ask Wovn is a narrow, read-only assistant over selected Node services; the workbook also includes writes and workflows outside this AI call.

| Check | Actual result |
| --- | --- |
| `ai/.venv/Scripts/python.exe -m compileall -q ai` | Passed, exit 0. |
| AI syntax, lint, tests, and coverage commands below | Passed from unrestricted Command Prompt: 26 deterministic Python tests, Ruff lint, an enforced 100% coverage threshold, and `pip check`. The coverage report shows 127/127 statements and 64/64 branches covered across `ai/agent.py`, `ai/config.py`, and `ai/server.py`. |
| `ai/.venv/Scripts/python.exe -m pip check` | Passed: no broken requirements. |
| AI lint | Passed: Ruff 0.17.6 with `ai/pyproject.toml` rules. `ai/requirements-dev.txt` pins Ruff and Coverage for repeatable installation. |
| Python statement/branch coverage | Passed: Coverage 7.18.0 reports 100% for the production AI package; `fail_under = 100` makes a lower future result fail the gate. This is code-path coverage, not a proof of model answer quality. |
| `npm --prefix server test -- --run tests/ask-wovn.test.js` | Initial sandbox run failed at listener connection (`EACCES 127.0.0.1`); unrestricted Command Prompt rerun passed 4/4. This diagnoses the initial failure as a sandbox loopback restriction. |
| `npm --prefix server test` | Passed from unrestricted Command Prompt: 127 files, 3,256 tests passed; 1 file and 8 tests skipped. |
| `node tests/ask-wovn.live.js` from `server/` | Passed against the configured test database: authenticated, read-only Node requests for notifications (both student roles), advisor payment blocking, coordinator pending work/students/financial records, administrator financial records, and a visible schedule for each student role. Model decisions were stubbed; no database records were sent to a provider or printed. |
| `ai/.venv/Scripts/python.exe -m ai.tests.live_smoke` | Passed: synthetic Anthropic tool decision and answer round trip. No real USS data supplied. |
| `ai/.venv/Scripts/python.exe -m ai.tests.http_smoke` | Passed: synthetic question/tool-result exchange through the running Python HTTP service and Anthropic. |
| `node ../ai/tests/live_db_provider.mjs` from `server/` | Passed: 7/7 authenticated demo-data requests across five roles and all six tool names (`my_schedule`, `my_notifications`, `my_students_payment`, `pending_work`, `pending_students`, `financial_records`). Each returned HTTP 200 and the expected fixed source link through the real Anthropic provider. No records or answers were printed. |
| `node ../ai/tests/role_matrix.mjs` from `server/` | Passed: 30/30 role/tool pairings against the demo database with deterministic model decisions. All 12 allowed pairs returned HTTP 200 and their fixed source path; all 18 forbidden pairs returned HTTP 503 after one model decision, before any tool execution. No database records or answers were printed by the test script. |
| Running app HTTP probes | Python AI: malformed JSON and `[]` both return 400 after fix; Node `/api/health` 200; unauthenticated Ask Wovn 401; client root 200 on `localhost:5173`. Node connected to the configured demo test database. |
| Client checks (no frontend edits) | Lint passed with warnings; `check:ui` passed; build passed with a chunk-size warning; tests passed 1,008/1,008 from unrestricted Command Prompt. An initial sandbox test run failed during import with temp-file `ENOENT`; the unrestricted rerun passed. |

The application was launched from Command Prompt with `npm run dev` (Node API and Vite client) and `ai/.venv/Scripts/python.exe -m ai.server` (Python AI). The live process checks above were made against those listeners. The user directed testing to continue after diagnosing a failure; the two sandbox failures were diagnosed and rerun successfully. Automatic review initially rejected a demo database-to-Anthropic request as a private-data transfer. The user clarified that every database record is fake demo data, and the end-to-end test then ran successfully. The live provider script is opt-in and runs separately because it uses the configured external provider.

## Python version and packages

Use **Python 3.14** for the documented AI setup; this retest ran on **Python 3.14.0**. Other Python versions were not verified. The isolated environment is `ai/.venv`.

| Package | Use | Declared requirement | Version tested |
| --- | --- | --- | --- |
| `langchain-openai` | OpenAI model adapter | `>=1.0,<2.0` in `ai/requirements.txt` | 1.8.7 |
| `langchain-anthropic` | Anthropic model adapter | `>=1.0,<2.0` in `ai/requirements.txt` | 1.9.0 |
| `python-dotenv` | Read AI provider settings at runtime | `>=1.0,<2.0` in `ai/requirements.txt` | 1.2.4 |
| `langchain-core` | Message classes imported by `ai/agent.py` | Installed transitively by the LangChain adapters | 1.9.1 |
| `coverage` | Statement and branch coverage gate | `==7.18.0` in `ai/requirements-dev.txt` | 7.18.0 |
| `ruff` | Python lint | `==0.17.6` in `ai/requirements-dev.txt` | 0.17.6 |

`ai/requirements-dev.txt` includes the runtime requirements and adds the two test tools. The Python HTTP server and unit tests otherwise use the standard library. Node, MongoDB, and frontend packages are managed separately by their own project manifests.

To repeat the Python checks from the repository root, install `ai/requirements-dev.txt` in the isolated AI environment, then run:

```powershell
ai/.venv/Scripts/python.exe -m compileall -q ai
ai/.venv/Scripts/ruff.exe check ai
ai/.venv/Scripts/python.exe -m coverage run --rcfile=ai/pyproject.toml -m unittest discover -s ai/tests -p test_*.py
ai/.venv/Scripts/python.exe -m coverage report --rcfile=ai/pyproject.toml -m
ai/.venv/Scripts/python.exe -m pip check
```

## What an AI call can do

The browser calls the **Node** endpoint `POST /api/ask-wovn` with a logged-in bearer token and `{ "question": "..." }`. Node applies authentication, role authorization, and the question limit (1-1000 characters). It sends a versioned request to Python's loopback `/v1/turn` endpoint. Python chooses one of the supplied read tools or returns an answer; Node executes allowed tools as the current user and adds fixed source-page links. The service has no cross-request memory and permits up to four tool calls per question. A model answer without any executed tool is replaced by an inability-to-verify message.

| Logged-in role | Available AI reads | Example question | Workbook relationship |
| --- | --- | --- | --- |
| Normal Student | Own visible weekly schedule; own recent notifications | “When is my next lab and where?” | Partial read of REQ-031 and REQ-005. |
| Advising Student | Own visible weekly schedule; own recent notifications | “What is on my schedule this week?” | Partial read of REQ-031 and REQ-005. |
| Advisor | Assigned advising students blocked at payment choice or next-installment settlement; own recent notifications | “Which of my assigned students are waiting on an extra-hours payment decision?” | Narrow subset of REQ-050/REQ-095; notification read of REQ-005. |
| Coordinator | Pending-work summary; first 20 awaiting-action students; first 20 extra-hours financial records; own recent notifications | “What work is pending, and which students need action?” | Partial read of REQ-122 and REQ-098; notification read of REQ-005. |
| Administrator | First 20 extra-hours financial records; own recent notifications | “Show recent extra-hours financial records.” | Partial read of REQ-098 and REQ-005. |

These are capabilities of the current source contract. The synthetic provider and HTTP exchanges verify a lab answer from supplied tool data; the Node route test verifies the `/my-schedule` source link with a mocked service. Authenticated demo-data requests also verified real Node reads, Python model decisions, Anthropic answers, and fixed source links for all five roles and all six tools. Empty, hidden, or incomplete service results may lead to an uncertainty answer. The two paged tools contain only the first 20 entries; notification reads are limited to 10.

Example Node-facing request:

```http
POST /api/ask-wovn
Authorization: Bearer <logged-in session token>
Content-Type: application/json

{"question":"When is my next lab and where?"}
```

The internal Python call is **not a user API**. Node supplies `version: 1`, `role`, current UTC `now`, bounded `messages`, and the role's tool definitions. A Python response is either `{ "type": "tool", "name": "my_schedule", "id": "call_1" }` or `{ "type": "answer", "content": "..." }`; only Node executes tools.

## What an AI call cannot do

- It cannot create, update, delete, approve, submit, process, pay, refund, export, download, send email, synchronize a calendar, or mark a notification read. This excludes workbook action requirements such as REQ-010, REQ-016/017, REQ-022-030, REQ-035/037, REQ-040/048, REQ-057, REQ-062-082, REQ-087/090-093/102, REQ-103-115, REQ-116, and REQ-123-128 through this call. Example: “Swap my schedule with group 4” cannot perform REQ-035 or REQ-037.
- It cannot search arbitrary students, view a full advising record, transcript, catalogue, graduation plan, wallet, or all financial records. No corresponding Ask Wovn tools exist. Example: “Show every student with probation and their transcripts” is outside its tool set, despite separate USS requirements such as REQ-006-009, REQ-054/055, and REQ-098-101.
- A Normal or Advising Student cannot request advisor, coordinator, or administrator AI tools. An Advisor cannot request coordinator pending work or financial records. A Coordinator cannot request a student's `my_schedule`; an Administrator cannot request coordinator pending work. Node's `byRole` allowlist enforces the intended boundary. The 30-case authenticated matrix verified every allowed and denied role/tool pairing with deterministic model choices.
- It cannot guarantee a correct next session from an unresolved alternating-week pattern or missing schedule data. The prompt directs the model to disclose that uncertainty. It cannot cite arbitrary URLs: Node appends fixed source paths.
- It cannot establish that every workbook requirement works. The AI call covers selected reads only; the remaining workbook requirements require their own route, service, database, and role tests.

## Coverage gaps and findings

1. **Role lock passed the complete tool matrix.** The focused Node suite passes 4/4, including student denial of an administrator tool and advisor scoping. The authenticated demo database matrix passes all 30 tool/role pairings, including all 18 denials. The real provider matrix passes seven allowed requests covering all five roles and six tools. Node's source allowlist is in `server/src/services/askWovn.service.js`. This verifies the current Ask Wovn tools, not the role rules of unrelated USS endpoints.
2. **Python request validation defect was fixed.** The live `[]` request returned 503 before the edit and 400 after it. New tests cover non-object JSON, malformed nested history and tools, valid requests, model errors, unknown paths, UTC timestamp validation, and an oversized declared body that returns HTTP 400. The final seven-case demo database-to-provider matrix passed after this validation change. Owner: AI backend.
3. **Model answer quality is not fully provable by code coverage.** The synthetic and demo-data provider exchanges passed. The live matrix checks successful responses and fixed source links; it does not grade every factual claim in the returned text. Prompt injection resistance, alternating-week interpretation, and answers over incomplete paged results still need a scenario-based answer review. Owner: AI integration. Next action: add deterministic adversarial fixtures and evaluate live answers without printing demo records.
4. **Workbook-wide completion is outside this AI call.** The seven end-to-end cases cover every available AI tool, but the AI endpoint does not implement the workbook's write, approval, payment, export, or broader read requirements. Their route and service tests are separate. Owner: relevant USS feature owners.

Sources inspected: `ai/agent.py`, `ai/server.py`, `ai/config.py`, AI tests and check configuration, `server/src/services/askWovn.service.js`, `server/tests/ask-wovn.test.js`, `server/tests/ask-wovn.live.js`, `docs/ASK_WOVN.md`, and the Functional Requirements sheet of `docs/functionalreqs.xlsx`. No frontend implementation was performed.
