# Ask Wovn: AI service and backend contract

## What changed and why

- `server/src/routes/ask-wovn.routes.js` exposes one authenticated, validated endpoint to all five USS roles.
- `server/src/controllers/ask-wovn.controller.js` returns the normal `{ success, data }` response.
- `server/src/services/askWovn.service.js` owns the bounded agent loop. It executes only named read services as `req.user`, applies a role-specific tool allowlist, and supplies fixed UI source paths. This keeps authorization and database access in Node.
- `server/src/config/env.js` adds optional `AI_URL`, defaulting to `http://127.0.0.1:8001`.
- `ai/config.py`, `ai/agent.py`, `ai/server.py`, and `ai/requirements.txt` add the model decision service using LangChain with OpenAI or Anthropic. LangGraph is unnecessary because Node owns the short, sequential tool loop and permission boundary.
- The AI Python environment is separate from npm. The project's default Python 3.14 creates `ai/.venv`; npm installation and development scripts continue to manage only Node and the client.
- `server/tests/ask-wovn.test.js` covers authentication, validation, tool execution, role denial, and advisor scoping.

The assistant is read only. Its tools call existing services. Python has no database connection or USS credential. The Node server does not pass the browser bearer token or provider key to Python.

## Frontend API

Send `POST /api/ask-wovn` to the Node backend with the usual `Authorization: Bearer <session token>` header and JSON body:

```json
{ "question": "When is my next lab and where?" }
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

Render `answer` as Markdown with internal links or render each `sources` path as a link. Source paths are relative to the frontend origin. The assistant uses no cross-request memory; the panel sends one question per request. The response may say it cannot verify an answer when no service was called. HTTP errors use the existing `{ success: false, message }` shape: 400 invalid question, 401 unauthenticated, 403 unsupported role, and 503 AI service/provider unavailable or invalid tool decision.

## Available tools by role

| Role             | Tools                                                                                                              | Source page                                                   |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| Normal student   | Own visible schedule; own notifications                                                                            | `/my-schedule`; `/?notifications=open`                        |
| Advising student | Own visible schedule; own notifications                                                                            | `/my-schedule`; `/?notifications=open`                        |
| Advisor          | Assigned students at the two payment workflow steps; own notifications                                             | `/advising-students`; `/?notifications=open`                  |
| Coordinator      | Pending work summary; first 20 awaiting-action students; first 20 extra-hours financial records; own notifications | `/pending-work`; `/financial-records`; `/?notifications=open` |
| Administrator    | First 20 extra-hours financial records; own notifications                                                          | `/financial-records`; `/?notifications=open`                  |

The advisor payment tool filters the existing advising-student service by the logged-in advisor ID and by `Student payment choice` or `Awaiting settlement (next installment)`. It reports workflow blocks, not every possible unpaid balance. Financial-record access covers the existing extra-hours finance feature only. Results from the two paged tools are limited to the first 20 entries; the assistant should state when a result is incomplete.

## Internal flow and API calls

1. The browser calls Node `POST /api/ask-wovn`; `authenticate`, `authorize`, and Joi validation run first.
2. Node sends `POST http://127.0.0.1:8001/v1/turn` with `{ version: 1, role, now, messages, tools }`. `now` is a UTC timestamp so the model can interpret the next weekly session in the Africa/Cairo time zone. `tools` contains only the fixed names, descriptions, and empty argument schemas for this role. No browser token or user ID is sent. The call has a 15 second timeout.
3. Python loads `OPENAI_API_KEY` or `ANTHROPIC_API_KEY`, optional `AI_PROVIDER`, and optional `AI_MODEL` only from `ai/.env`. It selects `ChatOpenAI` or `ChatAnthropic` and calls `bind_tools(...).invoke(...)`. The defaults are `gpt-4o-mini` for OpenAI and `claude-haiku-4-5-20251001` for Anthropic. Provider calls use a 10 second timeout with retries disabled. Python returns either `{ type: "tool", name, id }` or `{ type: "answer", content }`.
4. On a tool request, Node checks the name against the current role, executes the matching existing service as the logged-in user, records the fixed source path, and sends the tool output in the next `/v1/turn` call. The loop permits at most four tool calls. The fifth decision must be an answer.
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
- Python syntax parsing and seven deterministic `unittest` cases pass. The configured Anthropic provider completed a live tool call, a tool-result-to-answer exchange, and the local `/v1/turn` HTTP exchange with synthetic lab data.
- The authenticated Node endpoint completed read-only calls to the configured database for both student roles, advisor payment workflow, coordinator pending work and financial records, and administrator financial records. A visible schedule was found for each student role. The model decisions were stubbed for these database checks, and no user records were printed.
- The full server suite passed: 3,256 tests passed and 8 skipped. Frontend lint, UI check, 1,008 tests, and build passed; lint reported existing warnings. The frontend test process required its temp directory to be set inside the writable workspace.
- A single end-to-end request that would send real coordinator pending-work data from the private database to Anthropic was rejected by automatic approval review. That provider-and-database combination remains unverified pending explicit approval to transmit that data. Python lint is unrun because no AI lint command is configured.
