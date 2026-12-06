import unittest
from unittest.mock import Mock, patch

from langchain_core.messages import AIMessage, ToolMessage

from ai.agent import build_messages, next_turn


class AgentTests(unittest.TestCase):
    def test_rebuilds_tool_history(self):
        messages = build_messages([
            {"type": "user", "content": "Where is my lab?"},
            {"type": "assistant", "toolCall": {"id": "call_1", "name": "my_schedule"}},
            {"type": "tool", "toolCallId": "call_1", "content": "{}"},
        ])
        self.assertIsInstance(messages[2], AIMessage)
        self.assertIsInstance(messages[3], ToolMessage)
        self.assertEqual(messages[3].tool_call_id, "call_1")

    @patch("ai.agent.ChatAnthropic")
    @patch("ai.agent.load_config")
    def test_claude_chooses_tool(self, config, anthropic):
        config.return_value = {"provider": "anthropic", "api_key": "test", "model": "test-model"}
        anthropic.return_value.bind_tools.return_value.invoke.return_value = Mock(
            tool_calls=[{"name": "my_schedule", "id": "call_1"}], content=""
        )
        result = next_turn({
            "messages": [{"type": "user", "content": "Where is my lab?"}],
            "tools": [{"name": "my_schedule", "description": "Read schedule", "parameters": {"type": "object", "properties": {}}}],
        })
        self.assertEqual(result, {"type": "tool", "name": "my_schedule", "id": "call_1"})
        anthropic.return_value.bind_tools.assert_called_once()

    @patch("ai.agent.ChatOpenAI")
    @patch("ai.agent.load_config")
    def test_openai_returns_answer(self, config, openai):
        config.return_value = {"provider": "openai", "api_key": "test", "model": "test-model"}
        openai.return_value.bind_tools.return_value.invoke.return_value = Mock(tool_calls=[], content="Sunday at 10:00")
        result = next_turn({"messages": [{"type": "user", "content": "When?"}], "tools": []})
        self.assertEqual(result, {"type": "answer", "content": "Sunday at 10:00"})


if __name__ == "__main__":
    unittest.main()
