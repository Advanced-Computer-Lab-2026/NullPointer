from pathlib import Path

from dotenv import dotenv_values


# Load provider settings exclusively from the private ai/.env file.
def load_config():
    values = dotenv_values(Path(__file__).resolve().parent / ".env")
    openai_key = values.get("OPENAI_API_KEY") or ""
    anthropic_key = values.get("ANTHROPIC_API_KEY") or ""
    provider = (values.get("AI_PROVIDER") or "").strip().lower()
    if not provider:
        if bool(openai_key) == bool(anthropic_key):
            raise RuntimeError("set_one_provider_key_or_AI_PROVIDER")
        provider = "openai" if openai_key else "anthropic"
    if provider not in {"openai", "anthropic"}:
        raise RuntimeError("unsupported_provider")
    api_key = openai_key if provider == "openai" else anthropic_key
    if not api_key:
        raise RuntimeError("provider_not_configured")
    return {
        "provider": provider,
        "api_key": api_key,
        "model": values.get("AI_MODEL") or ("gpt-4o-mini" if provider == "openai" else "claude-haiku-4-5-20251001"),
    }
