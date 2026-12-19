"""Sign up, sign in, forgotten passwords, and the try-it-out demo."""
from __future__ import annotations

import hmac
import os
import secrets
import time
from typing import Any, Dict, Optional

from fastapi import APIRouter, Depends

from .. import outside
from ..access import current_user, stop
from ..models import EmailRequest, GoogleReturn, LoginRequest, RegisterRequest, ResetPasswordRequest, User
from ..repo import repo
from ..sample import create_sample_wedding
from ..security import check_password, code_hash, hash_password, make_session

router = APIRouter(prefix="/api/auth", tags=["accounts"])
MAX_TRIES, LOCK_SECONDS = 10, 300
CODE_MINUTES, CODE_TRIES, CODE_WAIT_SECONDS, CODES_PER_WINDOW, WINDOW_SECONDS = 10, 5, 60, 5, 900
_DUMMY = hash_password("no such user")


def _session(user: User, remember: bool = False, **extra: Any) -> Dict[str, Any]:
    return {**make_session(user.username, user.stamp, remember), "user": _public(user), **extra}


def _public(user: User) -> Dict[str, Any]:
    return {"username": user.username, "name": user.name, "role": user.role, "weddingId": user.weddingId}


def _organizer(email: str, name: str, **fields: Any) -> User:
    return User(**{"username": email, "name": name.strip(), "role": "organizer", "passwordHash": "", "stamp": secrets.token_hex(8), **fields})


@router.get("/providers")
def providers() -> Dict[str, bool]:
    """Which extra ways to sign in are set up on this server."""
    return {"googleOAuthConfigured": outside.google_is_on(), "emailOtpConfigured": outside.mail_is_on()}


@router.post("/register", status_code=201)
def register(body: RegisterRequest) -> Dict[str, Any]:
    user = _organizer(body.email, body.fullName, passwordHash=hash_password(body.password))
    if not repo.create_user(user):
        raise stop(409, "There is already an account with this email. Please sign in instead.", "EMAIL_TAKEN")
    return _session(user, remember=True)


@router.post("/login")
def login(body: LoginRequest) -> Dict[str, Any]:
    user = repo.get_user(body.username.strip())
    if user and user.lockedUntil > time.time():
        raise stop(429, "Too many wrong tries. Please wait five minutes and try again.", "LOCKED")
    # The same work is done for unknown usernames, so timing does not reveal who has an account
    good = check_password(body.password, (user.passwordHash if user else "") or _DUMMY)
    if user and not user.passwordHash:
        raise stop(400, "This account opens with Google. Please use “Continue with Google”.", "USE_GOOGLE")
    if not user or not good:
        if user:
            tries = user.failedLogins + 1
            locked = int(time.time()) + LOCK_SECONDS if tries >= MAX_TRIES else 0
            repo.update_user(user.username, failedLogins=0 if locked else tries, lockedUntil=locked)
        name = "email" if "@" in body.username else "username"
        raise stop(401, f"That {name} and password do not match.", "WRONG_PASSWORD")
    if user.failedLogins:
        repo.update_user(user.username, failedLogins=0)
    return _session(user, body.rememberMe)


@router.get("/me")
def me(user: User = Depends(current_user)) -> Dict[str, Any]:
    return _public(user)


# ── Google ────────────────────────────────────────────────────────────────────
@router.get("/google/start")
def google_start(redirectUri: Optional[str] = None) -> Dict[str, str]:
    return {"authUrl": outside.google_address(redirectUri)}


