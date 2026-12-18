"""Turns a guest list and a room into a small seating problem.

The key idea: guests who are identical as far as the rules go (same family, same needs) are counted
together instead of being modelled one by one, and tables are filled before chairs are chosen.
400 guests and 400 chairs would be 160,000 yes/no questions; this is about 18,000 small ones.
"""
from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Dict, List, Set, Tuple

from ..models import Event, Guest, Layout, LayoutObject, OptimizationRequest
from .rules import WARM, capacity_of, guests_to_seat, seat_position, separated_pairs, status_for, tables_of

LEVEL = {"off": 0.0, "low": 0.4, "normal": 1.0, "high": 2.5}
MUST = 1_000_000  # leaving someone without a chair is never worth it
COUNTS = Dict[Tuple[int, int], int]  # (group, table) -> how many people


@dataclass
class Group:
    family: str
    accessible: bool
    child: bool
    warm: bool
    walk: bool
    members: List[str]
    only_table: int = -1  # the holder of a reserved chair sits at that table


@dataclass
class Problem:
    guests: Dict[str, Guest]
    tables: List[LayoutObject]
    cap: List[int]
    acc: List[int]
    warm: List[bool]
    walk: List[int]                       # 0 (next to the door) to 10 (furthest away)
    groups: List[Group]
    families: Dict[str, List[int]]
    foes: Set[Tuple[int, int]]
    friends: Set[Tuple[int, int]]
    pinned: Dict[str, str]                # guestId -> reserved seatId
    blocked: Set[str]                     # chairs held for someone who is not being seated yet
    before: Dict[str, str]                # guestId -> seatId in the current plan
    table_before: Dict[str, int]
    weight: Dict[str, int]
    target: int
    foes_of: Dict[int, Set[int]] = field(default_factory=lambda: defaultdict(set))

    # ── scoring, shared by the starting plan and the optimizer ────────────────
    def missing(self, counts: COUNTS, c: int) -> int:
        return len(self.groups[c].members) - sum(counts.get((c, t), 0) for t in range(len(self.tables)))

    def cost(self, counts: COUNTS) -> int:
        """Lower is better. Exactly the objective the optimizer minimises."""
        w, total, T = self.weight, 0, range(len(self.tables))
        at = lambda c, t: counts.get((c, t), 0)  # noqa: E731
        for c, g in enumerate(self.groups):
            total += MUST * self.missing(counts, c)
            total += sum(at(c, t) * self.seat_cost(g, t) for t in T)
            for t, was in self.was_at(c).items():
                total += w["move"] * (was - min(was, at(c, t)))
        for t in T:
            total += w["balance"] * max(0, sum(at(c, t) for c in range(len(self.groups))) - self.target)
        for members in self.families.values():
            kids, adults, wheel, helpers = self.roles(members)
            for t in T:
                if any(at(c, t) for c in members) and self.size(members) > 1:
                    total += w["split"]
                if adults and kids and not any(at(c, t) for c in adults):
                    total += w["alone"] * sum(at(c, t) for c in kids)
                if helpers and wheel and not any(at(c, t) for c in helpers):
                    total += w["alone"] * sum(at(c, t) for c in wheel)
        for a, b in self.friends:
            total += w["friends"] * (1 - sum(min(at(a, t), at(b, t)) for t in T))
        return total

    def seat_cost(self, g: Group, t: int) -> int:
        return (self.weight["warm"] if g.warm and not self.warm[t] else 0) + (self.weight["walk"] * self.walk[t] if g.walk else 0)

    def was_at(self, c: int) -> Dict[int, int]:
        out: Dict[int, int] = defaultdict(int)
        if self.weight["move"]:
            for gid in self.groups[c].members:
                if gid in self.table_before:
                    out[self.table_before[gid]] += 1
        return out

    def size(self, members: List[int]) -> int:
        return sum(len(self.groups[c].members) for c in members)

    def roles(self, members: List[int]) -> Tuple[List[int], List[int], List[int], List[int]]:
        g = self.groups
        adults = [c for c in members if not g[c].child]
        return [c for c in members if g[c].child], adults, [c for c in members if g[c].accessible], [c for c in adults if not g[c].accessible]


