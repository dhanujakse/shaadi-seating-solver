"""The seating rules, checked independently of the optimizer.

Nothing here imports OR-Tools, so the API can use it without loading the solver, and a bug in the
optimizer cannot hide itself: every plan is checked by this separate code before it is saved.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, Iterable, List, Optional, Set

from ..models import CLOSE_FAMILY, ConflictItem, CustomOrganiserRule, Event, Guest, Layout, LayoutObject, PlanProblem, PlanStatus, RuleSide, SeatRule, ValidateMoveResponse
from .places import WARM, Places


def status_for(guest: Guest, event_id: str) -> str:
    answer = guest.attendance.get(event_id)
    return answer.attendingStatus if answer else "expected"


def guests_to_seat(guests: Iterable[Guest], event: Event) -> List[Guest]:
    """People who need a chair: everyone confirmed, plus those who have not replied if the organizer asks."""
    def wanted(g: Guest) -> bool:
        status = status_for(g, event.eventId)
        return status == "confirmed" or (event.seatUnconfirmed and status != "declined")

    return [g for g in guests if wanted(g)]


def family_key(g: Guest) -> str:
    """Explicit family grouping only: never group guests automatically by shared family name."""
    return g.familyGroupId or g.guestId


def seat_facts(g: Guest) -> tuple:
    """Everything about a guest, apart from their answer, that decides where they should sit."""
    return (
        family_key(g), g.category.strip().lower() == "vip", g.isCloseFamily, g.ageCategory or "adult", g.requiresAccessibleSeat,
        g.comfortPreferences, sorted(g.incompatibleGuestIds), sorted(g.preferredCompanionIds),
        tuple((c.constraintId, c.text.strip(), c.resolved) for c in g.customConstraints),
    )


def custom_rule_targets(rule: CustomOrganiserRule, guests: Iterable[Guest]) -> Set[str]:
    """Resolves which guests an enabled custom organiser rule applies to."""
    if rule.targetType == "guest":
        return {g.guestId for g in guests if g.guestId == rule.targetValue}
    if rule.targetType == "vip":
        return {g.guestId for g in guests if g.category.strip().lower() == "vip" or g.isCloseFamily}
    if rule.targetType == "elderly":
        return {g.guestId for g in guests if g.ageCategory == "elderly"}
    if rule.targetType == "family":
        return {g.guestId for g in guests if family_key(g) == rule.targetValue}
    if rule.targetValue == CLOSE_FAMILY:
        close = {family_key(g) for g in guests if g.isCloseFamily}
        return {g.guestId for g in guests if family_key(g) in close}
    return {g.guestId for g in guests if g.category.strip().casefold() == rule.targetValue.strip().casefold()}


def needs_restroom(g: Guest) -> bool:
    return g.requiresAccessibleSeat or g.comfortPreferences.preferNearRestroom


def host_families(guests: Iterable[Guest]) -> Set[str]:
    """Close family of the couple, and VIP guests. Marking one person counts for the whole family."""
    return {family_key(g) for g in guests if g.isCloseFamily or g.category.strip().lower() == "vip"}


@dataclass
class OwnRule:
    """One of the organizer's own rules, with the people it is about today."""

    rule: SeatRule
    who: Set[str]
    other: Set[str]
    name: str
    other_name: str = ""


def own_rules(event: Event, guests: List[Guest]) -> List[OwnRule]:
    if not event.rules:
        return []
    close = {family_key(g) for g in guests if g.isCloseFamily}

    def people(side: RuleSide) -> Set[str]:
        if side.kind == "family":
            return {g.guestId for g in guests if family_key(g) == side.value}
        if side.value == CLOSE_FAMILY:
            return {g.guestId for g in guests if family_key(g) in close}
        return {g.guestId for g in guests if g.category.strip().casefold() == side.value.strip().casefold()}

    def name(side: RuleSide) -> str:
        if side.kind == "group":
            return "Close family" if side.value == CLOSE_FAMILY else side.value
        return next((g.familyGroupName or g.name for g in guests if family_key(g) == side.value), "A family that has left the list")

    out = []
    for r in event.rules:
        who, other = people(r.who), people(r.other) if r.other else set()
        both = who & other  # nobody can be kept apart from themselves
        out.append(OwnRule(r, who - both, other - both, name(r.who), name(r.other) if r.other else ""))
    return out


