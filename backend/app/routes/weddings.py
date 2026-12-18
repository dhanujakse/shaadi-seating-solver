"""Weddings, their events and venues, and the home screen that says what to do next."""
from __future__ import annotations

import secrets
from typing import Any, Dict, List

from fastapi import APIRouter, Depends

from .. import ids
from ..access import current_user, event_or_404, found, merged, my_wedding, organizer, our_wedding, stop
from ..models import (
    CoupleLoginRequest, Event, EventCreate, EventDuplicateRequest, EventUpdate, Guest, Layout, User, Venue, VenueCreate, VenueUpdate,
    Wedding, WeddingCreate, WeddingUpdate,
)
from ..parking import vehicles_from_replies
from ..repo import repo
from ..sample import create_sample_wedding
from ..security import hash_password, new_passcode
from ..solver.rules import capacity_of, guests_to_seat, plan_status, status_for, tables_of

router = APIRouter(prefix="/api", tags=["weddings"])


def empty_room(event: Event) -> Layout:
    return Layout(layoutId=ids.new_id(event.eventId, "l"), eventId=event.eventId, weddingId=event.weddingId, updatedAt=ids.now_iso())


# ── Weddings ──────────────────────────────────────────────────────────────────
@router.get("/weddings")
def list_weddings(user: User = Depends(organizer)) -> List[Wedding]:
    return repo.list_weddings(user.username)


@router.post("/weddings", status_code=201)
def create_wedding(body: WeddingCreate, user: User = Depends(organizer)) -> Wedding:
    now = ids.now_iso()
    return repo.save_wedding(Wedding(**body.model_dump(), weddingId=ids.new_wedding_id(), ownerId=user.username, createdAt=now, updatedAt=now))


@router.post("/weddings/sample", status_code=201)
def sample_wedding(user: User = Depends(organizer)) -> Wedding:
    return create_sample_wedding(repo, user.username, user.name)


@router.get("/weddings/{wedding_id}")
def get_wedding(wedding: Wedding = Depends(our_wedding)) -> Wedding:
    return wedding


@router.patch("/weddings/{wedding_id}")
def update_wedding(body: WeddingUpdate, wedding: Wedding = Depends(my_wedding)) -> Wedding:
    return repo.save_wedding(merged(Wedding, wedding, body, updatedAt=ids.now_iso()))


@router.delete("/weddings/{wedding_id}")
def delete_wedding(wedding: Wedding = Depends(my_wedding)) -> Dict[str, bool]:
    repo.delete_wedding(wedding.weddingId)
    return {"deleted": True}


@router.get("/weddings/{wedding_id}/couple-login")
def couple_login(wedding: Wedding = Depends(my_wedding)) -> Dict[str, Any]:
    return {"username": repo.couple_username(wedding.weddingId)}


@router.post("/weddings/{wedding_id}/couple-login")
def create_couple_login(body: CoupleLoginRequest, wedding: Wedding = Depends(my_wedding)) -> Dict[str, str]:
    """Creates or resets the couple's login. The passcode is shown once and only its hash is kept."""
    passcode = new_passcode()
    user = User(
        username=body.username.lower(), name=wedding.coupleOrFamilyNames or wedding.name, role="couple", weddingId=wedding.weddingId,
        passwordHash=hash_password(passcode), stamp=secrets.token_hex(8),
    )
    if not repo.set_couple(wedding.weddingId, user):
        raise stop(409, "That username is taken. Please choose another.", "USERNAME_TAKEN")
    repo.audit(wedding.weddingId, wedding.ownerId, "couple login created or reset")
    return {"username": user.username, "passcode": passcode}


