"""Modular multilingual Speech-to-Text and Text-to-Speech via OpenAI Audio APIs."""
from __future__ import annotations

import json
import logging
import os
import urllib.error
import urllib.request
import uuid
from typing import Callable, Dict, Optional

from ..access import stop
from .llm import active_config

log = logging.getLogger("assistant.voice")

MAX_AUDIO_BYTES = 4 * 1024 * 1024  # a few minutes of speech; AWS Lambda takes no more than about 4.5 MB


def _valid_openai_key() -> str:
    raw = os.getenv("OPENAI_API_KEY", "").strip()
    if not raw or raw.startswith("<") or "your-" in raw.lower() or "replace-" in raw.lower():
        return ""
    return raw


def _default_transcribe(
    audio_bytes: bytes,
    filename: str,
    content_type: str,
    language_hint: Optional[str] = None,
) -> Dict[str, str]:
    api_key = _valid_openai_key()
    if not api_key:
        raise stop(
            503,
            "OpenAI API key is required for voice transcription. Add OPENAI_API_KEY in .env.",
            "LLM_OFF",
        )
    if not audio_bytes:
        raise stop(422, "The recorded audio clip was empty.", "EMPTY_AUDIO")
    if len(audio_bytes) > MAX_AUDIO_BYTES:
        raise stop(413, "Audio clip is too large (max 4 MB).", "AUDIO_TOO_LARGE")

    cfg = active_config()
    base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    stt_model = os.getenv("OPENAI_STT_MODEL", "whisper-1")
    boundary = f"----VivahSthanVoice{uuid.uuid4().hex}"

    fields: Dict[str, str] = {
        "model": stt_model,
        "response_format": "verbose_json",
        "prompt": (
            "VivahSthan Indian wedding planner. Terms: Mehendi, Haldi, Sangeet, Baraat, "
            "Reception, Mandap, English, Hindi, Tamil, தமிழ், हिन्दी."
        ),
    }
    if language_hint and language_hint in ("en", "hi", "ta"):
        fields["language"] = language_hint

    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(
            (
                f"--{boundary}\r\n"
                f'Content-Disposition: form-data; name="{k}"\r\n\r\n'
                f"{v}\r\n"
            ).encode("utf-8")
        )
    safe_name = (filename or "voice.webm").replace('"', "")
    safe_type = content_type or "audio/webm"
    parts.append(
        (
            f"--{boundary}\r\n"
            f'Content-Disposition: form-data; name="file"; filename="{safe_name}"\r\n'
            f"Content-Type: {safe_type}\r\n\r\n"
        ).encode("utf-8")
        + audio_bytes
        + f"\r\n--{boundary}--\r\n".encode("utf-8")
    )
    body = b"".join(parts)

    req = urllib.request.Request(
        f"{base_url}/audio/transcriptions",
        data=body,
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": f"multipart/form-data; boundary={boundary}",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:  # noqa: S310
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        log.warning("openai stt error: %s (provider=%s)", err.code, cfg["provider"])
        if err.code == 401:
            raise stop(502, "OpenAI rejected the API key.", "LLM_AUTH") from None
        if err.code == 429:
            raise stop(502, "OpenAI billing quota reached for voice transcription.", "LLM_QUOTA") from None
        raise stop(502, "Could not transcribe voice right now.", "STT_ERROR") from None
    except (OSError, ValueError) as err:
        log.warning("openai stt unreachable: %s", type(err).__name__)
        raise stop(502, "Could not reach OpenAI voice service.", "STT_DOWN") from None

    return {
        "text": (data.get("text") or "").strip(),
        "language": data.get("language") or language_hint or "auto",
    }


def _default_speak(text: str) -> bytes:
    api_key = _valid_openai_key()
    if not api_key:
        raise stop(503, "OpenAI API key is required for voice playback.", "LLM_OFF")
    clean = text.strip()
    if not clean:
        raise stop(422, "Nothing to read aloud.", "EMPTY_TEXT")

    base_url = os.getenv("OPENAI_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    tts_model = os.getenv("OPENAI_TTS_MODEL", "tts-1")
    voice_name = os.getenv("OPENAI_TTS_VOICE", "nova")
    payload = {
        "model": tts_model,
        "voice": voice_name,
        "input": clean[:2500],
        "response_format": "mp3",
    }
    req = urllib.request.Request(
        f"{base_url}/audio/speech",
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Authorization": f"Bearer {api_key}",
            "Content-Type": "application/json",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=45) as resp:  # noqa: S310
            return resp.read()
    except urllib.error.HTTPError as err:
        log.warning("openai tts error: %s", err.code)
        if err.code == 429:
            raise stop(502, "OpenAI billing quota reached for voice playback.", "LLM_QUOTA") from None
        raise stop(502, "Voice synthesis failed.", "TTS_ERROR") from None
    except OSError as err:
        log.warning("openai tts unreachable: %s", type(err).__name__)
        raise stop(502, "Could not reach OpenAI voice service.", "TTS_DOWN") from None


# Overridable hooks for automated tests
transcribe_audio: Callable[[bytes, str, str, Optional[str]], Dict[str, str]] = _default_transcribe
synthesize_speech: Callable[[str], bytes] = _default_speak
