"""Shared Gemini LLM helper configured for active Gemini models and structured response parsing."""

import os
from typing import Any

from langchain_google_genai import ChatGoogleGenerativeAI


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
    if cleaned.startswith("```"):
        cleaned = cleaned.strip("`").lstrip("json").strip()
    return cleaned
