from __future__ import annotations

import base64
import hashlib
import hmac
import os
import re
import secrets
import smtplib
import uuid
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple
from urllib.parse import urlencode

import httpx
from fastapi import Cookie, Header, HTTPException, Response

from .models import UserPublic
from .storage import store


def _load_dotenv_if_present() -> None:
    env_path = Path(__file__).resolve().parent.parent / ".env"
    if not env_path.exists():
        return
    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


_load_dotenv_if_present()

SESSION_COOKIE_NAME = "vs_session"
OTP_EXPIRY_MINUTES = 10
OTP_MAX_ATTEMPTS = 5
OTP_RESEND_COOLDOWN_SECONDS = 60
OTP_RATE_WINDOW_SECONDS = 900
OTP_RATE_MAX_SENDS = 5


def _now() -> datetime:
    return datetime.now(timezone.utc)


def _now_iso() -> str:
    return _now().isoformat()


def _app_secret() -> str:
    # Ephemeral fallback only for local dev when APP_AUTH_SECRET is unset
    secret = os.getenv("APP_AUTH_SECRET")
    if not secret:
        secret = os.setdefault("_VIVAHSTHAN_DEV_SECRET", secrets.token_hex(32))
    return secret


def normalize_email(email: str) -> str:
    norm = email.strip().lower()
    if not re.match(r"^[^@\s]+@[^@\s]+\.[^@\s]+$", norm):
        raise HTTPException(status_code=422, detail="Enter a valid email address.")
    return norm


def validate_strong_password(password: str, confirm_password: str) -> None:
    errors: List[str] = []
    if len(password) < 12:
        errors.append("at least 12 characters")
    if not re.search(r"[A-Z]", password):
        errors.append("an uppercase letter")
    if not re.search(r"[a-z]", password):
        errors.append("a lowercase letter")
    if not re.search(r"\d", password):
        errors.append("a number")
    if not re.search(r"[^A-Za-z0-9]", password):
        errors.append("a special character")
    if errors:
        raise HTTPException(
            status_code=422,
            detail=f"Password must contain {', '.join(errors)}.",
        )
    if password != confirm_password:
        raise HTTPException(status_code=422, detail="Password and confirmation do not match.")


def hash_password(password: str) -> str:
    salt = os.urandom(16)
    digest = hashlib.scrypt(
        password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32
    )
    return (
        f"scrypt${base64.b64encode(salt).decode('ascii')}"
        f"${base64.b64encode(digest).decode('ascii')}"
    )


def verify_password(password: str, stored_hash: Optional[str]) -> bool:
    if not stored_hash or not stored_hash.startswith("scrypt$"):
        return False
    try:
        _, salt_b64, hash_b64 = stored_hash.split("$", 2)
        salt = base64.b64decode(salt_b64)
        expected = base64.b64decode(hash_b64)
        computed = hashlib.scrypt(
            password.encode("utf-8"), salt=salt, n=2**14, r=8, p=1, dklen=32
        )
        return hmac.compare_digest(computed, expected)
    except Exception:
        return False


def get_provider_status() -> Dict[str, Any]:
    smtp_missing = [
        name
        for name in ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD")
        if not os.getenv(name)
    ]
    google_missing = [
        name
        for name in ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")
        if not os.getenv(name)
    ]
    return {
        "emailOtpConfigured": len(smtp_missing) == 0,
        "googleOAuthConfigured": len(google_missing) == 0,
        "missingSmtpEnv": smtp_missing,
        "missingGoogleEnv": google_missing,
    }


def _default_smtp_sender(email_to: str, subject: str, text_body: str, html_body: str) -> None:
    host = os.getenv("SMTP_HOST", "")
    port = int(os.getenv("SMTP_PORT", "587"))
    user = os.getenv("SMTP_USER", "")
    password = os.getenv("SMTP_PASSWORD", "")
    sender = os.getenv("SMTP_FROM") or user

    if not host or not user or not password:
        missing = [k for k, v in (("SMTP_HOST", host), ("SMTP_USER", user), ("SMTP_PASSWORD", password)) if not v]
        raise HTTPException(
            status_code=503,
            detail=(
                f"Email OTP delivery is not configured on the backend (missing: {', '.join(missing)}). "
                "Configure SMTP credentials in backend/.env to deliver verification codes."
            ),
        )

    msg = EmailMessage()
    msg["Subject"] = subject
    msg["From"] = sender
    msg["To"] = email_to
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=12) as server:
                server.login(user, password)
                server.send_message(msg)
        else:
            with smtplib.SMTP(host, port, timeout=12) as server:
                server.ehlo()
                server.starttls()
                server.login(user, password)
                server.send_message(msg)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Email delivery service failed to send verification code: {exc}",
        ) from exc


