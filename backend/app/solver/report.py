"""Explains a plan: what was kept, what was not and why, who was moved and why, and which requirements exclude each other.

Everything is judged again from the finished seats, never copied from the optimizer.
"""
from __future__ import annotations

from collections import Counter, defaultdict
from typing import Dict, Iterable, List, Optional, Set

from ..models import Constraint, ConstraintConflict, Event, Guest, Layout, OptimizationReport, PlanMove, PreferenceMiss, PriorityResult, SolverStage
from .constraints import AREA, Case, Seating, cases, good_tables, review, some
from .problem import STAY
from .rules import capacity_of, family_key, guests_to_seat

SHOWN, NAMES, MOVES = 30, 15, 100  # a report is one database record, which has a largest size
ORDER = {None: 0, "HIGH": 1, "MEDIUM": 2, "LOW": 3}


def _about(cons: Iterable[Constraint], people: Dict[str, Guest]) -> List[Constraint]:
    return [c for c in cons if c.active and (not c.guestIds or any(i in people for i in c.guestIds))]


def _because(text: str) -> str:
    return text[0].upper() + text[1:] + "."


class _Reasons:
    """Why a preference was not met."""

    def __init__(self, s: Seating, cons: List[Constraint], stages: List[SolverStage]):
        self.s, at = s, s.places
        self.full = Counter(s.table.values())
        self.free = {t: capacity_of(o) - self.full[t] for t, o in enumerate(at.tables)}
        self.hard = [c for c in cons if c.hard and c.applied]
        self.proven = {tier: all(x.proven for x in stages if x.name.startswith(word)) for tier, word in (("HIGH", "High"), ("MEDIUM", "Medium"), ("LOW", "Low"))}

        order = [x.name.split()[0] for x in stages]
        seated = order.index("Seated") if "Seated" in order else len(order)
        self.stay_first = {tier for tier, word in (("HIGH", "High"), ("MEDIUM", "Medium"), ("LOW", "Low")) if word in order and seated < order.index(word)}

    def forbidden(self, gid: str) -> Set[int]:
        s, out = self.s, set()
        for c in self.hard:
            if c.category == "table_kept" and c.tableId in s.places.index:
                t = s.places.index[c.tableId]
                if gid not in s.kept[True].get(t, ()):
                    out.add(t)
            elif c.category in AREA and gid in c.guestIds:
                out |= {*range(len(s.places.tables))} - (good_tables(c, s.places, s.people[gid].requiresAccessibleSeat) or set())
            elif c.category == "apart" and gid in (*c.guestIds, *c.otherIds):
                out |= {s.table[i] for i in (c.otherIds if gid in c.guestIds else c.guestIds) if i in s.table}
        return out

    def rest(self, tier: Optional[str]) -> str:
        if self.proven.get(tier or "HIGH", False):
            moved = ", or move guests who already have their seats" if tier in self.stay_first else ""
            return f"any change that gives this would cost a preference of the same or a higher priority{moved}"
        return "the best plan found in the time allowed does not reach it. Trying again may help"

    def why(self, c: Constraint, case: Case) -> str:
        s, gid = self.s, case.guests[0] if case.guests else ""
        if c.category in AREA and gid:
            good = good_tables(c, s.places, s.people[gid].requiresAccessibleSeat) or frozenset()
            open_to = good - self.forbidden(gid)
            if not good:
                return _because("no table in this room is right for it")
            if not open_to:
                return _because(f"a mandatory requirement keeps {s.people[gid].name} away from the tables that would be right")
            space = max(self.free[t] for t in open_to)
            names = some((s.label(t) for t in sorted(open_to)), 4)
            if space <= 0:
                return _because(f"the tables that would be right ({names}) are full")
            kin = [k for k in s.family[family_key(s.people[gid])] if s.table[k] == s.table[gid]]
            if len(kin) > space:
                return _because(f"the family of {len(kin)} at {s.label(s.table[gid])} does not fit at {names}, where at most {space} {'chair is' if space == 1 else 'chairs are'} free")
            return _because(self.rest(c.priority))
        if c.category in ("family", "together"):
            size, largest = len(case.guests), max(self.free[t] + sum(s.table[i] == t for i in case.guests) for t in range(len(s.places.tables)))
            biggest = max(capacity_of(o) for o in s.places.tables)
            if c.category == "family" and size > biggest:
                return _because(f"the family has {size} people, and the largest table has {biggest} chairs. A larger table would help")
            if c.category == "family" and size > largest:
                return _because(f"no table has space for all {size}: the best one has {largest} places for them")
            apart = next((k for k in self.hard if k.category == "apart" and {*k.guestIds} & {*case.guests} and {*k.otherIds} & {*case.guests}), None)
            if apart:
                return _because(f"a mandatory requirement comes first: {apart.description.rstrip('.')}")
        return _because(self.rest(c.priority))


def _moves(old: Seating, new: Seating, cons: List[Constraint]) -> List[PlanMove]:
    moved = [i for i, t in old.table.items() if i in new.table and new.table[i] != t]
    if not moved:
        return []
    gains: Dict[str, List[Constraint]] = defaultdict(list)
    for c in sorted(cons, key=lambda c: ORDER[c.priority]):
        before: Dict[str, bool] = {}
        for case in cases(c, old) or []:
            before.update({i: case.ok for i in case.guests})
        for case in cases(c, new) or []:
            if case.ok:
                for i in case.guests:
                    if before.get(i) is False:
                        gains[i].append(c)
    out = []
    for i in moved:
        fam = [k for k in new.family[family_key(new.people[i])] if k != i and new.table[k] == new.table[i] and old.table.get(k) != old.table[i]]
        if gains[i]:
            c = gains[i][0]
            why = f"to keep something mandatory: {c.description}" if c.hard else f"for a {c.priority.lower()}-priority preference: {c.description}"  # type: ignore[union-attr]
        elif fam:
            why = f"to sit with {new.names(fam)} of the same family."
        elif any(k in moved for k in new.family[family_key(new.people[i])] if k != i):
            why = "together with the family."
        else:
            why = "to make room, so that more important requirements could be met."
        a, b = old.label(old.table[i]), new.label(new.table[i])
        out.append(PlanMove(guestId=i, name=new.people[i].name, fromTable=a, toTable=b, reason=f"{new.people[i].name} moves from {a} to {b} {why}"))
    return out