# ── Home screen ───────────────────────────────────────────────────────────────
def _numbers(event: Event, guests: List[Guest], layout: Layout, parties: list) -> Dict[str, Any]:
    by_status = {"confirmed": 0, "declined": 0, "waiting": 0}
    coming = []
    for g in guests:
        status = status_for(g, event.eventId)
        by_status[status if status in by_status else "waiting"] += 1
        if status == "confirmed":
            coming.append(g)
    ages = {"adult": 0, "elderly": 0, "child": 0}
    for g in coming:
        ages[g.ageCategory or "adult"] += 1
    tables = tables_of(layout)
    plan = plan_status(layout, guests, event)
    return {
        "event": event,
        "people": by_status,
        "ages": ages,
        "accessible": {"needed": sum(g.requiresAccessibleSeat for g in coming), "available": sum(s.isAccessible for t in tables for s in t.seats)},
        "vehicles": vehicles_from_replies(event, guests, parties),
        "totalSeats": sum(capacity_of(t) for t in tables),
        "toSeat": len(guests_to_seat(guests, event)),
        "plan": plan,
    }


@router.get("/weddings/{wedding_id}/overview")
def overview(wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Dict[str, Any]:
    """Everything the home screen needs in one request."""
    wid = wedding.weddingId
    events, guests, venues, parties = repo.list_events(wid), repo.list_guests(wid), repo.list_venues(wid), repo.list_parties(wid)
    rows = [_numbers(ev, guests, repo.get_layout(ev.eventId) or empty_room(ev), parties) for ev in events]
    for row in rows:
        ev: Event = row["event"]
        if ev.publishedVersion:
            row["plan"].changedSincePublish = published_is_old(ev, row["plan"].toSeat)
    steps = _steps(wid, events, venues, rows, bool(guests))
    if user.role == "couple":  # unfinished plans, and who must be kept apart, stay with the organizer
        steps, rows = [], [{**row, "plan": None} for row in rows]
    return {"wedding": wedding, "events": rows, "venues": venues, "totalGuests": len(guests), "totalFamilies": len(parties), "steps": steps}


def published_is_old(event: Event, to_seat: int) -> bool:
    """True when the published plan no longer matches the working plan."""
    sheet = repo.latest_published(event.eventId)
    layout = repo.get_layout(event.eventId)
    return bool(sheet and layout and (sheet["assignments"] != layout.assignments or len(sheet["assignments"]) != to_seat))


def _steps(wid: str, events: List[Event], venues: List[Venue], rows: List[Dict[str, Any]], any_guests: bool) -> List[Dict[str, Any]]:
    """The wedding as a short to-do list, each item done or not, with a link to the right screen."""
    base = f"/app/weddings/{wid}"

    def first_without(test) -> str:
        return next((r["event"].eventId for r in rows if not test(r)), rows[0]["event"].eventId if rows else "")

    def step(key: str, title: str, hint: str, done: bool, link: str) -> Dict[str, Any]:
        return {"key": key, "title": title, "hint": hint, "done": done, "link": link}

    def seating(test) -> str:
        event_id = first_without(test)
        return f"{base}/events/{event_id}/seating" if event_id else f"{base}/events"

    has_room = lambda r: r["totalSeats"] > 0  # noqa: E731
    has_plan = lambda r: r["plan"].seated > 0  # noqa: E731
    is_public = lambda r: r["event"].publishedVersion > 0  # noqa: E731
    return [
        step("event", "Add your events", "Reception, Sangeet, ceremony: whatever you are celebrating.", bool(events), f"{base}/events"),
        step("venue", "Add the venue", "Where it happens and how many vehicles can park.", bool(venues) and all(e.venueId for e in events), f"{base}/events"),
        step("tables", "Set up the tables", "Pick a table style and we fill the room for you.", bool(rows) and all(map(has_room, rows)), seating(has_room)),
        step("guests", "Invite your guests", "Share one QR code on WhatsApp, or add guests yourself.", any_guests, f"{base}/invitation"),
        step("plan", "Make the seating plan", "One button. Families stay together.", bool(rows) and all(map(has_plan, rows)), seating(has_plan)),
        step("publish", "Publish the plan", "The couple can then see it, and you can print it.", bool(rows) and all(map(is_public, rows)), seating(is_public)),
    ]


# ── Events ────────────────────────────────────────────────────────────────────
def _check_venue(wedding_id: str, venue_id: Any) -> None:
    if venue_id and (ids.wedding_of(venue_id) != wedding_id or not repo.get_venue(venue_id)):
        raise stop(422, "Please choose a venue from this wedding.", "INVALID")


@router.get("/weddings/{wedding_id}/events")
def list_events(wedding: Wedding = Depends(our_wedding)) -> List[Event]:
    return repo.list_events(wedding.weddingId)


@router.post("/weddings/{wedding_id}/events", status_code=201)
def create_event(body: EventCreate, wedding: Wedding = Depends(my_wedding)) -> Event:
    _check_venue(wedding.weddingId, body.venueId)
    now = ids.now_iso()
    event = Event(**body.model_dump(), eventId=ids.new_id(wedding.weddingId, "e"), weddingId=wedding.weddingId, createdAt=now, updatedAt=now)
    repo.create_layout(empty_room(event))
    return repo.save_event(event)


@router.patch("/events/{event_id}")
def update_event(event_id: str, body: EventUpdate, wedding: Wedding = Depends(my_wedding)) -> Event:
    _check_venue(wedding.weddingId, body.venueId)
    merged(Event, event_or_404(event_id), body)  # validates before saving
    return found(repo.update_event(event_id, **body.model_dump(exclude_unset=True)), "event")


@router.post("/events/{event_id}/duplicate", status_code=201)
def duplicate_event(event_id: str, body: EventDuplicateRequest, wedding: Wedding = Depends(my_wedding)) -> Event:
    source, now = event_or_404(event_id), ids.now_iso()
    copy = source.model_copy(update={
        "eventId": ids.new_id(wedding.weddingId, "e"), "name": body.newName or f"{source.name} (copy)",
        "status": "draft", "publishedVersion": 0, "publishedAt": None, "createdAt": now, "updatedAt": now,
    })
    room = repo.get_layout(event_id) if body.copyLayout else None
    blank = empty_room(copy)
    repo.create_layout(blank.model_copy(update={k: getattr(room, k) for k in ("canvasWidth", "canvasHeight", "templateUsed", "objects")}) if room else blank)
    if body.copyGuestList:
        changed = []
        for g in repo.list_guests(wedding.weddingId):
            if event_id in g.attendance:
                g.attendance[copy.eventId] = g.attendance[event_id].model_copy()
                changed.append(g)
        repo.save_guests(changed)
    return repo.save_event(copy)


@router.delete("/events/{event_id}")
def delete_event(event_id: str, wedding: Wedding = Depends(my_wedding)) -> Dict[str, bool]:
    event_or_404(event_id)
    repo.delete_event(event_id)
    repo.audit(wedding.weddingId, wedding.ownerId, f"event deleted {event_id}")
    return {"deleted": True}


# ── Venues ────────────────────────────────────────────────────────────────────
@router.get("/weddings/{wedding_id}/venues")
def list_venues(wedding: Wedding = Depends(our_wedding)) -> List[Venue]:
    return repo.list_venues(wedding.weddingId)


@router.post("/weddings/{wedding_id}/venues", status_code=201)
def create_venue(body: VenueCreate, wedding: Wedding = Depends(my_wedding)) -> Venue:
    now = ids.now_iso()
    return repo.save_venue(Venue(**body.model_dump(), venueId=ids.new_id(wedding.weddingId, "v"), weddingId=wedding.weddingId, createdAt=now, updatedAt=now))


@router.patch("/venues/{venue_id}")
def update_venue(venue_id: str, body: VenueUpdate, _: Wedding = Depends(my_wedding)) -> Venue:
    return repo.save_venue(merged(Venue, found(repo.get_venue(venue_id), "venue"), body, updatedAt=ids.now_iso()))


@router.delete("/venues/{venue_id}")
def delete_venue(venue_id: str, _: Wedding = Depends(my_wedding)) -> Dict[str, bool]:
    found(repo.get_venue(venue_id), "venue")
    repo.delete_venue(venue_id)
    return {"deleted": True}
