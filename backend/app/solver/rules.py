"""The seating rules, checked independently of the optimizer.

Nothing here imports OR-Tools, so the API can use it without loading the solver, and a bug in the
optimizer cannot hide itself: every plan is checked by this separate code before it is saved.
"""
from __future__ import annotations

import math
from typing import Dict, Iterable, List, Optional, Tuple

from ..models import ConflictItem, Event, Guest, Layout, LayoutObject, PlanProblem, PlanStatus, SeatNode, ValidateMoveResponse

WARM = {"indoor", "covered", "sheltered", "heated"}


def status_for(guest: Guest, event_id: str) -> str:
    answer = guest.attendance.get(event_id)
    return answer.attendingStatus if answer else "expected"


def guests_to_seat(guests: Iterable[Guest], event: Event) -> List[Guest]:
    """People who need a chair: everyone confirmed, plus those who have not replied if the organizer asks."""
    def wanted(g: Guest) -> bool:
        status = status_for(g, event.eventId)
        return status == "confirmed" or (event.seatUnconfirmed and status != "declined")

    return [g for g in guests if wanted(g)]


def seat_position(obj: LayoutObject, seat: SeatNode) -> Tuple[float, float]:
    """Where a chair really is on the floor, including the table's rotation."""
    a = math.radians(obj.rotation or 0)
    return (
        obj.x + seat.relX * math.cos(a) - seat.relY * math.sin(a),
        obj.y + seat.relX * math.sin(a) + seat.relY * math.cos(a),
    )


def separated_pairs(guests: Iterable[Guest]) -> set:
    people = {g.guestId: g for g in guests}
    return {tuple(sorted((g.guestId, other))) for g in people.values() for other in g.incompatibleGuestIds if other in people and other != g.guestId}


def tables_of(layout: Layout) -> List[LayoutObject]:
    return [o for o in layout.objects if o.seats]


def capacity_of(obj: LayoutObject) -> int:
    return min(obj.capacity, len(obj.seats)) if obj.capacity > 0 else len(obj.seats)


def check(layout: Layout, guests: List[Guest], event: Event, assignments: Dict[str, str]) -> List[ConflictItem]:
    """Every broken rule in a set of seat assignments. 'hard' ones must never be published."""
    people = {g.guestId: g for g in guests}
    seats = {s.seatId: (o, s) for o in layout.objects for s in o.seats}
    out: List[ConflictItem] = []
    seen: Dict[str, str] = {}
    at_table: Dict[str, List[str]] = {}

    def add(severity: str, code: str, message: str, who: List[str], obj: Optional[LayoutObject] = None) -> None:
        out.append(ConflictItem(severity=severity, code=code, message=message, guestIds=who, objectIds=[obj.objectId] if obj else []))  # type: ignore[arg-type]

    for seat_id, gid in assignments.items():
        if not gid:
            continue
        guest = people.get(gid)
        name = guest.name if guest else "A removed guest"
        if seat_id not in seats:
            add("hard", "UNKNOWN_SEAT", f"{name} is in a chair that no longer exists.", [gid])
            continue
        obj, seat = seats[seat_id]
        if gid in seen:
            add("hard", "DUPLICATE_GUEST_SEAT", f"{name} has been given two chairs.", [gid], obj)
        seen[gid] = seat_id
        at_table.setdefault(obj.objectId, []).append(gid)
        if not guest:
            add("hard", "UNKNOWN_GUEST", f"A chair at {obj.label} is held by someone who is no longer on the guest list.", [gid], obj)
            continue
        status = status_for(guest, event.eventId)
        if status == "declined":
            add("hard", "GUEST_NOT_ATTENDING", f"{name} is not coming but still has a chair at {obj.label}.", [gid], obj)
        elif status != "confirmed" and not event.seatUnconfirmed:
            add("warning", "GUEST_NOT_CONFIRMED", f"{name} has a chair at {obj.label} but has not replied yet.", [gid], obj)
        holder = people.get(seat.reservedForGuestId or "")
        if holder and holder.guestId != gid and status_for(holder, event.eventId) != "declined":
            add("hard", "RESERVED_SEAT_CONFLICT", f"Chair {seat.label} is reserved for {holder.name}.", [gid, holder.guestId], obj)
        if guest.requiresAccessibleSeat and not seat.isAccessible:
            add("hard", "ACCESSIBILITY_VIOLATION", f"{name} needs a wheelchair-friendly seat, but {seat.label} is not one.", [gid], obj)
        if guest.comfortPreferences.preferSheltered and obj.comfortType not in WARM:
            add("warning", "WARM_SEAT_WANTED", f"{name} asked for a warm seat, but {obj.label} is in the open.", [gid], obj)

    for obj in layout.objects:
        here = at_table.get(obj.objectId, [])
        if len(here) > capacity_of(obj):
            add("hard", "CAPACITY_EXCEEDED", f"{obj.label} has {len(here)} people but only {capacity_of(obj)} chairs.", here, obj)

    table_of = {gid: seats[s][0] for gid, s in seen.items()}
    for a, b in sorted(separated_pairs(guests)):
        if a in table_of and b in table_of and table_of[a].objectId == table_of[b].objectId:
            add("hard", "INCOMPATIBLE_PAIR", f"{people[a].name} and {people[b].name} must not share a table, but both are at {table_of[a].label}.", [a, b], table_of[a])
    return out