def write_report(event: Event, layout: Layout, guests: List[Guest], cons: List[Constraint], chairs: Dict[str, str], stages: List[SolverStage], conflicts: List[ConstraintConflict]) -> OptimizationReport:
    """`chairs` is the new plan; `layout.assignments` is the one before."""
    people = {g.guestId: g for g in guests_to_seat(guests, event)}
    cons = _about(cons, people)
    checked = review(cons, layout, [*people.values()])
    out = OptimizationReport(
        guestsConsidered=len(people), guestsAssigned=len(chairs), guestsNotAssigned=len(people) - len(chairs), hardConflicts=conflicts,
        incomplete=checked.incomplete, needsReview=checked.needsReview, stages=stages, tieBreak=event.priorities.tieBreak,
        provenBest=bool(stages) and all(x.proven for x in stages) and not conflicts,
    )
    hard = [c for c in cons if c.hard and c.applied]
    out.hardChecked = len(hard)
    if not chairs:
        blamed = {i for c in conflicts for i in c.constraintIds}
        out.hardSatisfied = len(hard) - len([c for c in hard if c.constraintId in blamed])
        out.summary = "No plan was made, because not everything that is mandatory can be kept. Your seats were not changed."
        return out

    new = Seating(layout, guests, cons, chairs)
    old = Seating(layout, guests, cons, {s: g for s, g in layout.assignments.items() if g in people}, new.places)
    reasons = _Reasons(new, cons, stages)
    tiers: Dict[str, PriorityResult] = {"HIGH": out.high, "MEDIUM": out.medium, "LOW": out.low}
    for c in cons:
        found = cases(c, new)
        if c.hard:
            out.hardSatisfied += c.applied and found is not None and all(x.ok for x in found)
            continue
        if found is None:
            continue  # only words, or the place is not marked: said under needsReview and incomplete
        result = tiers[c.priority or "MEDIUM"]
        missed: Dict[str, List[str]] = defaultdict(list)
        for x in found:
            result.satisfied += x.ok
            result.unsatisfied += not x.ok
            if not x.ok:
                missed[reasons.why(c, x)] += [new.people[i].name for i in x.guests]
        result.missed += [PreferenceMiss(constraintId=c.constraintId, description=c.description, source=c.source, guests=names[:NAMES], reason=why) for why, names in missed.items()]
    for result in tiers.values():
        result.missed = result.missed[:SHOWN]
    out.moves = _moves(old, new, cons)[:MOVES]
    stay = next((k for k, s in enumerate(stages) if s.name == STAY), None)
    out.seatsHeld = stay is not None and any(s.missed for s in stages[stay + 1:-1])  # the last step only compares equally good places
    out.summary = _summary(out)
    return out


def _summary(r: OptimizationReport) -> str:
    first = f"All {r.guestsConsidered} guests have a chair" if not r.guestsNotAssigned else f"{r.guestsAssigned} of {r.guestsConsidered} guests have a chair"
    parts = [f"{first}, and {r.hardSatisfied} of {r.hardChecked} mandatory requirements are kept."]
    said = [f"{x.satisfied} of {x.satisfied + x.unsatisfied} {name}" for name, x in (("high", r.high), ("medium", r.medium), ("low", r.low)) if x.satisfied + x.unsatisfied]
    if said:
        parts.append(f"Preferences met, by priority: {', '.join(said)}.")
    proven = "It is proven that no better plan exists" + (" without moving more of the guests who already have a seat. If everybody may move, there may be a better one." if r.seatsHeld else ".")
    parts.append(proven if r.provenBest else "This is the best plan found in the time allowed. It keeps everything mandatory, but a better one may exist.")
    if r.incomplete or r.needsReview:
        parts.append("Some requirements still need your attention.")
    return " ".join(parts)


def explain_clash(blamed: Set[str], cons: List[Constraint], people: Dict[str, Guest]) -> ConstraintConflict:
    """Which mandatory requirements stand against each other, in words."""
    hard = [c for c in cons if c.hard and c.applied]
    give = [c for c in hard if c.constraintId in blamed]
    who = {i for c in give for i in (*c.guestIds, *c.otherIds) if i in people}
    against = [c for c in hard if c.constraintId not in blamed and who & {*c.guestIds, *c.otherIds}]
    text = f"These cannot all be kept in this room: {some((f'“{c.description}”' for c in [*give, *against]), 6)}."
    names = [people[i].name for i in people if i in who]
    hint = f"There is a plan for everyone once {'this gives' if len(give) == 1 else 'these give'} way: {some((f'“{c.description}”' for c in give), 4)}. Make {'it a preference' if len(give) == 1 else 'them preferences'}, or add a table."
    return ConstraintConflict(code="CANNOT_ALL_BE_KEPT", message=text, suggestion=hint, constraintIds=[c.constraintId for c in [*give, *against]][:SHOWN], guests=names[:SHOWN])