# Overridable hook for unit tests
email_sender: Callable[[str, str, str, str], None] = _default_smtp_sender


def _otp_hash(email: str, purpose: str, code: str) -> str:
    payload = f"{email}:{purpose}:{code}:{_app_secret()}".encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def issue_and_send_otp(email: str, purpose: str, full_name: str) -> Dict[str, Any]:
    key = f"{purpose}::{email}"
    now = _now()
    existing = store.get_item("otps", key)

    send_count = 1
    window_start = now
    if existing:
        cooldown_until = existing.get("cooldownUntil")
        if cooldown_until and now < datetime.fromisoformat(cooldown_until):
            wait_sec = max(1, int((datetime.fromisoformat(cooldown_until) - now).total_seconds()))
            raise HTTPException(
                status_code=429,
                detail=f"Please wait {wait_sec} seconds before requesting another code.",
            )
        prev_window = existing.get("sendWindowStart")
        if prev_window and (now - datetime.fromisoformat(prev_window)).total_seconds() < OTP_RATE_WINDOW_SECONDS:
            window_start = datetime.fromisoformat(prev_window)
            send_count = int(existing.get("sendCount", 0)) + 1
            if send_count > OTP_RATE_MAX_SENDS:
                raise HTTPException(
                    status_code=429,
                    detail="Too many verification code requests. Please try again in 15 minutes.",
                )

    code = f"{secrets.randbelow(1000000):06d}"
    subject = (
        "VivahSthan — Verify your email address"
        if purpose == "verify_email"
        else "VivahSthan — Password reset verification code"
    )
    action_text = (
        "verify your VivahSthan account"
        if purpose == "verify_email"
        else "reset your VivahSthan password"
    )
    text_body = (
        f"Hello {full_name},\n\n"
        f"Use the 6-digit verification code below to {action_text}:\n\n"
        f"    {code}\n\n"
        f"This code expires in {OTP_EXPIRY_MINUTES} minutes and can only be used once.\n"
        "If you did not request this, you can safely ignore this email.\n"
    )
    html_body = (
        f"<div style='font-family:sans-serif;color:#10291F;background:#F8F5ED;padding:24px;border-radius:12px;'>"
        f"<h2 style='margin:0 0 12px;color:#193B2D;'>VivahSthan Verification</h2>"
        f"<p>Hello {full_name},</p>"
        f"<p>Use this single-use code to {action_text}:</p>"
        f"<div style='font-size:28px;font-weight:700;letter-spacing:6px;padding:14px 20px;"
        f"background:#FFFFFF;border:1px solid #DFD9C9;border-radius:10px;display:inline-block;'>{code}</div>"
        f"<p style='margin-top:14px;font-size:13px;color:#5C6860;'>Expires in {OTP_EXPIRY_MINUTES} minutes.</p>"
        f"</div>"
    )

    # Attempt real delivery BEFORE claiming an OTP was sent
    email_sender(email, subject, text_body, html_body)

    record = {
        "key": key,
        "email": email,
        "purpose": purpose,
        "otpHash": _otp_hash(email, purpose, code),
        "expiresAt": (now + timedelta(minutes=OTP_EXPIRY_MINUTES)).isoformat(),
        "cooldownUntil": (now + timedelta(seconds=OTP_RESEND_COOLDOWN_SECONDS)).isoformat(),
        "sendWindowStart": window_start.isoformat(),
        "sendCount": send_count,
        "attemptsLeft": OTP_MAX_ATTEMPTS,
        "used": False,
        "createdAt": now.isoformat(),
    }
    store.put_item("otps", key, record)
    return {
        "sent": True,
        "expiresInSeconds": OTP_EXPIRY_MINUTES * 60,
        "resendCooldownSeconds": OTP_RESEND_COOLDOWN_SECONDS,
    }