def build(layout: Layout, guests: List[Guest], event: Event, req: OptimizationRequest) -> Problem:
    people = {g.guestId: g for g in guests_to_seat(guests, event)}
    everyone = {g.guestId: g for g in guests}
    tables = tables_of(layout)
    table_of_seat = {s.seatId: t for t, o in enumerate(tables) for s in o.seats}

    # Reserved chairs: kept for their guest unless that guest has declined or left the list
    pinned, blocked = {}, set()
    for o in tables:
        for s in o.seats:
            holder = everyone.get(s.reservedForGuestId or "")
            if not holder or status_for(holder, event.eventId) == "declined":
                continue
            if holder.guestId in people and holder.guestId not in pinned and (s.isAccessible or not holder.requiresAccessibleSeat):
                pinned[holder.guestId] = s.seatId
            else:
                blocked.add(s.seatId)
    taken = blocked | set(pinned.values())
    cap = [min(capacity_of(o), sum(s.seatId not in blocked for s in o.seats)) for o in tables]
    acc = [sum(s.isAccessible and s.seatId not in taken for s in o.seats) for o in tables]

    doors = [(o.x + o.width / 2, o.y + o.height / 2) for o in layout.objects if o.type == "entrance"]
    doors = doors or [(layout.canvasWidth / 2, layout.canvasHeight)]
    far = []
    for o in tables:
        pts = [seat_position(o, s) for s in o.seats]
        cx, cy = sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)
        far.append(min(math.hypot(cx - dx, cy - dy) for dx, dy in doors))
    low, high = min(far, default=0), max(far, default=1)
    walk = [round(10 * (d - low) / ((high - low) or 1)) for d in far]

    pairs = separated_pairs(people.values())
    friend_pairs = {
        tuple(sorted((g.guestId, o))) for g in people.values() for o in g.preferredCompanionIds if o in people and o != g.guestId
    } - pairs
    alone = {x for p in pairs | friend_pairs for x in p} | set(pinned)

    buckets: Dict[tuple, List[str]] = defaultdict(list)
    for g in people.values():
        c, elder = g.comfortPreferences, g.ageCategory == "elderly"
        key = (
            g.familyGroupId or g.familyGroupName or g.guestId,
            g.requiresAccessibleSeat and g.guestId not in pinned,
            g.ageCategory == "child",
            elder or c.preferSheltered or c.preferNearIndoor,
            elder or c.preferShortWalk,
            g.guestId if g.guestId in alone else "",
        )
        buckets[key].append(g.guestId)
    groups = [Group(*key[:5], members=m, only_table=table_of_seat[pinned[key[5]]] if key[5] in pinned else -1) for key, m in buckets.items()]
    group_of = {gid: c for c, g in enumerate(groups) for gid in g.members}
    families: Dict[str, List[int]] = defaultdict(list)
    for c, g in enumerate(groups):
        families[g.family].append(c)

    before = {g: s for s, g in layout.assignments.items() if g in people and s in table_of_seat} if req.preserveExisting else {}
    p = req.priorities
    weight = {
        "alone": 400,                                             # child without an adult, wheelchair user without help
        "split": round(60 * LEVEL[p.familyTogether]),
        "warm": round(12 * LEVEL[p.warmSeats]),
        "walk": round(1 * LEVEL[p.shortWalk]) or (1 if p.shortWalk == "low" else 0),
        "move": round(150 * LEVEL[p.keepSeats]) if before else 0,
        "friends": 40,
        "balance": 2,
    }
    average = math.ceil(len(people) / max(1, len(tables)))
    problem = Problem(
        guests=people, tables=tables, cap=cap, acc=acc, warm=[o.comfortType in WARM for o in tables], walk=walk,
        groups=groups, families=dict(families),
        foes={tuple(sorted((group_of[a], group_of[b]))) for a, b in pairs},  # type: ignore[misc]
        friends={tuple(sorted((group_of[a], group_of[b]))) for a, b in friend_pairs},  # type: ignore[misc]
        pinned=pinned, blocked=blocked, before=before, table_before={g: table_of_seat[s] for g, s in before.items()},
        weight=weight, target=max(average, math.ceil(0.7 * max(cap, default=1))),
    )
    for a, b in problem.foes:
        problem.foes_of[a].add(b)
        problem.foes_of[b].add(a)
    return problem


