import json
from datetime import datetime, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .agent import next_turn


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


class Handler(BaseHTTPRequestHandler):
    # Handle the internal, stateless model decision endpoint.
    def do_POST(self):
        if self.path != "/v1/turn":
            self.send_error(404)
            return
        try:
            size = int(self.headers.get("Content-Length", "0"))
            if size < 1 or size > 100_000:
                raise ValueError("invalid_size")
            payload = json.loads(self.rfile.read(size))
            validate_payload(payload)
            response = next_turn(payload)
            status = 200
        except ValueError:
            response, status = {"error": "invalid_request"}, 400
        except RuntimeError as error:
            response, status = {"error": str(error)}, 503
        except Exception:
            response, status = {"error": "model_unavailable"}, 503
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
    ThreadingHTTPServer(("127.0.0.1", 8001), Handler).serve_forever()
