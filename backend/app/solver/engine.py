"""Makes a seating plan and explains it in plain words."""
from __future__ import annotations

import time
from collections import defaultdict
from typing import Dict, List, Optional

from ..ids import now_iso
from ..models import (
    Event, Guest, Layout, MovedGuest, OptimizationAssignment, OptimizationRequest, OptimizationResult, PlanProblem, TableOccupancy,
)
from . import rules
from .problem import Problem, build, choose_chairs, starting_plan


def impossible(event: Event, layout: Layout, guests: List[Guest], result_id: str, problems: List[PlanProblem]) -> OptimizationResult:
    """The answer when simple counting already shows no plan can exist."""
    return OptimizationResult(
        resultId=result_id, eventId=event.eventId, status="INFEASIBLE", problems=problems,
        totalSeats=sum(rules.capacity_of(t) for t in rules.tables_of(layout)),
        totalGuests=len(rules.guests_to_seat(guests, event)), createdAt=now_iso(),
    )


def make_plan(event: Event, layout: Layout, guests: List[Guest], req: OptimizationRequest, result_id: str) -> OptimizationResult:
    began = time.perf_counter()
    problems = rules.preflight(layout, guests, event)
    if problems:
        return impossible(event, layout, guests, result_id, problems)

    p = build(layout, guests, event, req)
    start = starting_plan(p)
    from .model import improve  # loaded here so nothing else pays for importing OR-Tools

    status, counts = improve(p, start, req.maxTimeSeconds)
    chairs = choose_chairs(p, counts)
    everyone_seated = len(chairs) == len(p.guests)
    if status == "UNKNOWN" and everyone_seated:
        status = "FEASIBLE"  # the starting plan is complete, and it is checked like any other
    if status != "UNKNOWN" and not everyone_seated:
        # OPTIMAL proves that no arrangement seats everyone. Otherwise we only ran out of time.
        status = "INFEASIBLE" if status == "OPTIMAL" else "UNKNOWN"

    broken = [c for c in rules.check(layout, guests, event, chairs) if c.severity == "hard"]
    if broken:
        raise RuntimeError(f"Optimizer broke a rule ({broken[0].code}); the plan was discarded")
    result = describe(p, chairs, layout, event, result_id, status)
    result.solveDurationMs = int((time.perf_counter() - began) * 1000)
    return result


def describe(p: Problem, chairs: Dict[str, str], layout: Layout, event: Event, result_id: str, status: str) -> OptimizationResult:
    seat_at = {s.seatId: (o, s) for o in p.tables for s in o.seats}
    table_of = {gid: seat_at[seat][0].objectId for seat, gid in chairs.items()}
    label = {o.objectId: o.label for o in p.tables}
    warm = {o.objectId: w for o, w in zip(p.tables, p.warm)}
    walk = {o.objectId: w for o, w in zip(p.tables, p.walk)}

    families: Dict[str, List[Guest]] = defaultdict(list)
    for g in p.guests.values():
        families[g.familyGroupId or g.familyGroupName or g.guestId].append(g)
    families = {k: v for k, v in families.items() if len(v) > 1}
    together = sum(len({table_of.get(g.guestId) for g in v}) == 1 for v in families.values())
    want_warm = [g for g in p.guests.values() if g.ageCategory == "elderly" or g.comfortPreferences.preferSheltered]
    got_warm = sum(warm.get(table_of.get(g.guestId, ""), False) for g in want_warm)
    want_near = [g for g in p.guests.values() if g.ageCategory == "elderly" or g.comfortPreferences.preferShortWalk]
    got_near = sum(walk.get(table_of.get(g.guestId, ""), 10) <= 5 for g in want_near)
    need_access = [g for g in p.guests.values() if g.requiresAccessibleSeat]

    def has_adult(child: Guest, family: List[Guest]) -> bool:
        return any(a.ageCategory != "child" and table_of.get(a.guestId) == table_of.get(child.guestId) for a in family)

    with_adults = [(g, v) for v in families.values() if any(a.ageCategory != "child" for a in v) for g in v if g.ageCategory == "child"]
    minded = sum(has_adult(g, v) for g, v in with_adults)

    facts: List[str] = []
    if families:
        facts.append(f"{together} of {len(families)} families sit together at one table.")
    if with_adults:
        facts.append(f"{minded} of {len(with_adults)} children sit with an adult from their family.")
    if want_warm:
        facts.append(f"{got_warm} of {len(want_warm)} seniors and guests who asked for warmth have a warm seat.")
    if need_access:
        facts.append(f"All {len(need_access)} guests who need a wheelchair-friendly seat have one." if status in ("OPTIMAL", "FEASIBLE") else f"{len(need_access)} guests need a wheelchair-friendly seat.")
    if p.foes:
        facts.append(f"{len(p.foes)} pairs who must be kept apart are at different tables.")

    moved = [
        MovedGuest(guestId=gid, name=p.guests[gid].name, fromTable=label[p.tables[t].objectId], toTable=label[table_of[gid]])
        for gid, t in p.table_before.items()
        if gid in table_of and table_of[gid] != p.tables[t].objectId
    ]
    if p.before:
        facts.append("Nobody who already had a seat was moved." if not moved else f"{len(moved)} of {len(p.before)} people who already had a seat were moved to another table.")

    left_out = [g for g in p.guests.values() if g.guestId not in table_of]
    problems: List[PlanProblem] = []
    if left_out:
        problems.append(PlanProblem(
            code="CANNOT_SEAT_EVERYONE" if status == "INFEASIBLE" else "RAN_OUT_OF_TIME",
            guests=[g.name for g in left_out], canAutoFix=True,
            message=(
                f"{len(left_out)} guests cannot be seated without breaking a rule, such as keeping people apart or a reserved chair."
                if status == "INFEASIBLE" else f"Time ran out with {len(left_out)} guests still to place. Try again, or add a table."
            ),
        ))

    total = sum(p.cap)
    wishes = len(families) + len(want_warm) + len(want_near) + len(with_adults)
    granted = together + got_warm + got_near + minded
    seated_at: Dict[str, int] = defaultdict(int)
    for oid in table_of.values():
        seated_at[oid] += 1
    return OptimizationResult(
        resultId=result_id, eventId=event.eventId, status=status,  # type: ignore[arg-type]
        problems=problems,
        assignments=[
            OptimizationAssignment(
                seatId=seat, seatLabel=seat_at[seat][1].label, objectId=seat_at[seat][0].objectId, objectLabel=seat_at[seat][0].label,
                guestId=gid, guestName=p.guests[gid].name, familyGroupName=p.guests[gid].familyGroupName,
            )
            for seat, gid in chairs.items()
        ],
        unassignedGuests=[{"guestId": g.guestId, "name": g.name} for g in left_out],
        movedGuests=moved,
        tableOccupancy=[TableOccupancy(objectId=o.objectId, label=o.label, seated=seated_at[o.objectId], capacity=rules.capacity_of(o)) for o in p.tables],
        softSatisfactionPercent=round(100 * granted / wishes, 1) if wishes else 100.0,
        capacityUtilizationPercent=round(100 * len(chairs) / total, 1) if total else 0.0,
        totalSeats=total, totalGuests=len(p.guests), assignedCount=len(chairs), guestsMovedCount=len(moved),
        explanations=facts, createdAt=now_iso(),
    )
