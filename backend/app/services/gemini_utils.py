"""Shared Gemini LLM helper configured for active Gemini models and structured response parsing."""

import json
import os
import re
from typing import Any

from langchain_google_genai import ChatGoogleGenerativeAI

_CONTROL_CHAR_RE = re.compile(r"[\x00-\x1f]")


def get_gemini_key() -> str:
    """Return configured Gemini/Google API key from environment."""
    return (os.getenv("GOOGLE_API_KEY") or os.getenv("GEMINI_API_KEY") or "").strip()


def get_gemini_model() -> str:
    """Return configured Gemini model id, defaulting to gemini-3.5-flash-lite."""
    return (os.getenv("GEMINI_MODEL") or "gemini-3.5-flash-lite").strip() or "gemini-3.5-flash-lite"


def create_gemini_llm(api_key: str, *, temperature: float = 0.2, timeout: int = 15) -> ChatGoogleGenerativeAI:
    """Instantiate ChatGoogleGenerativeAI with clean defaults and no duplicate config."""
    model_name = get_gemini_model()
    kwargs: dict[str, Any] = {
        "model": model_name,
        "google_api_key": api_key,
        "timeout": max(10, timeout),
    }
    if not model_name.startswith("gemini-3"):
        kwargs["temperature"] = temperature
    return ChatGoogleGenerativeAI(**kwargs)


def extract_gemini_text(content: Any) -> str:
    """Normalize string or content-block list responses from Gemini into plain text without fences."""
    if isinstance(content, str):
        raw = content
    elif isinstance(content, list):
        parts = []
        for block in content:
            if isinstance(block, str):
                parts.append(block)
            elif isinstance(block, dict):
                txt = block.get("text")
                if isinstance(txt, str):
                    parts.append(txt)
        raw = "\n".join(parts)
    else:
        raw = str(content or "")

    cleaned = raw.strip()
    fence_match = re.match(r"^```(?:json)?\s*([\s\S]*?)\s*```$", cleaned, re.IGNORECASE)
    if fence_match:
        cleaned = fence_match.group(1).strip()
    return cleaned


def _extract_json_span(text: str) -> str:
    """Locate the outermost JSON object or array substring if prose wraps it."""
    starts = [idx for idx in (text.find("{"), text.find("[")) if idx >= 0]
    if not starts:
        return text
    start = min(starts)
    open_ch = text[start]
    close_ch = "}" if open_ch == "{" else "]"
    end = text.rfind(close_ch)
    if end > start:
        return text[start : end + 1]
    return text[start:]


def parse_gemini_json(content: Any) -> Any:
    """Parse JSON from Gemini replies, tolerating Markdown fences and stray control characters."""
    cleaned = extract_gemini_text(content)
    candidate = _extract_json_span(cleaned)
    try:
        return json.loads(candidate, strict=False)
    except json.JSONDecodeError:
        sanitized = _CONTROL_CHAR_RE.sub(
            lambda m: " " if m.group(0) in ("\r", "\n", "\t") else "",
            candidate,
        )
        return json.loads(sanitized, strict=False)
