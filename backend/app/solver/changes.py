"""What has changed since people were last given their seats, guest by guest.

The organizer sees this list wherever they change something, so nobody is left without a chair and no chair
is kept for someone who is not coming. The planner uses it too: these people may move, the others stay.
"""
from __future__ import annotations

from collections import defaultdict
from typing import Dict, List

from ..models import Event, Guest, Layout, SeatChange
from . import rules
from .constraints import Seating, cases, collect
from .places import Places
from .reasons import RULES, Finding, Room


def new_needs(layout: Layout, guests: List[Guest], event: Event) -> Dict[str, List[Finding]]:
    """Seated guests for whom the chair is no longer a good one, because their family or needs were changed later,
    because a restroom was added or moved and they need one close by, or because the organizer changed their own rules."""
    later = {g.guestId for g in guests if g.changedAt > event.arrangedAt}
    restrooms = layout.restroomsAt > event.arrangedAt
    ruled = event.rulesAt > event.arrangedAt
    if not later and not restrooms and not ruled:
        return {}
    room = Room(layout, guests, event)
    found = {
        g.guestId: [f for f in room.findings(g) if not f.ok and f.rule in RULES and (g.guestId in later or (restrooms and f.rule == 11) or (ruled and f.rule == 19))]
        for g in guests if g.guestId in room.seat and (g.guestId in later or ruled or rules.needs_restroom(g))
    }
    # What was written down for one guest, and the organizer's custom rules, are not among the hall rules above
    cons = [
        c for c in collect(event, guests, layout)
        if c.active and c.applied and not c.hard and ((ruled and c.ref.startswith("custom:")) or (later & {*c.guestIds} and (":custom:" in c.ref or c.ref.endswith(":quiet"))))
    ]
    seating = Seating(layout, guests, cons) if cons else None
    for c in cons:
        for case in cases(c, seating) or []:  # type: ignore[arg-type]
            for gid in case.guests if not case.ok else []:
                if ruled or gid in later:
                    found.setdefault(gid, []).append(Finding(19, False, f"{c.description} {case.text}"))
    return {gid: f for gid, f in found.items() if f}


def seat_changes(layout: Layout, guests: List[Guest], event: Event) -> List[SeatChange]:
    if not layout.assignments and not event.arrangedAt:
        return []  # no seats have been given yet, so there is nothing to rearrange
    people = {g.guestId: g for g in guests}
    table = {s.seatId: o.label for o in layout.objects for s in o.seats}
    at = {gid: table[s] for s, gid in layout.assignments.items() if s in table}
    out: Dict[str, SeatChange] = {}

    def add(gid: str, code: str, text: str) -> None:
        if gid in people:
            out.setdefault(gid, SeatChange(guestId=gid, name=people[gid].name, code=code, text=text))

    for g in rules.guests_to_seat(guests, event):
        if g.guestId not in at:
            add(g.guestId, "NO_CHAIR", f"{g.name} {'is coming' if rules.status_for(g, event.eventId) == 'confirmed' else 'may come'} but has no chair yet.")
    for gid in at:
        status = rules.status_for(people[gid], event.eventId) if gid in people else ""
        if status == "declined":
            add(gid, "NOT_COMING", f"{people[gid].name} is not coming but still has a chair at {at[gid]}.")
        elif status and status != "confirmed" and not event.seatUnconfirmed:
            add(gid, "NO_REPLY", f"{people[gid].name} has not replied but still has a chair at {at[gid]}.")
    for c in rules.check(layout, guests, event, layout.assignments):
        if c.severity == "hard" and c.guestIds:
            # One broken rule is one line, under the person who was changed last
            add(max((g for g in c.guestIds if g in people), key=lambda g: people[g].changedAt, default=""), "RULE", c.message)
    for gid, findings in new_needs(layout, guests, event).items():
        why = "was changed" if people[gid].changedAt > event.arrangedAt else "needs a restroom close by" if findings[0].rule == 11 else "has a new rule"
        add(gid, "NEW_NEEDS", f"{people[gid].name} {why}. {findings[0].text}")
    return list(out.values())


def may_move(layout: Layout, guests: List[Guest], event: Event) -> Dict[str, float]:
    """How firmly each affected guest keeps their place: 0 is not at all. Everyone else keeps it fully (1)."""
    changed = new_needs(layout, guests, event)
    # A wheelchair user far from the entrance, for example since the hall was made longer, moves together with the family
    places = Places(layout)
    at = {gid: t for t, o in enumerate(places.tables) for s in o.seats if (gid := layout.assignments.get(s.seatId))}
    far = {g.guestId for g in guests if g.requiresAccessibleSeat and g.guestId in at and not places.near_door[at[g.guestId]]}
    if not changed and not far:
        return {}
    family: Dict[str, List[str]] = defaultdict(list)
    for g in guests:
        family[rules.family_key(g)].append(g.guestId)
    kin = {k for g in guests if g.guestId in changed or g.guestId in far for k in family[rules.family_key(g)]}
    return {**{k: 1 / 15 for k in kin}, **{gid: 0.0 for gid in changed}}  # the family may come along, if that brings them together
