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
from .constraints import collect, review
from .problem import Problem, build, choose_chairs, starting_plan
from .reasons import RULES, Room, rule_check
from .report import explain_clash, write_report


def impossible(event: Event, layout: Layout, guests: List[Guest], result_id: str, problems: List[PlanProblem]) -> OptimizationResult:
    """The answer when no plan can exist: too few chairs, or mandatory requirements that exclude each other."""
    cons = collect(event, guests, layout)
    conflicts = review(cons, layout, rules.guests_to_seat(guests, event)).conflicts
    return OptimizationResult(
        report=write_report(event, layout, guests, cons, {}, [], conflicts),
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
    from .model import blame, improve  # loaded here so nothing else pays for importing OR-Tools

    found = improve(p, start, req.maxTimeSeconds)
    chairs, status = choose_chairs(p, found.counts) if found.counts else {}, found.status
    conflicts = []
    if len(chairs) < len(p.guests):
        # Only a proof says that no arrangement seats everyone. Otherwise we ran out of time.
        status = "INFEASIBLE" if status == "INFEASIBLE" or (found.stages and found.stages[0].proven) else "UNKNOWN"
        if status == "INFEASIBLE":
            blamed = blame(build(layout, guests, event, req, explain=True), req.maxTimeSeconds)
            if blamed:
                conflicts = [explain_clash(blamed, collect(event, guests, layout), p.guests)]

    broken = [c for c in rules.check(layout, guests, event, chairs) if c.severity == "hard"]
    if broken:
        raise RuntimeError(f"Optimizer broke a rule ({broken[0].code}); the plan was discarded")
    result = describe(p, chairs, layout, event, guests, result_id, status)
    result.report = write_report(event, layout, guests, collect(event, guests, layout), chairs, found.stages, conflicts)
    for c in conflicts:
        result.problems.append(PlanProblem(code=c.code, message=f"{c.message} {c.suggestion}", guests=c.guests))
    result.solveDurationMs = int((time.perf_counter() - began) * 1000)
    return result


def describe(p: Problem, chairs: Dict[str, str], layout: Layout, event: Event, everyone: List[Guest], result_id: str, status: str) -> OptimizationResult:
    seat_at = {s.seatId: (o, s) for o in p.tables for s in o.seats}
    table_of = {gid: seat_at[seat][0].objectId for seat, gid in chairs.items()}
    label = {o.objectId: o.label for o in p.tables}
    planned = layout.model_copy(update={"assignments": chairs})
    rule_results = rule_check(planned, everyone, event)
    # The rules that cannot be broken are only worth a line when they applied to someone
    facts = [f"{r.met} of {r.total} {r.text}." for r in rule_results]

    moved = [
        MovedGuest(guestId=gid, name=p.guests[gid].name, fromTable=label[p.tables[t].objectId], toTable=label[table_of[gid]])
        for gid, t in p.table_before.items()
        if gid in table_of and table_of[gid] != p.tables[t].objectId
    ]
    if p.before:
        facts.append("Nobody who already had a seat moves." if not moved else f"A different table for {len(moved)} of the {len(p.before)} people who already had a seat.")

    fresh = [gid for gid in table_of if gid not in p.before] if p.before else []
    changed = {gid for gid, keep in p.loose.items() if keep == 0} & table_of.keys()
    room = Room(planned, everyone, event) if fresh or changed else None
    still_open = [
        f"{p.guests[gid].name}: {f.text}" for gid in [*sorted(changed), *fresh] for f in room.findings(p.guests[gid])  # type: ignore[union-attr]
        if not f.ok and f.rule in (RULES if gid in changed else (7, 8, 10, 11, 12, 19))  # for newcomers, only being apart from their people or from a restroom they need
    ]
    for g in p.guests.values():
        for cc in g.customConstraints:
            if not cc.resolved and not cc.action:
                still_open.append(f"{g.name} custom constraint needs organiser review: “{cc.text}”")
    for cr in event.customRules:
        if cr.enabled and cr.action == "custom":
            still_open.append(f"Custom rule “{cr.name}” requires organiser review: {cr.description}")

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
    wishes, granted = sum(r.total for r in rule_results), sum(r.met for r in rule_results)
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
        newlySeated=[MovedGuest(guestId=gid, name=p.guests[gid].name, fromTable="", toTable=label[table_of[gid]]) for gid in fresh],
        stillOpen=still_open[:8],
        tableOccupancy=[TableOccupancy(objectId=o.objectId, label=o.label, seated=seated_at[o.objectId], capacity=rules.capacity_of(o)) for o in p.tables],
        softSatisfactionPercent=round(100 * granted / wishes, 1) if wishes else 100.0,
        capacityUtilizationPercent=round(100 * len(chairs) / total, 1) if total else 0.0,
        totalSeats=total, totalGuests=len(p.guests), assignedCount=len(chairs), guestsMovedCount=len(moved),
        explanations=facts, createdAt=now_iso(),
    )
