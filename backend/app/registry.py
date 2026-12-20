"""The list of everything that decides where people sit, kept for each event.

A requirement is written down once, where it belongs: with the guest, the family or the event. This file keeps the list
of all of them up to date in the database, with an ID that never changes, and the time each one was made and changed.
Changing an entry of the list changes the record it came from, so the two can never disagree.

A requirement that no longer applies, for example because a guest declined or a rule was switched off, stays in the list
as inactive. Only what is about a guest who was removed is removed as well.
"""
from __future__ import annotations

import logging
from typing import Any, Callable, Dict, Iterable, List, Optional, Tuple

from . import ids
from .access import found, stop
from .models import WISH_FIELDS, Constraint, ConstraintChange, Event, Guest, Layout, Party
from .repo import repo
from .solver.constraints import collect, fingerprint, told_by
from .solver.rules import seat_facts

log = logging.getLogger("registry")

LEVEL = {"vip": "hostsNearStage", "elderly-walk": "shortWalk", "elderly-warm": "warmSeats"}
SWITCH = {"vip": "prioritiseVip", "elderly-walk": "prioritiseElderlyComfort", "elderly-warm": "elderlyWarmAreas", "wheelchair-restroom": "accessibleNearFacilities"}
FIXED = "This is a safety rule. It always applies and cannot be changed."


def sync(event: Event, guests: Optional[List[Guest]] = None, parties: Optional[List[Party]] = None, layout: Optional[Layout] = None) -> List[Constraint]:
    """Brings the saved list up to date and returns it, the active ones first. Doing it twice changes nothing."""
    wid = event.weddingId
    guests = repo.list_guests(wid) if guests is None else guests
    parties = repo.list_parties(wid) if parties is None else parties
    now, people = ids.now_iso(), {g.guestId for g in guests}
    saved = {c.constraintId: c for c in repo.list_constraints(event.eventId)}
    current = {c.constraintId: c for c in collect(event, guests, layout or repo.get_layout(event.eventId), parties)}
    write: List[Constraint] = []
    out: List[Constraint] = []
    for cid, c in current.items():
        old = saved.get(cid)
        c.createdAt, c.updatedAt = (old.createdAt, old.updatedAt) if old else (now, now)
        if c != old:
            c.updatedAt = now
            write.append(c)
        out.append(c)
    gone: List[str] = []
    for cid, old in saved.items():
        if cid in current:
            continue
        if _about_somebody_removed(old, people, {p.partyId for p in parties}):
            gone.append(cid)
            continue
        kept = old.model_copy(update={"active": False, "guestIds": [i for i in old.guestIds if i in people], "otherIds": [i for i in old.otherIds if i in people]})
        if kept != old:
            kept.updatedAt = now
            write.append(kept)
        out.append(kept)
    repo.save_constraints(event.eventId, write, gone)
    return sorted(out, key=lambda c: not c.active)


def _about_somebody_removed(c: Constraint, people: Iterable[str], parties: Iterable[str]) -> bool:
    kind, _, rest = c.ref.partition(":")
    if kind == "guest":
        return rest.split(":")[0] not in people
    if kind == "pair":
        return not set(rest.split(":")[0].split("~")) <= set(people)
    if kind == "party":
        return rest.split(":")[0] not in parties
    if kind == "family":
        return not {*c.guestIds} & {*people}
    return kind == "seat"  # the chair is no longer reserved: there is nothing left to switch on again


def refresh(wedding_id: str) -> None:
    """After guests, replies or rules changed. A guest's reply is never lost because of this list: it is also brought
    up to date when it is read and before a plan is made, so a failure here repairs itself."""
    try:
        events = repo.list_events(wedding_id)
        if events:
            guests, parties = repo.list_guests(wedding_id), repo.list_parties(wedding_id)
            for event in events:
                sync(event, guests, parties)
    except Exception:
        log.exception("could not bring the list of requirements up to date for %s", wedding_id)


# ── Changing an entry ─────────────────────────────────────────────────────────
def change(event: Event, constraint_id: str, body: ConstraintChange) -> Constraint:
    """Writes the change to the record the requirement came from, then updates the list."""
    entry = next((c for c in sync(event) if c.constraintId == constraint_id), None)
    if entry is None:
        raise stop(404, "That requirement no longer exists.", "NOT_FOUND")
    kind, _, rest = entry.ref.partition(":")
    if body.importance is not None:
        _set_importance(event, entry, kind, rest, body.importance)
    if body.active is not None and body.active != entry.active:
        _set_active(event, entry, kind, rest, body.active)
    if body.verified is not None:
        _set_verified(event, constraint_id, body.verified)
    return found(next((c for c in sync(found(repo.get_event(event.eventId), "event")) if c.constraintId == constraint_id), None), "requirement")


def _edit_event(event_id: str, edit: Callable[[Event], Dict[str, Any]]) -> None:
    """The guests who are seated already may need another chair, so the time is noted."""
    event = found(repo.get_event(event_id), "event")
    repo.update_event(event_id, **edit(event), rulesAt=ids.now_iso())


def _edit_guests(who: Iterable[str], edit: Callable[[Guest], Guest]) -> None:
    def once(g: Guest) -> Guest:
        new = edit(g)
        return new if seat_facts(new) == seat_facts(g) else new.model_copy(update={"changedAt": ids.now_iso()})

    for gid in who:
        repo.update_guest(gid, once)