def verify_and_consume_otp(email: str, purpose: str, otp: str) -> None:
    key = f"{purpose}::{email}"
    rec = store.get_item("otps", key)
    if not rec:
        raise HTTPException(status_code=400, detail="No active verification code found. Request a new code.")
    if rec.get("used"):
        raise HTTPException(status_code=400, detail="This verification code has already been used. Request a new code.")
    if int(rec.get("attemptsLeft", 0)) <= 0:
        raise HTTPException(status_code=429, detail="Too many incorrect attempts. Request a new verification code.")
    now = _now()
    if now > datetime.fromisoformat(rec["expiresAt"]):
        raise HTTPException(status_code=400, detail="Verification code expired. Please request a new code.")

    expected = rec["otpHash"]
    candidate = _otp_hash(email, purpose, otp.strip())
    if not hmac.compare_digest(expected, candidate):
        attempts_left = max(0, int(rec["attemptsLeft"]) - 1)
        rec["attemptsLeft"] = attempts_left
        store.put_item("otps", key, rec)
        raise HTTPException(
            status_code=400,
            detail=f"Invalid verification code. {attempts_left} attempt(s) remaining.",
        )

    rec["used"] = True
    rec["usedAt"] = now.isoformat()
    store.put_item("otps", key, rec)


def find_user_by_email(email: str) -> Optional[Dict[str, Any]]:
    norm = email.strip().lower()
    for raw in store.list_collection("users"):
        if raw.get("email") == norm:
            return raw
    return None


def to_public_user(raw: Dict[str, Any]) -> UserPublic:
    return UserPublic(
        userId=raw["userId"],
        fullName=raw["fullName"],
        email=raw["email"],
        isVerified=bool(raw.get("isVerified")),
        authProviders=list(raw.get("authProviders", [])),
        createdAt=raw["createdAt"],
    )


