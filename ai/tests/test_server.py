import unittest
import json
import runpy
import warnings
from http.client import HTTPConnection
from http.server import HTTPServer
from threading import Thread
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from unittest.mock import patch

import anthropic
import httpx2
import openai

from ai.server import Handler, validate_payload


def valid_payload():
    return {
        "version": 1,
        "role": "normal_student",
        "now": "2026-12-07T10:00:00.000Z",
        "messages": [{"type": "user", "content": "When is my lab?"}],
        "tools": [{
            "name": "my_schedule",
            "description": "Read my schedule",
            "parameters": {"type": "object", "properties": {}},
        }],
    }


class BoundaryTests(unittest.TestCase):
    def test_accepts_node_request_and_tool_history(self):
        payload = valid_payload()
        payload["messages"].extend([
            {"type": "assistant", "toolCall": {"id": "call_1", "name": "my_schedule", "arguments": {"day": "Sunday"}}},
            {"type": "tool", "toolCallId": "call_1", "content": "{}"},
        ])
        self.assertIsNone(validate_payload(payload))

    def test_accepts_prior_assistant_text_and_rejects_malformed_text(self):
        payload = valid_payload()
        payload["messages"].insert(0, {"type": "assistant_text", "content": "Ziad Emad is inactive."})
        self.assertIsNone(validate_payload(payload))
        payload["messages"][0]["content"] = []
        with self.assertRaises(ValueError):
            validate_payload(payload)

    def test_rejects_non_object_and_invalid_version(self):
        for payload in ([], None, "text", {**valid_payload(), "version": True}):
            with self.subTest(payload=payload), self.assertRaises(ValueError):
                validate_payload(payload)

    def test_rejects_missing_context_and_messages(self):
        for key, value in (("role", None), ("now", 4), ("messages", []),
                           ("messages", [None]), ("messages", [{"type": "other"}])):
            payload = valid_payload()
            payload[key] = value
            with self.subTest(key=key, value=value), self.assertRaises(ValueError):
                validate_payload(payload)

    def test_rejects_non_utc_or_invalid_time(self):
        for now in ("yesterday", "2026-12-07", "2026-12-07T12:00:00+02:00"):
            payload = valid_payload()
            payload["now"] = now
            with self.subTest(now=now), self.assertRaises(ValueError):
                validate_payload(payload)

    def test_rejects_malformed_tool_history(self):
        for message in (
            {"type": "assistant", "toolCall": {"name": "my_schedule"}},
            {"type": "assistant", "toolCall": {"id": "call_1", "name": "my_schedule", "arguments": []}},
            {"type": "tool", "toolCallId": "call_1", "content": None},
        ):
            payload = valid_payload()
            payload["messages"].append(message)
            with self.subTest(message=message), self.assertRaises(ValueError):
                validate_payload(payload)

    def test_rejects_malformed_or_duplicate_tools(self):
        for tools in (
            [None],
            [valid_payload()["tools"][0]] * 2,
            [{"name": "", "description": "Read", "parameters": {}}],
            [{"name": "my_schedule", "description": None, "parameters": {}}],
            [{"name": "my_schedule", "description": "Read", "parameters": None}],
            [{}] * 9,
        ):
            payload = valid_payload()
            payload["tools"] = tools
            with self.subTest(tools=tools), self.assertRaises(ValueError):
                validate_payload(payload)

    def test_bounds_expanded_role_tool_list(self):
        payload = valid_payload()
        payload["tools"] = [
            {"name": f"tool_{index}", "description": "Read", "parameters": {"type": "object"}}
            for index in range(64)
        ]
        self.assertIsNone(validate_payload(payload))
        payload["tools"].append(
            {"name": "tool_64", "description": "Read", "parameters": {"type": "object"}}
        )
        with self.assertRaises(ValueError):
            validate_payload(payload)


class HttpTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = HTTPServer(("127.0.0.1", 0), Handler)
        cls.thread = Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join(timeout=2)

    def post(self, body, path="/v1/turn"):
        url = f"http://127.0.0.1:{self.server.server_port}{path}"
        request = Request(url, data=body, headers={"Content-Type": "application/json"})
        try:
            with urlopen(request, timeout=3) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            with error:
                if error.headers.get_content_type() == "application/json":
                    return error.code, json.load(error)
                return error.code, None

    @patch("ai.server.next_turn", return_value={"type": "answer", "content": "Synthetic answer"})
    def test_valid_request_returns_model_decision(self, next_turn):
        payload = valid_payload()
        status, response = self.post(json.dumps(payload).encode())
        self.assertEqual(status, 200)
        self.assertEqual(response, {"type": "answer", "content": "Synthetic answer"})
        next_turn.assert_called_once_with(payload)

    @patch("ai.server.next_turn", return_value={"type": "answer", "content": ""})
    def test_empty_model_answer_is_an_error_with_trace(self, _next_turn):
        payload = {**valid_payload(), "traceId": "trace-123"}
        with patch("builtins.print") as output:
            status, response = self.post(json.dumps(payload).encode())
        self.assertEqual(status, 503)
        self.assertEqual(response["code"], "empty_model_answer")
        events = [call.args[0] for call in output.call_args_list]
        self.assertTrue(any('"event": "request_received"' in event for event in events))
        self.assertTrue(any('"event": "request_failed"' in event for event in events))
        self.assertTrue(all('"traceId": "trace-123"' in event for event in events))

    @patch("ai.server.next_turn", return_value=[])
    def test_invalid_model_decision_is_structured(self, _next_turn):
        with patch("builtins.print"):
            status, response = self.post(json.dumps(valid_payload()).encode())
        self.assertEqual(status, 503)
        self.assertEqual(response["code"], "invalid_model_decision")

    @patch("ai.server.next_turn")
    def test_invalid_requests_never_reach_model(self, next_turn):
        for body in (b"bad", b"[]", b"",
                     json.dumps({**valid_payload(), "messages": [None]}).encode()):
            with self.subTest(body_size=len(body)):
                status, response = self.post(body)
                self.assertEqual(status, 400)
                self.assertEqual(response["error"], "invalid_request")
        next_turn.assert_not_called()

    def test_unknown_path_returns_404(self):
        status, _response = self.post(b"{}", "/other")
        self.assertEqual(status, 404)

    def test_oversized_declared_body_returns_400(self):
        connection = HTTPConnection("127.0.0.1", self.server.server_port, timeout=3)
        try:
            connection.request("POST", "/v1/turn", headers={"Content-Length": "1000001"})
            response = connection.getresponse()
            self.assertEqual(response.status, 400)
            self.assertEqual(json.load(response), {"error": "invalid_request", "code": "invalid_size"})
        finally:
            connection.close()

    @patch("ai.server.next_turn", return_value={"type": "answer", "content": "OK"})
    def test_accepts_accumulated_tool_results_above_previous_limit(self, next_turn):
        payload = valid_payload()
        payload["messages"].extend([
            {"type": "assistant", "toolCall": {"id": "call_1", "name": "my_schedule", "arguments": {}}},
            {"type": "tool", "toolCallId": "call_1", "content": "x" * 110_000},
        ])
        status, response = self.post(json.dumps(payload).encode())
        self.assertEqual(status, 200)
        self.assertEqual(response, {"type": "answer", "content": "OK"})
        next_turn.assert_called_once_with(payload)

    @patch("ai.server.next_turn", side_effect=RuntimeError("provider_not_configured"))
    def test_configuration_error_is_structured(self, _next_turn):
        self.assertEqual(
            self.post(json.dumps(valid_payload()).encode()),
            (503, {"error": "provider_not_configured"}),
        )

    @patch("ai.server.next_turn", side_effect=Exception("private provider detail"))
    def test_unknown_exception_reports_type_without_private_message(self, _next_turn):
        self.assertEqual(
            self.post(json.dumps(valid_payload()).encode()),
            (503, {"error": "model_unavailable", "code": "unexpected_error", "description": "Exception"}),
        )

    def test_provider_http_error_includes_status_code_and_description(self):
        request = httpx2.Request("POST", "https://api.example.test")
        response = httpx2.Response(400, request=request)
        body = {"error": {"type": "invalid_request_error", "message": "Unknown model"}}
        for error in (
            anthropic.APIStatusError("private exception text", response=response, body=body),
            openai.APIStatusError("private exception text", response=response, body=body["error"]),
        ):
            with self.subTest(provider=type(error).__module__), patch("ai.server.next_turn", side_effect=error), patch("builtins.print") as log:
                status, result = self.post(json.dumps(valid_payload()).encode())
                self.assertEqual(status, 503)
                self.assertEqual(result["status"], 400)
                self.assertEqual(result["code"], "invalid_request_error")
                self.assertEqual(result["description"], "Unknown model")
                self.assertNotIn("private exception text", json.dumps(result))
                self.assertIn("invalid_request_error", log.call_args.args[0])
                self.assertNotIn("private exception text", log.call_args.args[0])

    @patch("ai.server.next_turn", side_effect=anthropic.APITimeoutError(httpx2.Request("POST", "https://api.example.test")))
    def test_provider_timeout_is_identified(self, _next_turn):
        status, result = self.post(json.dumps(valid_payload()).encode())
        self.assertEqual(status, 503)
        self.assertEqual(result["code"], "timeout")
        self.assertEqual(result["provider"], "anthropic")


class EntrypointTests(unittest.TestCase):
    @patch("http.server.ThreadingHTTPServer")
    def test_module_starts_loopback_server(self, http_server):
        with warnings.catch_warnings(), patch("builtins.print") as output:
            warnings.filterwarnings("ignore", category=RuntimeWarning, module="runpy")
            module = runpy.run_module("ai.server", run_name="__main__")
        http_server.assert_called_once_with(("127.0.0.1", 8001), module["Handler"])
        output.assert_called_once_with(
            "Ask Wovn AI service listening on http://127.0.0.1:8001 (Ctrl+C to stop)", flush=True
        )
        http_server.return_value.serve_forever.assert_called_once()


if __name__ == "__main__":
    unittest.main()
