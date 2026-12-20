"""Weddings, their events and venues, and the home screen that says what to do next."""
from __future__ import annotations

import secrets
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends

from .. import ids, registry, same
from ..assistant.memory import forget_wedding
from ..access import current_user, event_or_404, found, merged, my_wedding, organizer, our_wedding, stop
from ..models import (
    CoupleLoginRequest, Event, EventCreate, EventDuplicateRequest, EventUpdate, Guest, Layout, PlanStatus, SeatNode, User, Venue, VenueCreate, VenueUpdate,
    Wedding, WeddingCreate, WeddingUpdate,
)
from ..parking import vehicles_from_replies
from ..repo import repo
from ..sample import create_sample_wedding
from ..security import hash_password, new_passcode
from ..solver.changes import seat_changes
from ..solver.places import WARM, distance_to, seat_position
from ..solver.rules import capacity_of, family_key, guests_to_seat, plan_status, status_for, tables_of

router = APIRouter(prefix="/api", tags=["weddings"])
SHOWN_CHANGES = 30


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
    forget_wedding(wedding.weddingId, [wedding.ownerId, repo.couple_username(wedding.weddingId)])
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
    ages, ages_waiting = ({"adult": 0, "elderly": 0, "child": 0} for _ in range(2))
    for g in guests:
        status = status_for(g, event.eventId)
        if status != "declined":
            (ages if status == "confirmed" else ages_waiting)[g.ageCategory or "adult"] += 1
    tables = tables_of(layout)
    return {
        "event": event,
        "people": by_status,
        "ages": ages,
        "agesWaiting": ages_waiting,  # for the caterer: so many more if everybody who has not replied comes too
        "accessible": {"needed": sum(g.requiresAccessibleSeat for g in coming), "available": sum(s.isAccessible for t in tables for s in t.seats)},
        "vehicles": vehicles_from_replies(event, guests, parties),
        "totalSeats": sum(capacity_of(t) for t in tables),
        "toSeat": len(guests_to_seat(guests, event)),
    }


