"""Sign up, sign in, and the try-it-out demo."""
from __future__ import annotations

import os
import secrets
import time
from typing import Any, Dict

from fastapi import APIRouter, Depends

from ..access import current_user, stop
from ..models import LoginRequest, RegisterRequest, User
from ..repo import repo
from ..sample import create_sample_wedding
from ..security import check_password, hash_password, make_session

router = APIRouter(prefix="/api/auth", tags=["accounts"])
MAX_TRIES, LOCK_SECONDS = 10, 300
_DUMMY = hash_password("no such user")


def _session(user: User, **extra: Any) -> Dict[str, Any]:
    return {**make_session(user.username, user.stamp), "user": _public(user), **extra}


def _public(user: User) -> Dict[str, Any]:
    return {"username": user.username, "name": user.name, "role": user.role, "weddingId": user.weddingId}


@router.post("/register", status_code=201)
def register(body: RegisterRequest) -> Dict[str, Any]:
    user = User(username=body.username.lower(), name=body.name.strip(), role="organizer", passwordHash=hash_password(body.password), stamp=secrets.token_hex(8))
    if not repo.create_user(user):
        raise stop(409, "That username is taken. Please choose another, or sign in.", "USERNAME_TAKEN")
    return _session(user)


@router.post("/login")
def login(body: LoginRequest) -> Dict[str, Any]:
    user = repo.get_user(body.username.strip())
    if user and user.lockedUntil > time.time():
        raise stop(429, "Too many wrong tries. Please wait five minutes and try again.", "LOCKED")
    # The same work is done for unknown usernames, so timing does not reveal who has an account
    good = check_password(body.password, user.passwordHash if user else _DUMMY)
    if not user or not good:
        if user:
            tries = user.failedLogins + 1
            locked = int(time.time()) + LOCK_SECONDS if tries >= MAX_TRIES else 0
            repo.update_user(user.username, failedLogins=0 if locked else tries, lockedUntil=locked)
        raise stop(401, "That username and password do not match.", "WRONG_PASSWORD")
    if user.failedLogins:
        repo.update_user(user.username, failedLogins=0)
    return _session(user)


@router.get("/me")
def me(user: User = Depends(current_user)) -> Dict[str, Any]:
    return _public(user)


def demo_is_on() -> bool:
    return os.getenv("DEMO_ENABLED", "true").lower() == "true"


@router.post("/demo", status_code=201)
def demo() -> Dict[str, Any]:
    """A private copy of the sample wedding, so people can try everything without signing up."""
    if not demo_is_on():
        raise stop(404, "The demo is switched off.", "NOT_FOUND")
    user = User(username=f"demo-{secrets.token_hex(6)}", name="Demo Organizer", role="organizer", passwordHash=hash_password(secrets.token_hex(16)), stamp=secrets.token_hex(8))
    repo.create_user(user)
    wedding = create_sample_wedding(repo, user.username, user.name)
    return _session(user, weddingId=wedding.weddingId)
