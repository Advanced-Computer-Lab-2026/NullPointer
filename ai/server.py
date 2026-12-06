import json
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from .agent import next_turn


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
            if payload.get("version") != 1 or not isinstance(payload.get("messages"), list):
                raise ValueError("invalid_payload")
            if not isinstance(payload.get("tools"), list) or len(payload["tools"]) > 8:
                raise ValueError("invalid_tools")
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