def validate_move(layout: Layout, guests: List[Guest], event: Event, assignments: Dict[str, str]) -> ValidateMoveResponse:
    conflicts = check(layout, guests, event, assignments)
    return ValidateMoveResponse(valid=not any(c.severity == "hard" for c in conflicts), conflicts=conflicts)


def preflight(layout: Layout, guests: List[Guest], event: Event) -> List[PlanProblem]:
    """Problems that arithmetic alone can prove, explained before any solving starts."""
    people = guests_to_seat(guests, event)
    tables = tables_of(layout)
    if not tables:
        return [PlanProblem(code="NO_TABLES", message="There are no tables in the room yet. Choose a table style first.", canAutoFix=True)]
    if not people:
        waiting = sum(status_for(g, event.eventId) not in ("confirmed", "declined") for g in guests)
        hint = f" {waiting} guests have not replied yet. You can choose to seat them too." if waiting else " Add guests or share the invitation first."
        return [PlanProblem(code="NO_GUESTS", message="Nobody is confirmed for this event yet." + hint)]
    problems: List[PlanProblem] = []
    total = sum(capacity_of(t) for t in tables)
    if total < len(people):
        short = len(people) - total
        problems.append(PlanProblem(
            code="NOT_ENOUGH_SEATS", canAutoFix=True,
            message=f"{len(people)} guests are coming but there are only {total} chairs. You need {short} more.",
        ))
    need = [g for g in people if g.requiresAccessibleSeat]
    have = sum(s.isAccessible for t in tables for s in t.seats)
    if have < len(need):
        problems.append(PlanProblem(
            code="NOT_ENOUGH_ACCESSIBLE", canAutoFix=True, guests=[g.name for g in need],
            message=f"{len(need)} guests need a wheelchair-friendly seat but only {have} chairs are marked that way.",
        ))
    return problems


def plan_status(layout: Layout, guests: List[Guest], event: Event) -> PlanStatus:
    """Can the working plan be published right now, against the replies as they stand today?"""
    people = guests_to_seat(guests, event)
    seated = set(layout.assignments.values())
    missing = [g for g in people if g.guestId not in seated]
    problems = preflight(layout, guests, event)
    if missing and not problems:
        what = "guest has" if len(missing) == 1 else "guests have"
        problems.append(PlanProblem(
            code="GUESTS_WITHOUT_SEAT", guests=[g.name for g in missing],
            message=f"{len(missing)} confirmed {what} no chair yet." if not event.seatUnconfirmed else f"{len(missing)} {what} no chair yet.",
        ))
    for c in check(layout, guests, event, layout.assignments):
        if c.severity == "hard":
            problems.append(PlanProblem(code=c.code, message=c.message))
    return PlanStatus(
        canPublish=not problems,
        problems=problems,
        seated=len(seated),
        toSeat=len(people),
        waitingForReply=sum(status_for(g, event.eventId) not in ("confirmed", "declined") for g in guests),
        totalSeats=sum(capacity_of(t) for t in tables_of(layout)),
    )
