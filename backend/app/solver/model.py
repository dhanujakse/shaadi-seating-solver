"""The OR-Tools CP-SAT model. The only file that imports OR-Tools."""
from __future__ import annotations

import os
from typing import Callable, List, Tuple

from ortools.sat.python import cp_model

from .problem import COUNTS, MUST, Problem


def improve(p: Problem, start: COUNTS, seconds: float) -> Tuple[str, COUNTS]:
    """Returns (OPTIMAL | FEASIBLE | UNKNOWN, plan). `start` is returned when nothing better is found."""
    m = cp_model.CpModel()
    T, C = range(len(p.tables)), range(len(p.groups))
    size = [len(g.members) for g in p.groups]
    cost: List = []
    at = lambda c, t: start.get((c, t), 0)  # noqa: E731

    def var(low: int, high: int, guess: int, name: str):
        """Every variable starts from the value it has in the starting plan."""
        v = m.new_int_var(low, high, name)
        m.add_hint(v, max(low, min(high, guess)))
        return v

    # n[c,t]: how many people of group c sit at table t
    n = {}
    for c in C:
        g = p.groups[c]
        for t in T:
            top = min(size[c], p.cap[t], p.acc[t] if g.accessible else p.cap[t])
            if not p.may_sit(c, t):  # Rule: reserved chairs, and tables kept for certain guests
                top = 0
            if top > 0:
                n[c, t] = var(0, top, at(c, t), f"n{c}_{t}")
    get = lambda c, t: n.get((c, t), 0)  # noqa: E731

    # Rule: everyone sits exactly once. "missing" only becomes non-zero when that is impossible.
    missing = []
    for c in C:
        miss = var(0, size[c], p.missing(start, c), f"miss{c}")
        missing.append(miss)
        m.add(sum(get(c, t) for t in T) + miss == size[c])
        cost.append(MUST * miss)
        cost += [p.comfort[c][t] * n[c, t] for t in T if (c, t) in n and p.comfort[c][t]]

    for t in T:
        load = sum(get(c, t) for c in C)
        m.add(load <= p.cap[t])                                                          # Rule: table size
        m.add(sum(get(c, t) for c in C if p.groups[c].accessible) <= p.acc[t])           # Rule: accessible chairs
        seated = sum(at(c, t) for c in C)
        over = var(0, p.cap[t], seated - p.target, f"over{t}")
        m.add(over >= load - p.target)
        cost.append(p.weight["balance"] * over)
        for a, b in p.foes:                                                              # Rule: kept apart
            m.add(get(a, t) + get(b, t) <= 1)

    biggest = max(p.cap, default=1) or 1
    for f, members in enumerate(p.families.values()):
        total = p.size(members)
        if total == 1:
            continue
        kids, adults, wheel, helpers = p.roles(members)
        used = []
        for t in T:
            u = var(0, 1, int(any(at(c, t) for c in members)), f"used{f}_{t}")
            used.append(u)
            for c in members:
                if (c, t) in n:
                    m.add(n[c, t] <= size[c] * u)
            m.add(sum(get(c, t) for c in members) <= min(total, p.cap[t]) * u)
            for needy, carers, tag in ((kids, adults, "kid"), (wheel, helpers, "acc")):
                if not needy or not carers:
                    continue
                cared = var(0, 1, int(any(at(c, t) for c in carers)), f"{tag}{f}_{t}")
                m.add(sum(get(c, t) for c in carers) >= cared)
                many = sum(size[c] for c in needy)
                lonely = var(0, many, 0 if any(at(c, t) for c in carers) else sum(at(c, t) for c in needy), f"{tag}alone{f}_{t}")
                m.add(sum(get(c, t) for c in needy) <= many * cared + lonely)
                cost.append(p.weight["alone"] * lonely)
        cost.append(p.weight["split"] * sum(used))
        # A fact the solver would otherwise have to discover: a family needs at least this many tables
        m.add(sum(used) + sum(missing[c] for c in members) >= -(-total // biggest))

    for c in C:
        for t, was in p.was_at(c).items():
            stay = var(0, was, min(was, at(c, t)), f"stay{c}_{t}")
            m.add(stay <= get(c, t))
            cost.append(p.groups[c].keep * (was - stay))

    for i, own in enumerate(p.own):
        sides = p.sides(i) if own.rule.kind in ("apart", "together") else None
        if not sides:
            continue
        here = lambda side, t: sum(get(c, t) for c in side)  # noqa: E731
        if own.rule.kind == "apart":                                                     # Rule: each table belongs to one side
            for t in T:
                first = var(0, 1, int(any(at(c, t) for c in sides[0])), f"side{i}_{t}")
                m.add(here(sides[0], t) <= p.cap[t] * first)
                m.add(here(sides[1], t) <= p.cap[t] * (1 - first))
        else:
            shared, found = [], False
            for t in T:
                now = not found and all(any(at(c, t) for c in side) for side in sides)
                found = found or now
                v = var(0, 1, int(now), f"share{i}_{t}")
                m.add(v <= here(sides[0], t))
                m.add(v <= here(sides[1], t))
                shared.append(v)
            m.add(sum(shared) <= 1)
            cost.append(p.weight["together"] * (1 - sum(shared)))

    for a, b in p.friends:
        both = []
        for t in T:
            v = var(0, 1, min(at(a, t), at(b, t)), f"both{a}_{b}_{t}")
            m.add(v <= get(a, t))
            m.add(v <= get(b, t))
            both.append(v)
        cost.append(p.weight["friends"] * (1 - sum(both)))

    m.minimize(sum(cost))
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = seconds
    solver.parameters.num_workers = int(os.getenv("SOLVER_WORKERS", "0")) or min(8, os.cpu_count() or 2)
    solver.parameters.random_seed = 7
    code = solver.solve(m)
    if code == cp_model.MODEL_INVALID:
        raise RuntimeError("The seating model is invalid: " + m.validate())
    if code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        return "UNKNOWN", start
    found = {key: solver.value(v) for key, v in n.items() if solver.value(v)}
    if code == cp_model.OPTIMAL:
        return "OPTIMAL", found
    return "FEASIBLE", min((found, start), key=p.cost)
