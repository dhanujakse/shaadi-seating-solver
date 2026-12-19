"""The AI models the chatbot can ask. All are optional: without one it still gives its own answers (answers.py).

builtin  none: only our own answers.
groq     Qwen, free without a card. Used as a helper that only picks one of our answers (helper.py).
ollama   Qwen on your own computer, free. Nothing leaves the computer.
openai   paid by use.
The last two see the wedding data they ask for, and can prepare changes for the organizer to approve (tools.py).
"""
from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.request
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional

from ..access import stop

log = logging.getLogger("assistant.llm")

SUPPORTED_LANGUAGES: Dict[str, str] = {
    "auto": "Auto-detect",
    "en": "English",
    "ta": "Tamil (தமிழ்)",
    "hi": "Hindi (हिन्दी)",
    "te": "Telugu (తెలుగు)",
    "kn": "Kannada (ಕನ್ನಡ)",
    "ml": "Malayalam (മലയാളം)",
    "mr": "Marathi (मराठी)",
    "bn": "Bengali (বাংলা)",
    "gu": "Gujarati (ગુજરાતી)",
    "pa": "Punjabi (ਪੰਜਾਬੀ)",
}


# API Gateway gives up after 30 seconds and our Lambda after 25, so an answer must be ready before that
ON_AWS = bool(os.getenv("AWS_LAMBDA_FUNCTION_NAME"))
TIMEOUT = 9 if ON_AWS else 45
BUDGET = 14 if ON_AWS else 120
SERVICES = {
    "groq": {"key": "GROQ_API_KEY", "url": ("GROQ_BASE_URL", "https://api.groq.com/openai/v1"), "model": ("GROQ_MODEL", "qwen/qwen3.8-27b")},
    "openai": {"key": "OPENAI_API_KEY", "url": ("OPENAI_BASE_URL", "https://api.openai.com/v1"), "model": ("OPENAI_MODEL", "gpt-4o-mini")},
}


@dataclass
class ToolCall:
    id: str
    name: str
    arguments: Dict[str, Any]


@dataclass
class LlmResult:
    content: str
    tool_calls: List[ToolCall] = field(default_factory=list)
    provider: str = "openai"
    model: str = "gpt-4o-mini"


def _valid_key(raw: str) -> str:
    val = raw.strip()
    if not val or val.startswith("<") or "your-" in val.lower() or "replace-" in val.lower():
        return ""
    return val


def _key(provider: str) -> str:
    return _valid_key(os.getenv(SERVICES[provider]["key"], ""))


def active_config() -> Dict[str, Any]:
    explicit = os.getenv("LLM_PROVIDER", "").strip().lower()
    if explicit in ("builtin", "groq", "openai", "ollama"):
        provider = explicit
    else:  # whichever is set up, the free one first
        provider = next((p for p in SERVICES if _key(p)), "ollama" if os.getenv("OLLAMA_BASE_URL", "").strip() else "openai")

    if provider == "builtin":
        base_url, model, configured = "", "", False
    elif provider == "ollama":
        base_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
        model = os.getenv("OLLAMA_MODEL") or os.getenv("LLM_MODEL") or "qwen2.5:3b"
        configured = True
    else:
        (url_name, url), (model_name, usual) = SERVICES[provider]["url"], SERVICES[provider]["model"]
        base_url = (os.getenv(url_name) or url).rstrip("/")
        model = os.getenv(model_name) or os.getenv("LLM_MODEL") or usual
        configured = bool(_key(provider))

    return {
        "provider": provider,
        "model": model,
        "baseUrl": base_url,
        "configured": configured,
        "onlyPicks": provider == "groq",
        "voice": provider == "openai" and configured,
    }


def _post_json(url: str, body: Dict[str, Any], headers: Dict[str, str], timeout: Optional[float] = None) -> Dict[str, Any]:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout or TIMEOUT) as resp:  # noqa: S310 - fixed configured provider URL
        return json.loads(resp.read().decode("utf-8"))