def kept_tables(own: List[OwnRule], layout: Layout) -> Dict[str, List[OwnRule]]:
    """Tables that only certain people may use. Rules for a table that was removed, or for nobody, do not count."""
    there = {t.objectId for t in tables_of(layout)}
    out: Dict[str, List[OwnRule]] = {}
    for r in own:
        if r.rule.kind == "table" and r.who and r.rule.tableId in there:
            out.setdefault(r.rule.tableId, []).append(r)  # type: ignore[arg-type]
    return out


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
    places = Places(layout)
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
        elif guest.requiresAccessibleSeat and not places.near_door[places.index[obj.objectId]]:
            add("warning", "FAR_FROM_ENTRANCE", f"{name} cannot walk far, and {obj.label} is a long way from the entrance.", [gid], obj)
        if guest.ageCategory == "elderly" and seat_id in places.busy:
            add("warning", "BUSY_SPOT", f"People rush past this chair, which can be tiring for a senior like {name}.", [gid], obj)
        if guest.comfortPreferences.preferSheltered and obj.comfortType not in WARM:
            add("warning", "WARM_SEAT_WANTED", f"{name} asked for a warm seat, but {obj.label} is in the open.", [gid], obj)
        for cc in guest.customConstraints:
            if not cc.resolved:
                add("warning", "CUSTOM_CONSTRAINT_REVIEW", f"{name} has a custom constraint needing review: “{cc.text}”.", [gid], obj)

    for obj in layout.objects:
        here = at_table.get(obj.objectId, [])
        if len(here) > capacity_of(obj):
            add("hard", "CAPACITY_EXCEEDED", f"{obj.label} has {len(here)} people but only {capacity_of(obj)} chairs.", here, obj)

    own = own_rules(event, guests)
    for oid, rules_ in kept_tables(own, layout).items():
        obj = next(o for o in layout.objects if o.objectId == oid)
        names = " and ".join(r.name for r in rules_)
        held = {s.reservedForGuestId for s in obj.seats}  # one reserved chair for a person is stronger than a whole table for a group
        for gid in at_table.get(oid, []):
            if gid in people and gid not in held and not any(gid in r.who for r in rules_):
                add("hard", "TABLE_KEPT", f"{obj.label} is kept for {names}, but {people[gid].name} sits there.", [gid], obj)
    for r in own:
        if r.rule.kind != "apart":
            continue
        for obj in layout.objects:
            here = at_table.get(obj.objectId, [])
            a, b = [g for g in here if g in r.who], [g for g in here if g in r.other]
            if a and b:
                few = min(a, b, key=len)
                names = ", ".join(people[g].name for g in few[:3]) + ("…" if len(few) > 3 else "")
                add("hard", "KEPT_APART", f"{r.name} and {r.other_name} must not share a table, but {names} {'is' if len(few) == 1 else 'are'} with them at {obj.label}.", few, obj)

    table_of = {gid: seats[s][0] for gid, s in seen.items()}
    for a, b in sorted(separated_pairs(guests)):
        if a in table_of and b in table_of and table_of[a].objectId == table_of[b].objectId:
            add("hard", "INCOMPATIBLE_PAIR", f"{people[a].name} and {people[b].name} must not share a table, but both are at {table_of[a].label}.", [a, b], table_of[a])

    # Custom organiser rules validation
    table_ids = {o.objectId: o for o in layout.objects if o.seats}
    for cr in event.customRules:
        if not cr.enabled:
            continue
        targets = custom_rule_targets(cr, guests)
        if cr.action == "custom":
            add("warning", "CUSTOM_RULE_REVIEW", f"Custom rule “{cr.name}” requires organiser review ({cr.description}).", sorted(targets))
        elif cr.action == "reserve_table":
            if cr.actionTargetId in table_ids and targets:
                obj = table_ids[cr.actionTargetId]
                held = {s.reservedForGuestId for s in obj.seats}
                for gid in at_table.get(obj.objectId, []):
                    if gid in people and gid not in held and gid not in targets:
                        sev = "hard" if cr.priority == "must" else "warning"
                        add(sev, "CUSTOM_TABLE_KEPT", f"Custom rule “{cr.name}” reserves {obj.label}, but {people[gid].name} sits there.", [gid], obj)
            elif not cr.actionTargetId or cr.actionTargetId not in table_ids:
                add("warning", "CUSTOM_RULE_REVIEW", f"Custom rule “{cr.name}” references a table that is not on the layout.", sorted(targets))
        elif cr.action == "apart_from_guest" and cr.actionTargetId in people:
            other_id = cr.actionTargetId
            if other_id in table_of:
                for gid in targets:
                    if gid != other_id and gid in table_of and table_of[gid].objectId == table_of[other_id].objectId:
                        sev = "hard" if cr.priority == "must" else "warning"
                        add(sev, "CUSTOM_APART", f"Custom rule “{cr.name}” keeps {people[gid].name} apart from {people[other_id].name}.", [gid, other_id], table_of[gid])
        elif cr.action == "avoid_area" and cr.actionTargetId in table_ids:
            obj = table_ids[cr.actionTargetId]
            for gid in at_table.get(obj.objectId, []):
                if gid in targets:
                    sev = "hard" if cr.priority == "must" else "warning"
                    add(sev, "CUSTOM_AVOID_AREA", f"Custom rule “{cr.name}” avoids {obj.label} for {people[gid].name}.", [gid], obj)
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
    open_to_all = closed_out(layout, guests, event)
    if not problems and open_to_all.short:
        problems.append(PlanProblem(
            code="NOT_ENOUGH_SEATS", canAutoFix=True,
            message=f"{open_to_all.names} {'is' if open_to_all.tables == 1 else 'are'} kept for certain guests, so the others have {open_to_all.short} chairs too few.",
        ))
    need = [g for g in people if g.requiresAccessibleSeat]
    have = sum(s.isAccessible for t in tables for s in t.seats)
    if have < len(need):
        problems.append(PlanProblem(
            code="NOT_ENOUGH_ACCESSIBLE", canAutoFix=False, guests=[g.name for g in need],
            message=f"{len(need)} {'guest needs' if len(need) == 1 else 'guests need'} a wheelchair-friendly seat, and {have} {'chair is' if have == 1 else 'chairs are'} confirmed. Please select wheelchair-accessible seating on the layout.",
        ))
    return problems


@dataclass
class ClosedOut:
    """What kept tables mean for everybody who may not sit there."""

    short: int = 0             # chairs missing for them
    accessible_held: int = 0   # wheelchair-friendly chairs they cannot use
    tables: int = 0
    names: str = ""


def closed_out(layout: Layout, guests: List[Guest], event: Event) -> ClosedOut:
    kept = kept_tables(own_rules(event, guests), layout)
    if not kept:
        return ClosedOut()
    inside = {g for rules_ in kept.values() for r in rules_ for g in r.who}
    reserved = {s.reservedForGuestId for o in layout.objects if o.objectId in kept for s in o.seats}
    outside = sum(g.guestId not in inside and g.guestId not in reserved for g in guests_to_seat(guests, event))
    free = sum(capacity_of(t) for t in tables_of(layout) if t.objectId not in kept)
    mine = [t for t in tables_of(layout) if t.objectId in kept]
    return ClosedOut(max(0, outside - free), sum(s.isAccessible for t in mine for s in t.seats), len(mine), " and ".join(t.label for t in mine))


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