# ── A good starting plan, in milliseconds ─────────────────────────────────────
def starting_plan(p: Problem) -> COUNTS:
    """Keep seated people where they are, then place whole families where they fit best."""
    T = range(len(p.tables))
    counts: COUNTS = defaultdict(int)
    room, aroom = list(p.cap), list(p.acc)
    here: Dict[int, Set[int]] = defaultdict(set)

    def allowed(c: int, t: int) -> bool:
        g = p.groups[c]
        return room[t] > 0 and (not g.accessible or aroom[t] > 0) and g.only_table in (-1, t) and not (p.foes_of[c] & here[t])

    def add(c: int, t: int, k: int) -> None:
        counts[c, t] += k
        room[t] -= k
        here[t].add(c)
        if p.groups[c].accessible:
            aroom[t] -= k

    left = [len(g.members) for g in p.groups]
    for c, g in enumerate(p.groups):  # reserved chairs first
        if g.only_table >= 0 and allowed(c, g.only_table):
            add(c, g.only_table, 1)
            left[c] = 0
    for c, g in enumerate(p.groups):
        for gid in g.members:
            t = p.table_before.get(gid)
            if t is not None and left[c] and allowed(c, t):
                add(c, t, 1)
                left[c] -= 1

    def fits(need: Dict[int, int], t: int) -> bool:
        return (
            sum(need.values()) <= room[t]
            and sum(k for c, k in need.items() if p.groups[c].accessible) <= aroom[t]
            and not any(p.foes_of[c] & (here[t] | need.keys()) for c in need)
            and all(p.groups[c].only_table in (-1, t) for c in need)
        )

    def rank(need: Dict[int, int], t: int, members: List[int]) -> tuple:
        with_family = any(c in here[t] for c in members)
        comfort = sum(k * p.seat_cost(p.groups[c], t) for c, k in need.items())
        wastes_access = aroom[t] > 0 and not any(p.groups[c].accessible for c in need)
        return (not with_family, comfort, wastes_access, room[t])

    def urgency(members: List[int]) -> tuple:
        return (not any(p.groups[c].accessible for c in members), -sum(left[c] for c in members))

    for members in sorted(p.families.values(), key=urgency):
        need = {c: left[c] for c in members if left[c]}
        while need:
            good = [t for t in T if fits(need, t)]
            if good:
                t = min(good, key=lambda t: rank(need, t, members))
                for c, k in need.items():
                    add(c, t, k)
                break
            # No table takes all of them. Send as many as possible together, an adult first.
            order = sorted(need, key=lambda c: (not p.groups[c].accessible, p.groups[c].child))
            first = next(((c, max((t for t in T if allowed(c, t)), key=lambda t: room[t])) for c in order if any(allowed(c, t) for t in T)), None)
            if first is None:
                break  # truly no space; reported to the organizer
            c, t = first
            add(c, t, 1)
            need[c] -= 1
            for d in order:
                while need[d] and allowed(d, t):
                    add(d, t, 1)
                    need[d] -= 1
            need = {c: k for c, k in need.items() if k}
    return counts


# ── From tables to chairs ─────────────────────────────────────────────────────
def choose_chairs(p: Problem, counts: COUNTS) -> Dict[str, str]:
    """Gives every counted person a real chair. Returning guests keep theirs whenever possible."""
    at_table: Dict[int, List[str]] = defaultdict(list)
    for c, g in enumerate(p.groups):
        room = {t: counts.get((c, t), 0) for t in range(len(p.tables))}
        waiting = []
        for gid in g.members:
            t = p.table_before.get(gid, -1)
            if room.get(t, 0) > 0:
                at_table[t].append(gid)
                room[t] -= 1
            else:
                waiting.append(gid)
        for t, k in room.items():
            for _ in range(min(k, len(waiting))):
                at_table[t].append(waiting.pop(0))

    chairs: Dict[str, str] = {seat: gid for gid, seat in p.pinned.items()}
    held_for = p.blocked | set(chairs)
    for t, names in at_table.items():
        names = [n for n in names if n not in p.pinned]
        free = {s.seatId: s for s in p.tables[t].seats if s.seatId not in held_for}
        need = [g for g in names if p.guests[g].requiresAccessibleSeat]
        rest = sorted((g for g in names if g not in set(need)), key=lambda g: p.guests[g].familyGroupId or g)
        for people, must in ((need, True), (rest, False)):
            later = []
            for gid in people:
                old = p.before.get(gid)
                if old in free and (free[old].isAccessible or not must):
                    chairs[old] = gid
                    del free[old]
                else:
                    later.append(gid)
            for gid in later:
                options = [s for s in free.values() if s.isAccessible or not must]
                seat = min(options, key=lambda s: s.isAccessible and not must)  # leave accessible chairs until last
                chairs[seat.seatId] = gid
                del free[seat.seatId]
    return chairs
