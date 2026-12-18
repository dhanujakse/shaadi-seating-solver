"""Who is asking, and are they allowed to see this wedding?"""
from __future__ import annotations

from typing import Any, Optional, Type, TypeVar

from fastapi import Depends, Header, HTTPException, Request
from pydantic import BaseModel, ValidationError

from . import ids
from .models import Event, User, Wedding
from .repo import repo
from .security import read_session

M = TypeVar("M", bound=BaseModel)


def stop(status: int, message: str, code: str = "") -> HTTPException:
    return HTTPException(status_code=status, detail={"message": message, "code": code or f"HTTP_{status}"})


def current_user(authorization: Optional[str] = Header(default=None)) -> User:
    session = read_session(authorization[7:]) if authorization and authorization.startswith("Bearer ") else None
    user = repo.get_user(session["u"]) if session else None
    if not user or user.stamp != session["s"]:  # type: ignore[index]
        raise stop(401, "Please sign in again.", "SIGN_IN")
    return user


def organizer(user: User = Depends(current_user)) -> User:
    if user.role != "organizer":
        raise stop(403, "Only the wedding organizer can do this.", "ORGANIZER_ONLY")
    return user


def _wedding_for(request: Request, user: User) -> Wedding:
    """Every ID in the web address must belong to a wedding this person may open.

    Somebody else's wedding gives the same answer as one that does not exist.
    """
    weddings = set()
    for name, value in request.path_params.items():
        if name.endswith("_id"):
            if not ids.is_valid(value):
                raise stop(404, "We could not find that.", "NOT_FOUND")
            weddings.add(ids.wedding_of(value))
    wedding = repo.get_wedding(weddings.pop()) if len(weddings) == 1 else None
    allowed = wedding and (wedding.ownerId == user.username.lower() if user.role == "organizer" else user.weddingId == wedding.weddingId)
    if not allowed:
        raise stop(404, "We could not find that.", "NOT_FOUND")
    return wedding if user.role == "organizer" else wedding.model_copy(update={"ownerId": ""})  # type: ignore[union-attr]


def my_wedding(request: Request, user: User = Depends(organizer)) -> Wedding:
    """Organizer only."""
    return _wedding_for(request, user)


def our_wedding(request: Request, user: User = Depends(current_user)) -> Wedding:
    """Organizer or couple."""
    return _wedding_for(request, user)


def found(item: Optional[M], what: str) -> M:
    if item is None:
        raise stop(404, f"That {what} no longer exists.", "NOT_FOUND")
    return item


def event_or_404(event_id: str) -> Event:
    return found(repo.get_event(event_id), "event")


def merged(model: Type[M], current: M, changes: BaseModel, **extra: Any) -> M:
    """Applies only the fields that were sent, and checks the result like a new record."""
    try:
        return model(**{**current.model_dump(), **changes.model_dump(exclude_unset=True), **extra})
    except ValidationError as err:
        raise stop(422, friendly(err), "INVALID") from None


def friendly(err: Any) -> str:
    """One readable sentence from a validation error."""
    first = err.errors()[0]
    where = [str(p) for p in first["loc"] if isinstance(p, str) and p not in ("body", "query", "path")]
    message = first["msg"].removeprefix("Value error, ")
    if first["type"] == "value_error" or not where:
        return message
    field = "".join(" " + ch.lower() if ch.isupper() else ch for ch in where[-1]).strip()
    return f"Please check “{field}”: {message[0].lower()}{message[1:]}"

