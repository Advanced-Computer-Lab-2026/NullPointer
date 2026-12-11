import json
import sys
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from time import perf_counter

import anthropic
import openai

from .agent import next_turn

MAX_REQUEST_BYTES = 1_000_000
REQUEST_ERROR_CODES = {
    "invalid_size", "invalid_payload", "invalid_role", "invalid_now", "invalid_messages",
    "invalid_message", "invalid_tools", "invalid_tool",
}


# Emit only request metadata and structured outcomes, never questions or tool results.
def log_trace(trace_id, event, **fields):
    print(
        f"Ask Wovn AI trace: {json.dumps({'traceId': trace_id, 'event': event, **fields})}",
        file=sys.stderr,
        flush=True,
    )


def validate_payload(payload):
    if not isinstance(payload, dict) or type(payload.get("version")) is not int or payload["version"] != 1:
        raise ValueError("invalid_payload")
    if not isinstance(payload.get("role"), str) or not payload["role"].strip():
        raise ValueError("invalid_role")
    now = payload.get("now")
    if not isinstance(now, str) or not now.strip():
        raise ValueError("invalid_now")
    try:
        parsed_now = datetime.fromisoformat(now.replace("Z", "+00:00"))
    except ValueError as error:
        raise ValueError("invalid_now") from error
    if parsed_now.utcoffset() != timedelta(0):
        raise ValueError("invalid_now")
    messages = payload.get("messages")
    if not isinstance(messages, list) or not messages:
        raise ValueError("invalid_messages")
    for message in messages:
        if not isinstance(message, dict):
            raise ValueError("invalid_message")
        kind = message.get("type")
        if kind == "user" and isinstance(message.get("content"), str):
            continue
        if kind == "assistant_text" and isinstance(message.get("content"), str):
            continue
        if kind == "tool" and all(
            isinstance(message.get(key), str) and message[key]
            for key in ("toolCallId", "content")
        ):
            continue
        if kind == "assistant" and isinstance(message.get("toolCall"), dict) and all(
            isinstance(message["toolCall"].get(key), str) and message["toolCall"][key]
            for key in ("id", "name")
        ) and isinstance(message["toolCall"].get("arguments", {}), dict):
            continue
        raise ValueError("invalid_message")
    tools = payload.get("tools")
    if not isinstance(tools, list) or len(tools) > 64:
        raise ValueError("invalid_tools")
    names = set()
    for tool in tools:
        if not isinstance(tool, dict):
            raise ValueError("invalid_tool")
        if not isinstance(tool.get("name"), str) or not tool["name"].strip():
            raise ValueError("invalid_tool")
        if not isinstance(tool.get("description"), str):
            raise ValueError("invalid_tool")
        if not isinstance(tool.get("parameters"), dict) or tool["name"] in names:
            raise ValueError("invalid_tool")
        names.add(tool["name"])


# Keep provider diagnostics useful without forwarding request content or SDK exception text.
def provider_failure(error):
    if isinstance(error, (anthropic.APIStatusError, openai.APIStatusError)):
        provider = "anthropic" if isinstance(error, anthropic.APIStatusError) else "openai"
        body = error.body if isinstance(error.body, dict) else {}
        detail = body.get("error", body)
        detail = detail if isinstance(detail, dict) else {}
        code = detail.get("code") or detail.get("type") or "http_error"
        description = detail.get("message")
        return {
            "error": "model_unavailable",
            "provider": provider,
            "status": error.status_code,
            "code": str(code)[:80],
            "description": str(description)[:300] if isinstance(description, str) else "Provider rejected the request",
        }
    if isinstance(error, (anthropic.APIConnectionError, openai.APIConnectionError)):
        provider = "anthropic" if isinstance(error, anthropic.APIConnectionError) else "openai"
        timed_out = isinstance(error, (anthropic.APITimeoutError, openai.APITimeoutError))
        return {
            "error": "model_unavailable",
            "provider": provider,
            "code": "timeout" if timed_out else "connection_error",
            "description": "Provider request timed out" if timed_out else "Could not connect to provider",
        }
    return {
        "error": "model_unavailable",
        "code": "unexpected_error",
        "description": type(error).__name__,
    }


class Handler(BaseHTTPRequestHandler):
    # Handle the internal, stateless model decision endpoint.
    def do_POST(self):
        if self.path != "/v1/turn":
            self.send_error(404)
            return
        started = perf_counter()
        trace_id = None
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > MAX_REQUEST_BYTES:
                raise ValueError("invalid_size")
            payload = json.loads(self.rfile.read(size))
            if isinstance(payload, dict) and isinstance(payload.get("traceId"), str):
                trace_id = payload["traceId"][:64]
            validate_payload(payload)
            log_trace(
                trace_id, "request_received", bytes=size, role=payload["role"],
                messages=len(payload["messages"]), tools=len(payload["tools"]),
            )
        except (ValueError, TypeError) as error:
            code = str(error)
            response, status = {
                "error": "invalid_request",
                "code": code if code in REQUEST_ERROR_CODES else "invalid_payload",
            }, 400
        else:
            try:
                response = next_turn(payload)
                if not isinstance(response, dict):
                    response, status = {
                        "error": "model_unavailable",
                        "code": "invalid_model_decision",
                        "description": "Model returned an invalid decision",
                    }, 503
                elif response.get("type") == "answer" and (
                    not isinstance(response.get("content"), str) or not response["content"].strip()
                ):
                    response, status = {
                        "error": "model_unavailable",
                        "code": "empty_model_answer",
                        "description": "Model returned an empty answer",
                    }, 503
                else:
                    status = 200
            except RuntimeError as error:
                code = str(error)
                if code in {"set_one_provider_key_or_AI_PROVIDER", "unsupported_provider", "provider_not_configured"}:
                    response, status = {"error": code}, 503
                else:
                    response, status = provider_failure(error), 503
            except Exception as error:
                response, status = provider_failure(error), 503
        outcome = {
            "httpStatus": status,
            "durationMs": round((perf_counter() - started) * 1000),
        }
        if status >= 400:
            outcome.update(response)
            log_trace(trace_id, "request_failed", **outcome)
        else:
            outcome.update({
                "decision": response.get("type"),
                "tool": response.get("name") if response.get("type") == "tool" else None,
                "answerChars": len(response.get("content", "")) if response.get("type") == "answer" else None,
            })
            log_trace(trace_id, "request_complete", **outcome)
        encoded = json.dumps(response).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(encoded)))
        self.end_headers()
        self.wfile.write(encoded)

    # Keep user questions and tool output out of HTTP request logs.
    def log_message(self, _format, *_args):
        pass


if __name__ == "__main__":
    server = ThreadingHTTPServer(("127.0.0.1", 8001), Handler)
    print("Ask Wovn AI service listening on http://127.0.0.1:8001 (Ctrl+C to stop)", flush=True)
    server.serve_forever()
