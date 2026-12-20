"""The OR-Tools CP-SAT model. The only file that imports OR-Tools.

The priorities are solved one after the other, not added up. After each step its result becomes a limit for all later
steps, so nothing of a lower priority can ever be bought with something of a higher one.
"""
from __future__ import annotations

import os
import time
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any, Callable, Dict, List, Optional, Set, Tuple

from ortools.sat.python import cp_model

from ..models import SolverStage
from .problem import COUNTS, PER_MEMBER, PER_PAIR, Problem, Stage

At = Callable[[int, int], int]


@dataclass
class Outcome:
    status: str  # OPTIMAL: every step proven | FEASIBLE | INFEASIBLE: proven that no plan exists | UNKNOWN: ran out of time
    counts: COUNTS
    stages: List[SolverStage] = field(default_factory=list)


class _Model:
    def __init__(self, p: Problem) -> None:
        self.p, self.m = p, cp_model.CpModel()
        self.vars: List[Tuple[Any, int, int, Callable[[At], int]]] = []
        self.tiers: Dict[Tuple[str, str], List] = defaultdict(list)  # (priority, whose) -> what is left undone
        self.care: List = []
        self.keep: List = []
        self.fine: List = []
        m, w = self.m, p.weight
        T, C = range(len(p.tables)), range(len(p.groups))
        size = [len(g.members) for g in p.groups]

        # n[c,t]: how many people of group c sit at table t
        self.n = n = {}
        for c in C:
            g = p.groups[c]
            for t in T:
                top = min(size[c], p.cap[t], p.acc[t] if g.accessible else p.cap[t])
                if top > 0 and p.may_sit(c, t):  # Mandatory: reserved chairs, kept and forbidden tables, places somebody must be near
                    n[c, t] = self.var(0, top, lambda at, c=c, t=t: at(c, t), f"n{c}_{t}")
        get = self.get

        # Mandatory: everyone sits exactly once. "missing" is only above zero when that is impossible
        self.missing = []
        for c in C:
            miss = self.var(0, size[c], lambda at, c=c: size[c] - sum(at(c, t) for t in T), f"miss{c}")
            self.missing.append(miss)
            m.add(sum(get(c, t) for t in T) + miss == size[c])
            self.fine += [p.comfort[c][t] * n[c, t] for t in T if (c, t) in n and p.comfort[c][t]]
            for tier, side, bad, k in p.groups[c].wants:
                (self.care if tier == "CARE" else self.tiers[tier, side]).extend(k * n[c, t] for t in bad if (c, t) in n)

        for t in T:
            load = sum(get(c, t) for c in C)
            m.add(load <= p.cap[t])                                                          # Mandatory: table size
            m.add(sum(get(c, t) for c in C if p.groups[c].accessible) <= p.acc[t])           # Mandatory: accessible chairs
            over = self.var(0, p.cap[t], lambda at, t=t: max(0, sum(at(c, t) for c in C) - p.target), f"over{t}")
            m.add(over >= load - p.target)
            self.fine.append(w["balance"] * over)
            for a, b in p.foes:                                                              # Mandatory: kept apart
                m.add(get(a, t) + get(b, t) <= 1)

        biggest = max(p.cap, default=1) or 1
        for f, (fid, members) in enumerate(p.families.items()):
            total = p.size(members)
            if total == 1:
                continue
            kids, adults, wheel, helpers = p.roles(members)
            used = []
            for t in T:
                u = self.var(0, 1, lambda at, t=t, members=members: int(any(at(c, t) for c in members)), f"used{f}_{t}")
                used.append(u)
                for c in members:
                    if (c, t) in n:
                        m.add(n[c, t] <= size[c] * u)
                m.add(sum(get(c, t) for c in members) <= min(total, p.cap[t]) * u)
                for needy, carers, tag in ((kids, adults, "kid"), (wheel, helpers, "acc")):
                    if not needy or not carers:
                        continue
                    many = sum(size[c] for c in needy)
                    cared = self.var(0, 1, lambda at, t=t, carers=carers: int(any(at(c, t) for c in carers)), f"{tag}{f}_{t}")
                    m.add(sum(get(c, t) for c in carers) >= cared)
                    lonely = self.var(0, many, lambda at, t=t, carers=carers, needy=needy: 0 if any(at(c, t) for c in carers) else sum(at(c, t) for c in needy), f"{tag}alone{f}_{t}")
                    m.add(sum(get(c, t) for c in needy) <= many * cared + lonely)
                    self.care.append(lonely)
                    self.fine.append(w["alone"] * lonely)
            self.fine.append(w["split"] * sum(used))
            # A fact the solver would otherwise have to discover: a family needs at least this many tables
            m.add(sum(used) + sum(self.missing[c] for c in members) >= -(-total // biggest))
            wish = p.family_wish.get(fid)
            if wish and wish.hard:
                m.add(sum(used) <= 1)                                                        # Mandatory: one table for this family
            elif wish:
                split = self.var(0, len(T), lambda at, members=members: max(0, sum(any(at(c, t) for c in members) for t in T) - 1), f"split{f}")
                m.add(split >= sum(used) - 1)
                self.tiers[wish.tier, wish.side].append(PER_MEMBER * total * split)

        for c in C:
            for t, was in p.was_at(c).items():
                stay = self.var(0, was, lambda at, c=c, t=t, was=was: min(was, at(c, t)), f"stay{c}_{t}")
                m.add(stay <= get(c, t))
                self.fine.append(p.groups[c].keep * (was - stay))
                if p.groups[c].keep == p.move:
                    self.keep.append(was - stay)

        for i, link in enumerate(p.links):
            here = lambda side, t: sum(get(c, t) for c in side)  # noqa: E731
            present = lambda at, side, t: any(at(c, t) for c in side)  # noqa: E731
            shared = []
            if link.kind == "together":
                for t in T:
                    first = lambda at, t=t, link=link: next((x for x in T if present(at, link.a, x) and present(at, link.b, x)), -1) == t  # noqa: E731
                    v = self.var(0, 1, lambda at, first=first: int(first(at)), f"share{i}_{t}")
                    m.add(v <= here(link.a, t))
                    m.add(v <= here(link.b, t))
                    shared.append(v)
                m.add(sum(shared) <= 1)
                if link.hard:                                                                # Mandatory: share a table
                    m.add(sum(shared) == 1)
                    continue
                undone = 1 - sum(shared)
            else:
                for t in T:
                    many_a, many_b = (min(p.cap[t], sum(size[c] for c in side)) for side in (link.a, link.b))
                    v = self.var(0, 1, lambda at, t=t, link=link: int(present(at, link.a, t)), f"side{i}_{t}")  # the table belongs to the first side
                    m.add(here(link.a, t) <= many_a * v)
                    if link.hard:                                                            # Mandatory: never at one table
                        m.add(here(link.b, t) <= many_b * (1 - v))
                        continue
                    both = self.var(0, 1, lambda at, t=t, link=link: int(present(at, link.a, t) and present(at, link.b, t)), f"both{i}_{t}")
                    m.add(here(link.b, t) <= many_b * (1 - v) + many_b * both)
                    shared.append(both)
                if link.hard:
                    continue
                undone = sum(shared)
            self.tiers[link.tier, link.side].append(PER_PAIR * undone)
            self.fine.append(link.cost * undone)

    def var(self, low: int, high: int, guess: Callable[[At], int], name: str) -> Any:
        """A variable that also knows its value for any given plan, so each step can start from the result of the last one."""
        v = self.m.new_int_var(low, high, name)
        self.vars.append((v, low, high, guess))
        return v

    def get(self, c: int, t: int) -> Any:
        return self.n.get((c, t), 0)

    def start_from(self, counts: COUNTS) -> None:
        at: At = lambda c, t: counts.get((c, t), 0)  # noqa: E731
        self.m.clear_hints()
        for v, low, high, guess in self.vars:
            self.m.add_hint(v, max(low, min(high, guess(at))))

    def goal(self, s: Stage) -> Any:
        if s.kind == "tier":
            return sum(x for (tier, side), terms in self.tiers.items() if tier == s.tier and s.side in ("", side) for x in terms)
        return sum({"seats": self.missing, "care": self.care, "keep": self.keep, "comfort": self.fine}[s.kind])


def _solver(seconds: float) -> cp_model.CpSolver:
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(0.05, seconds)
    solver.parameters.num_workers = int(os.getenv("SOLVER_WORKERS", "0")) or min(8, os.cpu_count() or 2)
    solver.parameters.random_seed = 7
    return solver


def improve(p: Problem, start: COUNTS, seconds: float) -> Outcome:
    """Solves the steps of `p.stages()` in order. `start` is used when nothing better is found, if it keeps what is mandatory."""
    began = time.perf_counter()
    until, steps = began + seconds, p.stages()
    stay = next((i for i, s in enumerate(steps) if s.kind == "keep"), None)
    if stay is not None and not (p.allowed(start) and all(p.measure(start, s) == 0 for s in steps[:stay + 1])):
        # Most changes are a few new people in a room that is fine. Looking first for a plan in which nobody moves is quick,
        # and the steps that come before "stay where you are" then have no reason to shuffle the room.
        still = _in_order(p, start, steps[:stay], began + seconds / 4, nobody_moves=True)
        start = min((x for x in (still.counts, start) if x and p.allowed(x)), key=lambda x: [p.measure(x, s) for s in steps], default=start)
    out = _in_order(p, start, steps, until)
    while out.status == "FEASIBLE" and until - time.perf_counter() > 1.0:
        proven = next(i for i, s in enumerate(out.stages) if not s.proven)
        out = _in_order(p, out.counts, steps, until, proven)  # the time that is left goes to the first step without a proof
    return out


def _in_order(p: Problem, start: COUNTS, steps: List[Stage], until: float, proven_steps: int = 0, nobody_moves: bool = False) -> Outcome:
    """One pass over the steps. The first `proven_steps` are known to be as good as they can be in `start`."""
    model = _Model(p)
    if nobody_moves:
        model.m.add(sum(model.keep) <= 0)
    usable = p.allowed(start) and not (nobody_moves and any(p.measure(start, s) for s in p.stages() if s.kind == "keep"))
    best: Optional[COUNTS] = start if usable else None
    model.start_from(start)
    done: List[SolverStage] = []
    for i, step in enumerate(steps):
        goal, left = model.goal(step), until - time.perf_counter()
        now = None if best is None else p.measure(best, step)
        if now == 0 or i < proven_steps:
            proven = True  # nothing can be better than nothing left undone
        elif best is not None and left <= 0.05:
            proven = False
        else:
            # The easy steps finish early and leave their time to the later ones
            waiting = 1 + sum(best is None or p.measure(best, s) > 0 for s in steps[i + 1:])
            solver = _solver(left / min(waiting, 3))
            model.m.minimize(goal)
            code = solver.solve(model.m)
            if code == cp_model.MODEL_INVALID:
                raise RuntimeError("The seating model is invalid: " + model.m.validate())
            if code == cp_model.INFEASIBLE and best is None:
                return Outcome("INFEASIBLE", {}, done)
            if code in (cp_model.OPTIMAL, cp_model.FEASIBLE):
                found = {key: solver.value(v) for key, v in model.n.items() if solver.value(v)}
                value = p.measure(found, step)
                if now is None or value < now or code == cp_model.OPTIMAL:
                    best, now = found, value
                    model.start_from(found)
            elif best is None:
                return Outcome("UNKNOWN", {}, done)
            proven = code == cp_model.OPTIMAL
        done.append(SolverStage(name=step.label, missed=now or 0, proven=proven))
        if i < len(steps) - 1 and not isinstance(goal, int):
            model.m.add(goal <= (now or 0))  # from here on, this may not get worse
    return Outcome("OPTIMAL" if all(s.proven for s in done) else "FEASIBLE", best or {}, done)


def blame(p: Problem, seconds: float) -> Optional[Set[str]]:
    """The fewest mandatory requirements that would have to give way before everyone can be seated.
    None when that cannot be said: not even without them is there a chair for everyone, or the time ran out.
    The room itself (chairs per table, wheelchair-friendly chairs, reserved chairs) never gives way."""
    m = cp_model.CpModel()
    T, C = range(len(p.tables)), range(len(p.groups))
    size = [len(g.members) for g in p.groups]
    gives: Dict[str, Any] = {}

    def give(cid: str) -> Any:
        if cid not in gives:
            gives[cid] = m.new_bool_var(cid)
        return gives[cid]

    n = {}
    for c in C:
        g = p.groups[c]
        for t in T:
            top = min(size[c], p.cap[t], p.acc[t] if g.accessible else p.cap[t])
            if g.only_table >= 0 and g.only_table != t:
                top = 0
            n[c, t] = m.new_int_var(0, top, f"n{c}_{t}")
            for cid, bad in g.because:
                if t in bad and top and g.only_table < 0:
                    m.add(n[c, t] <= top * give(cid))
        m.add(sum(n[c, t] for t in T) == size[c])
    for t in T:
        m.add(sum(n[c, t] for c in C) <= p.cap[t])
        m.add(sum(n[c, t] for c in C if p.groups[c].accessible) <= p.acc[t])
        for (a, b), cid in p.foes.items():
            m.add(n[a, t] + n[b, t] <= 1 + give(cid))
    for fid, wish in p.family_wish.items():
        if wish.hard and fid in p.families:
            used = []
            for t in T:
                u = m.new_bool_var("")
                m.add(sum(n[c, t] for c in p.families[fid]) <= p.cap[t] * u)
                used.append(u)
            m.add(sum(used) <= 1 + len(T) * give(wish.cid))
    for link in p.links:
        if not link.hard:
            continue
        shared = []
        for t in T:
            v = m.new_bool_var("")
            a, b = sum(n[c, t] for c in link.a), sum(n[c, t] for c in link.b)
            if link.kind == "together":
                m.add(v <= a)
                m.add(v <= b)
                shared.append(v)
            else:
                m.add(a <= p.cap[t] * v)
                m.add(b <= p.cap[t] * (1 - v) + p.cap[t] * give(link.cid))
        if link.kind == "together":
            m.add(sum(shared) + give(link.cid) >= 1)
    if not gives:
        return None
    m.minimize(sum(gives.values()))
    solver = _solver(seconds)
    if solver.solve(m) not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return None
    return {cid for cid, v in gives.items() if solver.value(v)}