@router.get("/weddings/{wedding_id}/overview")
def overview(wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Dict[str, Any]:
    """Everything the home screen needs in one request."""
    wid = wedding.weddingId
    events, guests, venues, parties = repo.list_events(wid), repo.list_guests(wid), repo.list_venues(wid), repo.list_parties(wid)
    layouts = [repo.get_layout(ev.eventId) or empty_room(ev) for ev in events]
    rows = [_numbers(ev, guests, layout, parties) for ev, layout in zip(events, layouts)]
    if user.role == "couple":  # unfinished plans, and who must be kept apart, stay with the organizer
        steps, rows = [], [{**row, "plan": None} for row in rows]
    else:
        places = {v.venueId: v for v in venues}
        for row, layout in zip(rows, layouts):
            row["plan"] = status_of(wedding, row["event"], layout, guests, places.get(row["event"].venueId or ""))
        steps = _steps(wedding, venues, rows, guests)
    private = {} if user.role == "couple" else {"untoldFamilies": len(_untold(guests)), "duplicates": len(same.pairs(guests))}
    return {"wedding": wedding, "events": rows, "venues": venues, "totalGuests": len(guests), "totalFamilies": len(parties), "steps": steps, **private}


def _untold(guests: List[Guest]) -> List[str]:
    """Families for whom the organizer has not said yet who they are to the couple."""
    told: Dict[str, bool] = {}
    for g in guests:
        told[family_key(g)] = told.get(family_key(g), False) or g.isCloseFamily or g.category.strip().lower() not in ("", "family")
    return [k for k, v in told.items() if not v]


def status_of(wedding: Wedding, event: Event, room: Layout, guests: List[Guest], venue: Optional[Venue]) -> PlanStatus:
    """Where the seating plan stands: can it be published, what changed, and what to watch out for."""
    status = plan_status(room, guests, event)
    changes = seat_changes(room, guests, event)
    status.changes, status.changeCount = changes[:SHOWN_CHANGES], len(changes)
    if venue and status.toSeat > venue.seatingCapacity:
        status.warnings.append(f"{status.toSeat} guests are coming, but {venue.name} holds {venue.seatingCapacity}. More chairs will not solve this: please speak to the venue.")
    restrooms = [o for o in room.objects if o.type == "restroom"]
    wheelchairs = sum(g.requiresAccessibleSeat for g in guests_to_seat(guests, event))
    if wheelchairs and restrooms and not any(o.wheelchairFriendly for o in restrooms):
        status.warnings.append(f"{wheelchairs} {'guest uses' if wheelchairs == 1 else 'guests use'} a wheelchair, but no restroom is marked as wheelchair-friendly. Please ask the venue, then mark it in the room.")
    labels = {o.objectId for o in tables_of(room)}
    if any(r.tableId and r.tableId not in labels for r in event.rules):
        status.warnings.append("One of your own rules is about a table that is no longer in the room. Please choose another table for it under “Your seating rules”.")
    attending = guests_to_seat(guests, event)
    unresolved_custom = [(g.name, cc.text) for g in attending for cc in g.customConstraints if not cc.resolved and not cc.action]
    if unresolved_custom:
        preview = "; ".join(f"{name}: “{txt}”" for name, txt in unresolved_custom[:3])
        extra = f" (+{len(unresolved_custom) - 3} more)" if len(unresolved_custom) > 3 else ""
        status.warnings.append(f"Custom guest constraint(s) requiring review: {preview}{extra}.")
    unparsed_rules = [cr.name for cr in event.customRules if cr.enabled and cr.action == "custom"]
    if unparsed_rules:
        status.warnings.append(f"Custom rule(s) requiring organiser attention: {', '.join(unparsed_rules[:3])}.")

    # Persistent reminder when an existing arrangement may no longer match new guests/constraints/rules
    has_existing = bool(room.assignments) or bool(event.arrangedAt)
    latest_ts = max(
        [
            event.rulesAt,
            *(g.changedAt for g in guests if g.changedAt and (g.guestId in room.assignments or status_for(g, event.eventId) != "declined")),
            *(g.createdAt for g in attending if g.guestId not in room.assignments),
        ],
        default="",
    )
    needs_review = has_existing and (bool(changes) or (bool(latest_ts) and latest_ts > event.arrangedAt))
    if needs_review:
        status.unappliedCount = max(len(changes), 1 if (latest_ts > event.arrangedAt) else 0)
        if event.reminderDeletedAt and event.reminderDeletedAt >= latest_ts:
            status.reminderState = "deleted"
        elif event.reminderDismissedAt and event.reminderDismissedAt >= latest_ts:
            status.reminderState = "ignored"
            status.reminderMessage = "Existing seating arrangement kept. Some updated guest constraints or rules remain unapplied."
        else:
            status.reminderState = "required"
            status.reminderMessage = (
                "New guest constraints or rules have been added. Your current seating arrangement has been preserved, "
                "but it may not satisfy all the latest preferences. Review and rearrange seating to apply the updated rules."
            )
    if event.publishedVersion:
        sheet, now = repo.latest_published(event.eventId), plan_sheet(wedding, event, room, guests, venue)
        status.changedSincePublish = bool(sheet) and (len(room.assignments) != status.toSeat or any((sheet.get(k) or None) != (now[k] or None) for k in now))  # type: ignore[union-attr]
    return status


def plan_sheet(wedding: Wedding, event: Event, room: Layout, guests: List[Guest], venue: Optional[Venue]) -> Dict[str, Any]:
    """The plan as a printable list of tables."""
    people = {g.guestId: g for g in guests}
    tables = []
    for t in tables_of(room):
        seated = [(s, people[room.assignments[s.seatId]]) for s in t.seats if room.assignments.get(s.seatId) in people]
        tables.append({
            "objectId": t.objectId, "label": t.label, "capacity": capacity_of(t), "warm": t.comfortType in WARM,
            "guests": [{"name": g.name, "family": g.familyGroupName, "seat": s.label, "accessible": g.requiresAccessibleSeat, "age": g.ageCategory} for s, g in seated],
        })
    return {
        "wedding": {"name": wedding.name, "coupleNames": wedding.coupleOrFamilyNames},
        "event": {"eventId": event.eventId, "name": event.name, "date": event.date, "startTime": event.startTime, "endTime": event.endTime},
        "venue": {"name": venue.name, "address": venue.address} if venue else None,
        "tables": tables, "assignments": room.assignments, "seated": len(room.assignments), "restrooms": _restrooms(room),
    }


def _restrooms(room: Layout) -> List[Dict[str, Any]]:
    """Each restroom with the tables closest to it, for whoever shows guests the way."""
    middles = {t.label: seat_position(t, SeatNode(seatId="", label="", relX=t.width / 2, relY=t.height / 2)) for t in tables_of(room)}
    return [
        {"label": o.label, "wheelchairFriendly": o.wheelchairFriendly, "closest": sorted(middles, key=lambda label: distance_to(o, middles[label]))[:4]}
        for o in room.objects if o.type == "restroom"
    ]


def _steps(wedding: Wedding, venues: List[Venue], rows: List[Dict[str, Any]], guests: List[Guest]) -> List[Dict[str, Any]]:
    """The wedding as a short to-do list, each item done or not, with a link to the right screen.

    There are two ways through it: guests answer an invitation, or the organizer brings a finished list and nobody is asked.
    """
    base, events, untold = f"/app/weddings/{wedding.weddingId}", [r["event"] for r in rows], len(_untold(guests))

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
    is_checked = lambda r: bool(r["event"].rulesCheckedAt)  # noqa: E731
    about = step(
        "about", "Say who your guests are",
        f"{untold} {'family' if untold == 1 else 'families'} still to go: relative, friend or VIP, and where they would like to sit." if untold else "Relative, friend or VIP, and where they would like to sit.",
        bool(guests) and not untold, f"{base}/guests/about",
    )
    has_list = wedding.guestSource == "list"
    first = [
        step("event", "Add your events", "Reception, Sangeet, ceremony: whatever you are celebrating.", bool(events), f"{base}/events"),
        step("venue", "Add the venue", "Where it happens and how many vehicles can park.", bool(venues) and all(e.venueId for e in events), f"{base}/events"),
    ]
    tables = step("tables", "Set up the tables", "Pick a table style and we fill the room for you.", bool(rows) and all(map(has_room, rows)), seating(has_room))
    last = [
        step("plan", "Make the seating plan", "One button. Families stay together.", bool(rows) and all(map(has_plan, rows)), seating(has_plan)),
        step("publish", "Publish the plan", "The couple can then see it, and you can print it.", bool(rows) and all(map(is_public, rows)), seating(is_public)),
    ]
    if has_list:
        return [
            *first, step("guests", "Add your guest list", "Fill in our Excel file and upload it.", bool(guests), f"{base}/guests"), about, tables,
            step("rules", "Check the seating rules", "See what we take care of, and add rules of your own.", bool(rows) and all(map(is_checked, rows)), f"{seating(is_checked)}?rules=1" if rows else f"{base}/events"), *last,
        ]
    return [*first, tables, step("guests", "Invite your guests", "Share one QR code on WhatsApp, or add guests yourself.", bool(guests), f"{base}/invitation"), about, *last]


# ── Events ────────────────────────────────────────────────────────────────────
def _check_venue(wedding_id: str, venue_id: Any) -> None:
    if venue_id and (ids.wedding_of(venue_id) != wedding_id or not repo.get_venue(venue_id)):
        raise stop(422, "Please choose a venue from this wedding.", "INVALID")


@router.get("/weddings/{wedding_id}/events")
def list_events(wedding: Wedding = Depends(our_wedding)) -> List[Event]:
    return repo.list_events(wedding.weddingId)


def _norm_event_name(name: str) -> str:
    return " ".join(name.strip().lower().split())


@router.post("/weddings/{wedding_id}/events", status_code=201)
def create_event(body: EventCreate, wedding: Wedding = Depends(my_wedding)) -> Event:
    _check_venue(wedding.weddingId, body.venueId)
    if not body.allowDuplicate:
        wanted_name = _norm_event_name(body.name)
        for existing in repo.list_events(wedding.weddingId):
            same_name = _norm_event_name(existing.name) == wanted_name
            same_date = existing.date == body.date
            times_overlap = existing.startTime < body.endTime and body.startTime < existing.endTime
            same_start = existing.startTime == body.startTime
            if same_name and same_date and (times_overlap or same_start):
                venue = repo.get_venue(existing.venueId) if existing.venueId else None
                same_venue = bool(body.venueId and existing.venueId == body.venueId)
                where = f" at {venue.name}" if venue else ""
                reason = " (same venue and time)" if same_venue else ""
                raise stop(
                    409,
                    f"An event with similar details already exists: {existing.name} on {existing.date} ({existing.startTime}–{existing.endTime}){where}{reason}.",
                    "DUPLICATE_EVENT",
                )
    now = ids.now_iso()
    data = body.model_dump(exclude={"allowDuplicate"})
    event = Event(**data, eventId=ids.new_id(wedding.weddingId, "e"), weddingId=wedding.weddingId, createdAt=now, updatedAt=now)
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
        "status": "draft", "publishedVersion": 0, "publishedAt": None, "arrangedAt": "", "rulesAt": "", "confirmed": {}, "switchedOff": [],
        "rules": source.rules if body.copyLayout else [r for r in source.rules if not r.tableId], "createdAt": now, "updatedAt": now,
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
    saved = repo.save_event(copy)
    registry.refresh(wedding.weddingId)
    return saved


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
