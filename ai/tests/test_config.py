import unittest
from unittest.mock import patch

from ai.config import load_config


class ConfigTests(unittest.TestCase):
    @patch("ai.config.dotenv_values", return_value={"ANTHROPIC_API_KEY": "test-key"})
    def test_selects_anthropic_from_only_key(self, values):
        config = load_config()
        self.assertEqual(config["provider"], "anthropic")
        self.assertEqual(config["model"], "claude-haiku-4-5-20251001")
        self.assertEqual(values.call_args.args[0].name, ".env")
        self.assertEqual(values.call_args.args[0].parent.name, "ai")

    @patch("ai.config.dotenv_values", return_value={"OPENAI_API_KEY": "test-key"})
    def test_selects_openai_from_only_key(self, _values):
        config = load_config()
        self.assertEqual(config["provider"], "openai")
        self.assertEqual(config["model"], "gpt-4o-mini")

    @patch("ai.config.dotenv_values", return_value={
        "OPENAI_API_KEY": "openai-test",
        "ANTHROPIC_API_KEY": "anthropic-test",
        "AI_PROVIDER": "anthropic",
        "AI_MODEL": "custom-model",
    })
    def test_explicit_provider_and_model(self, _values):
        config = load_config()
        self.assertEqual(config["provider"], "anthropic")
        self.assertEqual(config["model"], "custom-model")

    @patch("ai.config.dotenv_values", return_value={})
    def test_rejects_missing_keys(self, _values):
        with self.assertRaises(RuntimeError):
            load_config()

    @patch("ai.config.dotenv_values", return_value={
        "OPENAI_API_KEY": "one", "ANTHROPIC_API_KEY": "two",
    })
    def test_rejects_ambiguous_provider(self, _values):
        with self.assertRaisesRegex(RuntimeError, "set_one_provider_key_or_AI_PROVIDER"):
            load_config()

    @patch("ai.config.dotenv_values", return_value={
        "OPENAI_API_KEY": "one", "AI_PROVIDER": "unknown",
    })
    def test_rejects_unsupported_provider(self, _values):
        with self.assertRaisesRegex(RuntimeError, "unsupported_provider"):
            load_config()

    @patch("ai.config.dotenv_values", return_value={"AI_PROVIDER": "anthropic"})
    def test_rejects_selected_provider_without_key(self, _values):
        with self.assertRaisesRegex(RuntimeError, "provider_not_configured"):
            load_config()


if __name__ == "__main__":
    unittest.main()