def _parse_args(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except ValueError:
            return {}
    return {}


def _call_openai(
    messages: List[Dict[str, Any]],
    tools: List[Dict[str, Any]],
    cfg: Dict[str, Any],
) -> LlmResult:
    provider = cfg["provider"]
    api_key = _key(provider)
    if not api_key:
        raise stop(503, "No AI service is set up.", "LLM_OFF")
    payload: Dict[str, Any] = {
        "model": cfg["model"],
        "messages": messages,
        "temperature": 0.2,
    }
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"
    if provider == "groq":  # picking an answer needs no long thinking, which would use up the free words
        payload.update(reasoning_effort="none", max_tokens=400)

    def ask() -> Dict[str, Any]:
        # The service refuses Python's own name in this header
        return _post_json(f"{cfg['baseUrl']}/chat/completions", payload, {"Authorization": f"Bearer {api_key}", "User-Agent": "wedding-seating/1.0"})

    try:
        try:
            data = ask()
        except urllib.error.HTTPError as err:
            if err.code != 400 or not payload.pop("reasoning_effort", None):
                raise
            data = ask()  # not every model knows this setting
    except urllib.error.HTTPError as err:
        # The service's own message can repeat the key or the question, so only the number is written down
        log.warning("%s said no: %s%s", provider, err.code, {401: " (check the key)", 429: " (limit reached, or no credit left)"}.get(err.code, ""))
        raise stop(502, "The AI service could not answer.", {401: "LLM_AUTH", 429: "LLM_QUOTA"}.get(err.code, "LLM_ERROR")) from None
    except (OSError, ValueError) as err:
        log.warning("%s could not be reached: %s", provider, type(err).__name__)
        raise stop(502, "The AI service could not be reached.", "LLM_DOWN") from None

    choice = (data.get("choices") or [{}])[0].get("message") or {}
    calls: List[ToolCall] = []
    for idx, tc in enumerate(choice.get("tool_calls") or []):
        fn = tc.get("function") or {}
        if fn.get("name"):
            calls.append(
                ToolCall(
                    id=tc.get("id") or f"call_{idx}",
                    name=fn["name"],
                    arguments=_parse_args(fn.get("arguments")),
                )
            )
    return LlmResult(
        content=(choice.get("content") or "").strip(),
        tool_calls=calls,
        provider=provider,
        model=cfg["model"],
    )


def _call_ollama(
    messages: List[Dict[str, Any]],
    tools: List[Dict[str, Any]],
    cfg: Dict[str, Any],
) -> LlmResult:
    headers: Dict[str, str] = {}
    api_key = os.getenv("OLLAMA_API_KEY", "").strip() or os.getenv("LLM_API_KEY", "").strip()
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    # Unlike OpenAI, Ollama wants the arguments of earlier tool calls as an object, not as text
    messages = [
        {**m, "tool_calls": [{**c, "function": {**c["function"], "arguments": _parse_args(c["function"].get("arguments"))}} for c in m["tool_calls"]]} if m.get("tool_calls") else m
        for m in messages
    ]
    payload: Dict[str, Any] = {
        "model": cfg["model"],
        "messages": messages,
        "stream": False,
        "options": {"temperature": 0.2},
    }
    if tools:
        payload["tools"] = tools

    try:
        data = _post_json(f"{cfg['baseUrl']}/api/chat", payload, headers, timeout=None if ON_AWS else 60)
    except urllib.error.HTTPError as err:
        log.warning("ollama http error: %s", err.code)
        raise stop(502, "The AI model on this computer could not answer.", "LLM_ERROR") from None
    except (OSError, ValueError) as err:
        log.warning("ollama unreachable: %s", type(err).__name__)
        raise stop(503, "The AI model on this computer is not running.", "LLM_DOWN") from None

    msg = data.get("message") or {}
    calls: List[ToolCall] = []
    for idx, tc in enumerate(msg.get("tool_calls") or []):
        fn = tc.get("function") or {}
        if fn.get("name"):
            calls.append(
                ToolCall(
                    id=tc.get("id") or f"ollama_call_{idx}",
                    name=fn["name"],
                    arguments=_parse_args(fn.get("arguments")),
                )
            )
    return LlmResult(
        content=(msg.get("content") or "").strip(),
        tool_calls=calls,
        provider="ollama",
        model=cfg["model"],
    )


def _default_chat(
    messages: List[Dict[str, Any]],
    tools: Optional[List[Dict[str, Any]]] = None,
) -> LlmResult:
    cfg = active_config()
    if cfg["provider"] == "ollama":
        return _call_ollama(messages, tools or [], cfg)
    return _call_openai(messages, tools or [], cfg)


# Testable seam so pytest can verify tool orchestration without network/billing
chat_completion: Callable[[List[Dict[str, Any]], Optional[List[Dict[str, Any]]]], LlmResult] = _default_chat
