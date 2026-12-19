"""Passwords, login sessions and the secret links that guests receive."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import secrets
import time
from functools import lru_cache
from pathlib import Path
from typing import Any, Dict, Optional

SESSION_SECONDS = 12 * 3600
REMEMBERED_SECONDS = 30 * 86400  # when somebody ticks "Remember me on this device"
DATA_DIR = Path(os.getenv("LOCAL_DATA_DIR") or Path(__file__).resolve().parents[2] / ".data")


@lru_cache(maxsize=1)
def _secret() -> bytes:
    arn = os.getenv("APP_SECRET_ARN")
    if arn:
        import boto3

        return boto3.client("secretsmanager").get_secret_value(SecretId=arn)["SecretString"].encode()
    if os.getenv("APP_SECRET"):
        return os.environ["APP_SECRET"].encode()
    if os.getenv("AWS_LAMBDA_FUNCTION_NAME"):
        raise RuntimeError("APP_SECRET_ARN is not set")
    path = DATA_DIR / "secret.key"  # created once on a developer's computer, never committed
    if not path.exists():
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(secrets.token_hex(32))
    return path.read_text().strip().encode()


def _b64(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def _unb64(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _mac(purpose: str, message: str, size: int = 16) -> bytes:
    return hmac.new(_secret(), f"{purpose}|{message}".encode(), hashlib.sha256).digest()[:size]


# ── Passwords ─────────────────────────────────────────────────────────────────
def hash_password(password: str, salt: Optional[str] = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=2**14, r=8, p=1)
    return f"{salt}${digest.hex()}"


def check_password(password: str, stored: str) -> bool:
    return hmac.compare_digest(hash_password(password, stored.split("$")[0]), stored)


def new_passcode() -> str:
    """Easy to read aloud: no 0/O or 1/I."""
    letters = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    return "-".join("".join(secrets.choice(letters) for _ in range(4)) for _ in range(3))


# ── Login sessions ────────────────────────────────────────────────────────────
def make_session(username: str, stamp: str, remember: bool = False) -> Dict[str, Any]:
    expires = int(time.time()) + (REMEMBERED_SECONDS if remember else SESSION_SECONDS)
    return {"token": sign("session", {"u": username, "s": stamp, "x": expires}), "expiresAt": expires}


def read_session(token: str) -> Optional[Dict[str, Any]]:
    return unsign("session", token)


def sign(purpose: str, data: Dict[str, Any]) -> str:
    """A note only this server can write. data["x"] is when it stops being valid."""
    body = _b64(json.dumps(data).encode())
    return f"{body}.{_b64(_mac(purpose, body, 32))}"


def unsign(purpose: str, token: str) -> Optional[Dict[str, Any]]:
    try:
        body, sig = token.split(".")
        if not hmac.compare_digest(_unb64(sig), _mac(purpose, body, 32)):
            return None
        data = json.loads(_unb64(body))
        return data if data["x"] > time.time() else None
    except (ValueError, KeyError, TypeError):
        return None


def code_hash(email: str, code: str) -> str:
    return _b64(_mac("email-code", f"{email}|{code}", 32))


# ── Secret links ──────────────────────────────────────────────────────────────
# A link holds an ID plus a 128-bit signature only this server can produce, so nothing secret
# has to be stored, and the same QR code can be shown again at any time.
def make_link(purpose: str, record_id: str, variant: str = "") -> str:
    return _b64(_mac(purpose, f"{record_id}|{variant}") + record_id.encode())


def link_target(token: str) -> Optional[str]:
    """The ID inside a link. Not trusted until link_is_valid() says so."""
    try:
        raw = _unb64(token)
        return raw[16:].decode("ascii") if len(raw) > 16 else None
    except ValueError:
        return None


def link_is_valid(purpose: str, token: str, variant: str = "") -> bool:
    target = link_target(token)
    return bool(target) and hmac.compare_digest(token, make_link(purpose, target, variant))
