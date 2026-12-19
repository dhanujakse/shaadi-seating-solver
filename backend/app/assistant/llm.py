"""Configurable LLM client supporting OpenAI API and Ollama (Qwen)."""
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


def active_config() -> Dict[str, Any]:
    explicit = os.getenv("LLM_PROVIDER", "").strip().lower()
    has_openai = bool(_valid_key(os.getenv("OPENAI_API_KEY", "")))
    has_ollama_url = bool(os.getenv("OLLAMA_BASE_URL", "").strip())
    if explicit in ("builtin", "openai", "ollama"):
        provider = explicit
    elif has_ollama_url:
        provider = "ollama"
    else:
        provider = "builtin"

    if provider == "builtin":
        return {
            "provider": "builtin",
            "model": "vivahsthan-rules",
            "baseUrl": "local",
            "configured": True,
        }
    if provider == "ollama":
        base_url = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
        model = os.getenv("OLLAMA_MODEL") or os.getenv("LLM_MODEL") or "qwen2.5:3b"
        configured = True
    else:
        base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
        model = os.getenv("OPENAI_MODEL") or os.getenv("LLM_MODEL") or "gpt-4o-mini"
        configured = has_openai

    return {
        "provider": provider,
        "model": model,
        "baseUrl": base_url,
        "configured": configured,
    }


def _post_json(url: str, body: Dict[str, Any], headers: Dict[str, str], timeout: int = 45) -> Dict[str, Any]:
    req = urllib.request.Request(
        url,
        data=json.dumps(body).encode("utf-8"),
        headers={"Content-Type": "application/json", **headers},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 - fixed configured provider URL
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
    api_key = _valid_key(os.getenv("OPENAI_API_KEY", ""))
    if not api_key:
        raise stop(
            503,
            "OpenAI API key is not set up yet. Add OPENAI_API_KEY in .env (or set LLM_PROVIDER=ollama).",
            "LLM_OFF",
        )
    payload: Dict[str, Any] = {
        "model": cfg["model"],
        "messages": messages,
        "temperature": 0.2,
    }
    if tools:
        payload["tools"] = tools
        payload["tool_choice"] = "auto"

    try:
        data = _post_json(
            f"{cfg['baseUrl']}/chat/completions",
            payload,
            {"Authorization": f"Bearer {api_key}"},
        )
    except urllib.error.HTTPError as err:
        detail_msg = ""
        try:
            err_json = json.loads(err.read().decode("utf-8"))
            detail_msg = err_json.get("error", {}).get("message", "")
        except Exception:
            detail_msg = ""
        log.warning("openai http error %s: %s", err.code, detail_msg[:200])
        if err.code == 401:
            raise stop(502, "OpenAI rejected the API key. Please check OPENAI_API_KEY in .env.", "LLM_AUTH") from None
        if err.code == 429:
            raise stop(502, "OpenAI rate limit or billing quota reached. Please check your OpenAI account.", "LLM_QUOTA") from None
        raise stop(502, detail_msg or "OpenAI could not answer right now. Please try again.", "LLM_ERROR") from None
    except (OSError, ValueError) as err:
        log.warning("openai connection error: %s", type(err).__name__)
        raise stop(502, "We could not reach OpenAI right now. Please try again in a moment.", "LLM_DOWN") from None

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
        provider="openai",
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

    payload: Dict[str, Any] = {
        "model": cfg["model"],
        "messages": messages,
        "stream": False,
        "options": {"temperature": 0.2},
    }
    if tools:
        payload["tools"] = tools

    try:
        data = _post_json(f"{cfg['baseUrl']}/api/chat", payload, headers, timeout=60)
    except urllib.error.HTTPError as err:
        log.warning("ollama http error: %s", err.code)
        raise stop(502, f"Local model service returned an error ({err.code}). Make sure {cfg['model']} is pulled.", "LLM_ERROR") from None
    except (OSError, ValueError) as err:
        log.warning("ollama unreachable: %s", type(err).__name__)
        raise stop(503, f"Ollama is not reachable at {cfg['baseUrl']}. Start Ollama or switch LLM_PROVIDER=openai.", "LLM_DOWN") from None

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