def _sign_session_id(session_id: str) -> str:
    sig = hmac.new(
        _app_secret().encode("utf-8"),
        session_id.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    return f"vs_{session_id}.{sig}"


def _verify_token_signature(token: str) -> Optional[str]:
    if not token.startswith("vs_") or "." not in token:
        return None
    body, sig = token[3:].split(".", 1)
    expected = hmac.new(
        _app_secret().encode("utf-8"),
        body.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()
    if not hmac.compare_digest(sig, expected):
        return None
    return body


def create_session(user: Dict[str, Any], remember_me: bool, response: Response) -> Tuple[str, str]:
    session_id = uuid.uuid4().hex
    ttl_hours = 24 * 30 if remember_me else 24
    expires_at = (_now() + timedelta(hours=ttl_hours)).isoformat()
    token = _sign_session_id(session_id)

    store.put_item(
        "sessions",
        session_id,
        {
            "sessionId": session_id,
            "userId": user["userId"],
            "rememberMe": remember_me,
            "expiresAt": expires_at,
            "createdAt": _now_iso(),
        },
    )
    response.set_cookie(
        key=SESSION_COOKIE_NAME,
        value=token,
        httponly=True,
        samesite="lax",
        path="/",
        max_age=ttl_hours * 3600 if remember_me else None,
    )
    return token, expires_at


def _extract_token(
    authorization: Optional[str], cookie_token: Optional[str]
) -> Optional[str]:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization.split(" ", 1)[1].strip()
    return cookie_token


def get_optional_session_and_user(
    authorization: Optional[str] = Header(default=None),
    vs_session: Optional[str] = Cookie(default=None),
) -> Tuple[Optional[str], Optional[Dict[str, Any]]]:
    token = _extract_token(authorization, vs_session)
    if not token:
        return None, None
    session_id = _verify_token_signature(token)
    if not session_id:
        return None, None
    sess = store.get_item("sessions", session_id)
    if not sess:
        return None, None
    if _now() > datetime.fromisoformat(sess["expiresAt"]):
        store.delete_item("sessions", session_id)
        return None, None
    user = store.get_item("users", sess["userId"])
    if not user:
        return None, None
    return session_id, user


def require_verified_user(
    authorization: Optional[str] = Header(default=None),
    vs_session: Optional[str] = Cookie(default=None),
) -> UserPublic:
    _, user = get_optional_session_and_user(authorization, vs_session)
    if not user:
        raise HTTPException(status_code=401, detail="Authentication required. Please sign in.")
    if not user.get("isVerified"):
        raise HTTPException(
            status_code=403,
            detail="Verify your email address before accessing celebrations.",
        )
    return to_public_user(user)


def revoke_current_session(
    response: Response,
    authorization: Optional[str] = Header(default=None),
    vs_session: Optional[str] = Cookie(default=None),
) -> None:
    token = _extract_token(authorization, vs_session)
    if token:
        session_id = _verify_token_signature(token)
        if session_id:
            store.delete_item("sessions", session_id)
    response.delete_cookie(key=SESSION_COOKIE_NAME, path="/")


def build_google_auth_url(redirect_uri_override: Optional[str] = None) -> str:
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET")
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=503,
            detail=(
                "Google OAuth is not configured on the backend (missing GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). "
                "Add them to backend/.env to enable Continue with Google."
            ),
        )
    frontend_url = os.getenv("FRONTEND_URL", "http://localhost:5188").rstrip("/")
    redirect_uri = redirect_uri_override or os.getenv(
        "GOOGLE_REDIRECT_URI", f"{frontend_url}/auth/google/callback"
    )
    state = secrets.token_urlsafe(24)
    store.put_item(
        "oauth_states",
        state,
        {
            "state": state,
            "redirectUri": redirect_uri,
            "expiresAt": (_now() + timedelta(minutes=10)).isoformat(),
        },
    )
    query = urlencode(
        {
            "client_id": client_id,
            "redirect_uri": redirect_uri,
            "response_type": "code",
            "scope": "openid email profile",
            "state": state,
            "prompt": "select_account",
        }
    )
    return f"https://accounts.google.com/o/oauth2/v2/auth?{query}"


def exchange_google_code(code: str, state: str) -> Dict[str, Any]:
    client_id = os.getenv("GOOGLE_CLIENT_ID")
    client_secret = os.getenv("GOOGLE_CLIENT_SECRET")
    if not client_id or not client_secret:
        raise HTTPException(
            status_code=503,
            detail="Google OAuth is not configured on the backend.",
        )

    state_rec = store.get_item("oauth_states", state)
    if not state_rec:
        raise HTTPException(status_code=400, detail="Invalid or expired Google OAuth state.")
    store.delete_item("oauth_states", state)
    if _now() > datetime.fromisoformat(state_rec["expiresAt"]):
        raise HTTPException(status_code=400, detail="Google OAuth session expired. Try signing in again.")

    with httpx.Client(timeout=12.0) as client:
        token_resp = client.post(
            "https://oauth2.googleapis.com/token",
            data={
                "code": code,
                "client_id": client_id,
                "client_secret": client_secret,
                "redirect_uri": state_rec["redirectUri"],
                "grant_type": "authorization_code",
            },
        )
        if token_resp.status_code != 200:
            raise HTTPException(
                status_code=400,
                detail="Failed to exchange Google authorization code.",
            )
        access_token = token_resp.json().get("access_token")
        if not access_token:
            raise HTTPException(status_code=400, detail="Missing access token from Google.")

        info_resp = client.get(
            "https://www.googleapis.com/oauth2/v3/userinfo",
            headers={"Authorization": f"Bearer {access_token}"},
        )
        if info_resp.status_code != 200:
            raise HTTPException(status_code=400, detail="Could not verify Google account identity.")
        info = info_resp.json()

    if not info.get("email") or not info.get("email_verified"):
        raise HTTPException(
            status_code=403,
            detail="Google account must have a verified email address.",
        )

    email = info["email"].strip().lower()
    existing = find_user_by_email(email)
    if existing:
        providers = list(existing.get("authProviders", []))
        if "google" not in providers:
            providers.append("google")
        existing["authProviders"] = providers
        existing["isVerified"] = True
        existing["googleSub"] = info.get("sub")
        if not existing.get("fullName") and info.get("name"):
            existing["fullName"] = info["name"]
        existing["updatedAt"] = _now_iso()
        store.put_item("users", existing["userId"], existing)
        return existing

    user_id = f"usr_{uuid.uuid4().hex[:10]}"
    new_user = {
        "userId": user_id,
        "fullName": info.get("name") or email.split("@")[0],
        "email": email,
        "passwordHash": None,
        "isVerified": True,
        "authProviders": ["google"],
        "googleSub": info.get("sub"),
        "createdAt": _now_iso(),
        "updatedAt": _now_iso(),
    }
    store.put_item("users", user_id, new_user)
    return new_user