@router.post("/google/callback")
def google_callback(body: GoogleReturn) -> Dict[str, Any]:
    person = outside.google_person(body.code, body.state)
    user = _organizer(person["email"], person["name"], emailVerified=True)
    if not repo.create_user(user):
        user = repo.get_user(person["email"])  # type: ignore[assignment]
        if user.role != "organizer":
            raise stop(409, "This email is already used as a couple's login. Please sign in with that passcode.", "EMAIL_TAKEN")
        if not user.emailVerified:
            # Anybody could have signed up with this address. Google has now shown who really owns it,
            # so the earlier password stops working and whoever chose it is signed out.
            repo.update_user(user.username, emailVerified=True, passwordHash="", stamp=secrets.token_hex(8), failedLogins=0, lockedUntil=0)
            user = repo.get_user(person["email"])  # type: ignore[assignment]
    return _session(user, body.rememberMe)


# ── Forgotten password ────────────────────────────────────────────────────────
@router.post("/forgot-password")
@router.post("/resend-otp", include_in_schema=False)
def forgot_password(body: EmailRequest) -> Dict[str, Any]:
    """Sends a six-digit code. The answer is the same whether or not the email has an account."""
    if not outside.mail_is_on():
        raise stop(503, "Password reset by email is not set up yet.", "MAIL_OFF")
    now, code, trouble = int(time.time()), f"{secrets.randbelow(10**6):06d}", []

    def edit(d: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        trouble.clear()
        sent = [t for t in d.get("sent", []) if t > now - WINDOW_SECONDS]
        if sent and sent[-1] > now - CODE_WAIT_SECONDS:
            trouble.append(f"Please wait {sent[-1] + CODE_WAIT_SECONDS - now} seconds before asking for another code.")
        elif len(sent) >= CODES_PER_WINDOW:
            trouble.append("You have asked for many codes. Please try again in 15 minutes.")
        return None if trouble else {"hash": code_hash(body.email, code), "until": now + CODE_MINUTES * 60, "tries": 0, "sent": [*sent, now]}

    repo.edit_email_code(body.email, edit)
    if trouble:
        raise stop(429, trouble[0], "WAIT")
    user = repo.get_user(body.email)
    if user and user.role == "organizer":
        outside.send_mail(body.email, "Your VivahSthan code", (
            f"Hello {user.name},\n\nUse this code to choose a new password:\n\n    {code}\n\n"
            f"It works once, for {CODE_MINUTES} minutes. If you did not ask for it, you can ignore this email.\n"
        ))
    return {"sent": True, "resendCooldownSeconds": CODE_WAIT_SECONDS}


@router.post("/reset-password")
def reset_password(body: ResetPasswordRequest) -> Dict[str, bool]:
    good = []

    def edit(d: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        good.clear()
        if not d.get("hash") or d["until"] < time.time() or d["tries"] >= CODE_TRIES:
            return None
        if hmac.compare_digest(d["hash"], code_hash(body.email, body.otp)):
            good.append(True)
            return {**d, "hash": ""}  # a code works once
        return {**d, "tries": d["tries"] + 1}

    repo.edit_email_code(body.email, edit)
    user = repo.get_user(body.email) if good else None
    if not user or user.role != "organizer":
        raise stop(400, "That code is wrong or too old. Please check it, or ask for a new one.", "WRONG_CODE")
    repo.update_user(user.username, passwordHash=hash_password(body.newPassword), stamp=secrets.token_hex(8), emailVerified=True, failedLogins=0, lockedUntil=0)
    return {"reset": True}


# ── Demo ──────────────────────────────────────────────────────────────────────
def demo_is_on() -> bool:
    return os.getenv("DEMO_ENABLED", "true").lower() == "true"


@router.post("/demo", status_code=201)
def demo() -> Dict[str, Any]:
    """A private copy of the sample wedding, so people can try everything without signing up."""
    if not demo_is_on():
        raise stop(404, "The demo is switched off.", "NOT_FOUND")
    user = _organizer(f"demo-{secrets.token_hex(6)}", "Demo Organizer", passwordHash=hash_password(secrets.token_hex(16)))
    repo.create_user(user)
    wedding = create_sample_wedding(repo, user.username, user.name)
    return _session(user, weddingId=wedding.weddingId)