def _set_importance(event: Event, c: Constraint, kind: str, rest: str, level: str) -> None:
    if c.category == "note":
        raise stop(409, "This is only written in words, so the planner cannot follow it. Add it as a rule, and then say how important it is.", "ONLY_WORDS")
    if kind in ("venue", "seat") or rest.endswith(":wheelchair") or (kind == "general" and rest not in LEVEL):
        raise stop(409, FIXED, "FIXED")
    if kind == "guest":
        gid, _, key = rest.partition(":")
        if key.startswith("custom:"):
            own = key.removeprefix("custom:")
            _edit_guests([gid], lambda g: g.model_copy(update={"customConstraints": [x.model_copy(update={"importance": level}) if x.constraintId == own else x for x in g.customConstraints]}))
        elif key in WISH_FIELDS:
            _edit_guests([gid], lambda g: g.model_copy(update={"importance": {**g.importance, key: level}}))
    elif kind == "pair":
        pair, _, what = rest.partition(":")
        a, b = pair.split("~")
        field = "preferredCompanionIds" if what == "with" else "incompatibleGuestIds"
        for me, other in ((a, b), (b, a)):  # whoever said it; if both did, both now say the same
            _edit_guests([me], lambda g, other=other: g.model_copy(update={"importance": {**g.importance, f"{what}:{other}": level}}) if other in getattr(g, field) else g)
    elif kind == "family":
        _edit_guests([g.guestId for g in repo.list_guests(event.weddingId) if g.familyGroupId == rest], lambda g: g.model_copy(update={"importance": {**g.importance, "family": level}}))
    elif kind == "rule":
        _edit_event(event.eventId, lambda e: {"rules": [{**r.model_dump(), **({"importance": level} if r.ruleId == rest else {})} for r in e.rules]})
    elif kind == "custom":
        word = "normal" if level == "medium" else level
        _edit_event(event.eventId, lambda e: {"customRules": [{**r.model_dump(), **({"priority": word} if r.ruleId == rest else {})} for r in e.customRules]})
    elif kind == "general":
        if level == "must":
            raise stop(422, "A general preference cannot be mandatory. Add a rule of your own for the guests it is about.", "INVALID")
        _edit_event(event.eventId, lambda e: {"priorities": {**e.priorities.model_dump(), LEVEL[rest]: "normal" if level == "medium" else level}})


def _set_active(event: Event, c: Constraint, kind: str, rest: str, on: bool) -> None:
    if kind in ("venue", "seat") or rest.endswith(":wheelchair") or (kind == "general" and rest not in SWITCH):
        raise stop(409, FIXED, "FIXED")
    if kind in ("rule", "custom"):
        field = "rules" if kind == "rule" else "customRules"
        if not any(r.ruleId == rest for r in getattr(event, field)):
            raise stop(409, "This rule was removed. Please add it again under “Your seating rules”.", "REMOVED")
        _edit_event(event.eventId, lambda e: {field: [{**r.model_dump(), **({"enabled": on} if r.ruleId == rest else {})} for r in getattr(e, field)]})
    elif kind == "general":
        def edit(e: Event) -> Dict[str, Any]:
            p = {**e.priorities.model_dump(), SWITCH[rest]: on}
            if on and rest in LEVEL and p[LEVEL[rest]] == "off":
                p[LEVEL[rest]] = "normal"
            return {"priorities": p}

        _edit_event(event.eventId, edit)
    else:
        if on and c.constraintId not in event.switchedOff:
            raise stop(409, "This is not asked for any more, or the guest is not coming.", "REMOVED")
        _edit_event(event.eventId, lambda e: {"switchedOff": [i for i in e.switchedOff if i != c.constraintId] + ([] if on else [c.constraintId])})


def _set_verified(event: Event, cid: str, yes: bool) -> None:
    def edit(e: Event) -> Dict[str, Any]:
        now = next((c for c in collect(e, repo.list_guests(e.weddingId), repo.get_layout(e.eventId), repo.list_parties(e.weddingId)) if c.constraintId == cid), None)
        marks: Dict[str, str] = {k: v for k, v in e.confirmed.items() if k != cid}
        return {"confirmed": {**marks, **({cid: fingerprint(now)} if yes and now else {})}}

    current = found(repo.get_event(event.eventId), "event")
    repo.update_event(event.eventId, **edit(current))  # looking at something does not change where anybody sits


# ── Where a guest's wishes came from ──────────────────────────────────────────
def asked(g: Guest) -> List[str]:
    """Everything this guest asks for, as keys. What every senior gets by itself does not count as asked for."""
    by_age = {"warm", "shortWalk"} if g.ageCategory == "elderly" else set()
    return [
        *(k for k, field in WISH_FIELDS.items() if getattr(g.comfortPreferences, field) and (k not in by_age or k in g.importance or k in g.origins)),
        *(["wheelchair"] if g.requiresAccessibleSeat else []),
        *(f"with:{i}" for i in g.preferredCompanionIds), *(f"apart:{i}" for i in g.incompatibleGuestIds),
        *(f"custom:{c.constraintId}" for c in g.customConstraints),
    ]


def noted_by(who: str, new: Guest, old: Optional[Guest] = None) -> Guest:
    """Remembers who told us about each wish. One that was there before keeps its first source, and the importance
    of something nobody asks for any more is forgotten."""
    before: Tuple[str, ...] = tuple(asked(old)) if old else ()
    keys = asked(new)
    return new.model_copy(update={
        "origins": {k: (told_by(old, k) if old and k in before else who) for k in keys},
        "importance": {k: v for k, v in new.importance.items() if k == "family" or k in keys},
    })
