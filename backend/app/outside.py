"""The two outside services that signing in can use: Google, and a mail server for forgotten passwords.

Both are optional. Without their settings the rest of the website works as normal.
"""
from __future__ import annotations

import json
import logging
import os
import re
import secrets
import smtplib
import time
import urllib.error
import urllib.request
from email.message import EmailMessage
from typing import Any, Dict, Optional
from urllib.parse import urlencode, urlsplit

from .access import stop
from .security import sign, unsign

log = logging.getLogger("api")
GOOGLE_SETTINGS = ("GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET")
MAIL_SETTINGS = ("SMTP_HOST", "SMTP_USER", "SMTP_PASSWORD")
CALLBACK = "/auth/google/callback"


def google_is_on() -> bool:
    return all(os.getenv(k) for k in GOOGLE_SETTINGS)


def mail_is_on() -> bool:
    return all(os.getenv(k) for k in MAIL_SETTINGS)


def allowed_origins() -> list:
    return [o.strip().rstrip("/") for o in os.getenv("ALLOWED_ORIGINS", "http://localhost:5173").split(",") if o.strip()]


# ── Google ────────────────────────────────────────────────────────────────────
def _our_address(url: str) -> bool:
    """Google may only send people back to our own website."""
    parts = urlsplit(url)
    origin = f"{parts.scheme}://{parts.netloc}"
    on_this_computer = not os.getenv("AWS_LAMBDA_FUNCTION_NAME") and re.fullmatch(r"http://(localhost|127\.0\.0\.1)(:\d+)?", origin)
    return url == origin + CALLBACK and bool(origin in allowed_origins() or on_this_computer)


def google_address(return_to: Optional[str]) -> str:
    if not google_is_on():
        raise stop(503, "Google sign-in is not set up yet. Please use your email and password.", "GOOGLE_OFF")
    return_to = return_to or allowed_origins()[0] + CALLBACK
    if not _our_address(return_to):
        raise stop(422, "Google sign-in cannot return to that address.", "INVALID")
    state = sign("google", {"r": return_to, "n": secrets.token_hex(8), "x": int(time.time()) + 600})
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode({
        "client_id": os.environ["GOOGLE_CLIENT_ID"], "redirect_uri": return_to, "response_type": "code",
        "scope": "openid email profile", "state": state, "prompt": "select_account",
    })


def _fetch(url: str, form: Optional[Dict[str, str]] = None, token: str = "") -> Dict[str, Any]:
    request = urllib.request.Request(url, data=urlencode(form).encode() if form else None, headers={"Authorization": f"Bearer {token}"} if token else {})
    with urllib.request.urlopen(request, timeout=10) as answer:  # noqa: S310 - both addresses are fixed, below
        return json.load(answer)


def google_person(code: str, state: str) -> Dict[str, str]:
    """Who came back from Google: {"email", "name"}. Google has checked that the address is theirs."""
    note = unsign("google", state)
    if not note:
        raise stop(400, "Google sign-in took too long. Please try again.", "GOOGLE_EXPIRED")
    if not google_is_on():
        raise stop(503, "Google sign-in is not set up yet. Please use your email and password.", "GOOGLE_OFF")
    try:
        token = _fetch("https://oauth2.googleapis.com/token", form={
            "code": code, "client_id": os.environ["GOOGLE_CLIENT_ID"], "client_secret": os.environ["GOOGLE_CLIENT_SECRET"],
            "redirect_uri": note["r"], "grant_type": "authorization_code",
        })["access_token"]
        person = _fetch("https://openidconnect.googleapis.com/v1/userinfo", token=token)
    except urllib.error.HTTPError as err:
        log.warning("google said no: %s", err.code)
        raise stop(400, "Google did not accept the sign-in. Please try again.", "GOOGLE_REFUSED") from None
    except (OSError, ValueError, KeyError) as err:
        log.warning("google could not be reached: %s", type(err).__name__)
        raise stop(502, "We could not reach Google. Please try again in a minute.", "GOOGLE_DOWN") from None
    if not person.get("email") or person.get("email_verified") is not True:
        raise stop(403, "Google has not confirmed this email address yet.", "GOOGLE_UNVERIFIED")
    email = person["email"].strip().lower()
    return {"email": email, "name": (person.get("name") or email.split("@")[0])[:100]}


# ── Email ─────────────────────────────────────────────────────────────────────
def send_mail(to: str, subject: str, text: str) -> None:
    message = EmailMessage()
    message["Subject"], message["From"], message["To"] = subject, os.getenv("SMTP_FROM") or os.environ["SMTP_USER"], to
    message.set_content(text)
    host, port = os.environ["SMTP_HOST"], int(os.getenv("SMTP_PORT") or 587)
    try:
        with (smtplib.SMTP_SSL if port == 465 else smtplib.SMTP)(host, port, timeout=12) as server:
            if port != 465:
                server.starttls()
            server.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            server.send_message(message)
    except (OSError, smtplib.SMTPException) as err:
        log.warning("mail could not be sent: %s", type(err).__name__)  # never the address or the message
        raise stop(502, "We could not send the email. Please try again in a minute.", "MAIL_DOWN") from None
