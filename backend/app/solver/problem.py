"""Turns a guest list and a room into a small seating problem.

The key idea: guests who are identical as far as the rules go (same family, same needs) are counted
together instead of being modelled one by one, and tables are filled before chairs are chosen.
400 guests and 400 chairs would be 160,000 yes/no questions; this is about 18,000 small ones.
"""
from __future__ import annotations

import math
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Dict, List, Optional, Set, Tuple

from ..models import Event, Guest, Layout, LayoutObject, OptimizationRequest
from .changes import may_move
from .places import Places
from .rules import OwnRule, capacity_of, custom_rule_targets, family_key, guests_to_seat, host_families, kept_tables, needs_restroom, own_rules, separated_pairs, status_for

LEVEL = {"off": 0.0, "low": 0.4, "normal": 1.0, "high": 2.5}
MUST = 1_000_000  # leaving someone without a chair is never worth it
COUNTS = Dict[Tuple[int, int], int]  # (group, table) -> how many people


@dataclass
class Group:
    family: str
    accessible: bool
    child: bool
    elder: bool
    warm: bool
    walk: bool
    host: bool
    restroom: bool  # should have one close by
    entrance: bool  # the organizer asked for a place near it
    stage: bool
    own: Tuple[Tuple[int, int], ...]  # (number of an own rule, which of its two sides these people are on)
    keep: int  # what it costs to move one of them to another table
    members: List[str]
    only_table: int = -1  # the holder of a reserved chair sits at that table


@dataclass
class Problem:
    guests: Dict[str, Guest]
    tables: List[LayoutObject]
    cap: List[int]
    acc: List[int]
    places: Places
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
    loose: Dict[str, float] = field(default_factory=dict)  # guests who were changed since the last plan, and their families
    own: List[OwnRule] = field(default_factory=list)
    kept: Dict[int, Set[int]] = field(default_factory=dict)  # table -> the own rules that keep it for somebody
    custom_near: Dict[int, List[Tuple[str, int]]] = field(default_factory=dict)  # group -> [(place, weight)]
    custom_avoid: Dict[int, Set[int]] = field(default_factory=dict)  # group -> table indices to avoid
    custom_keep_tables: Dict[int, Set[int]] = field(default_factory=dict)  # table -> group indices allowed
    comfort: List[List[int]] = field(default_factory=list)  # [group][table] -> cost of one person sitting there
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
            total += sum(at(c, t) * self.comfort[c][t] for t in T)
            for t, was in self.was_at(c).items():
                total += g.keep * (was - min(was, at(c, t)))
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
        for i, r in enumerate(self.own):
            if r.rule.kind == "together" and (sides := self.sides(i)):
                total += w["together"] * (not any(all(any(at(c, t) for c in side) for side in sides) for t in T))
        for a, b in self.friends:
            total += w["friends"] * (1 - sum(min(at(a, t), at(b, t)) for t in T))
        return total

    def sides(self, i: int) -> Optional[Tuple[List[int], List[int]]]:
        """The groups on each side of one of the organizer's own rules. None when one side is empty."""
        a, b = ([c for c, g in enumerate(self.groups) if (i, side) in g.own] for side in (0, 1))
        return (a, b) if a and b else None

    def may_sit(self, c: int, t: int) -> bool:
        """Is this table free for them, or kept for somebody else?"""
        g = self.groups[c]
        if g.only_table >= 0:
            return g.only_table == t
        if c in self.custom_avoid and t in self.custom_avoid[c]:
            return False
        if t in self.custom_keep_tables and c not in self.custom_keep_tables[t]:
            return False
        return t not in self.kept or any((i, 0) in g.own for i in self.kept[t])

    def seat_cost(self, g: Group, t: int) -> int:
        """What it costs to put one person of this group at this table (rules 6, 11, 13 to 17 and 19)."""
        w, at, cost = self.weight, self.places, 0.0
        if g.warm and not at.warm[t]:
            cost += w["warm"]
        if g.accessible:  # the entrance comes before everything else
            cost += (0 if at.near_door[t] else w["wheel"]) + 2 * at.walk[t]
        elif g.elder:
            cost += w["place"] * (at.ease(t) / 2 + 5 * (not at.easy(t)))  # half for the distance, half for being in the area at all
        elif g.walk:
            cost += w["place"] * (at.walk[t] / 2 + 5 * (not at.near_door[t]))
        if g.host and not g.accessible and at.has_stage:
            cost += w["host"] * (at.front[t] / 2 + 5 * (not at.near_stage[t]))
        if restroom := at.restroom(t, g.accessible):
            if g.restroom and w["restroom"] > 0:
                cost += (0 if restroom[2] else w["restroom"]) + 2 * restroom[0]
            elif g.elder and w["place"] > 0:  # for other seniors it only decides between places that are equally good
                cost += w["place"] * restroom[0] / 8
        for wanted, place in ((g.entrance, "entrance"), (g.stage, "stage")):
            if wanted and (near := at.near(place, t, g.accessible)):
                cost += (0 if near[2] else w["wish"]) + near[0]
        for i, side in g.own:
            if self.own[i].rule.kind == "near" and (near := at.near(self.own[i].rule.place or "", t, g.accessible)):
                cost += w["own"] * (near[0] / 2 + 5 * (not near[2]))
        theirs = [table for table, keepers in self.kept.items() if any((i, 0) in g.own for i in keepers)]
        if theirs and t not in theirs:
            cost += w["kept"]
        if g.elder or g.accessible:
            cost += w["calm"] * at.busy_share[t]
        if g.child:
            cost += w["child"] * at.unsafe_share[t]
        return round(cost)

    def was_at(self, c: int) -> Dict[int, int]:
        out: Dict[int, int] = defaultdict(int)
        if self.groups[c].keep:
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
    places = Places(layout)
    tables = places.tables
    hosts = host_families(guests)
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

    pairs = separated_pairs(people.values())
    friend_pairs = {
        tuple(sorted((g.guestId, o))) for g in people.values() for o in g.preferredCompanionIds if o in people and o != g.guestId
    } - pairs
    alone = {x for p in pairs | friend_pairs for x in p} | set(pinned)
    active_custom = [r for r in event.customRules if r.enabled]
    custom_targets = [(r, custom_rule_targets(r, people.values())) for r in active_custom]
    for r, tgts in custom_targets:
        if r.action in ("apart_from_guest", "near_stage", "near_entrance", "near_restroom", "reserve_table", "avoid_area"):
            alone.update(tgts)
            if r.action == "apart_from_guest" and r.actionTargetId in people:
                alone.add(r.actionTargetId)

    before = {g: s for s, g in layout.assignments.items() if g in people and s in table_of_seat} if req.preserveExisting else {}
    p = req.priorities or event.priorities
    move = round(150 * LEVEL[p.keepSeats])
    loose = may_move(layout, guests, event) if before else {}

    own = own_rules(event, guests)
    kept = {places.index[oid]: {own.index(r) for r in keepers} for oid, keepers in kept_tables(own, layout).items()} if p.reserveDesignatedAreas else {}

    buckets: Dict[tuple, List[str]] = defaultdict(list)
    for g in people.values():
        c, elder = g.comfortPreferences, g.ageCategory == "elderly"
        key = (
            family_key(g),
            g.requiresAccessibleSeat and g.guestId not in pinned,
            g.ageCategory == "child",
            elder,
            (elder and p.elderlyWarmAreas) or c.preferSheltered or c.preferNearIndoor,
            (elder and p.prioritiseElderlyComfort) or c.preferShortWalk,
            p.prioritiseVip and (family_key(g) in hosts),
            needs_restroom(g) if (p.accessibleNearFacilities or not g.requiresAccessibleSeat) else False,
            c.preferNearEntrance,
            c.preferNearStage,
            tuple((i, side) for i, r in enumerate(own) for side, names in enumerate((r.who, r.other)) if g.guestId in names),
            round(move * loose.get(g.guestId, 1)) if g.guestId in before else 0,
            g.guestId if g.guestId in alone else "",
        )
        buckets[key].append(g.guestId)
    groups = [Group(*key[:-1], members=m, only_table=table_of_seat[pinned[key[-1]]] if key[-1] in pinned else -1) for key, m in buckets.items()]
    group_of = {gid: c for c, g in enumerate(groups) for gid in g.members}
    families: Dict[str, List[int]] = defaultdict(list)
    for c, g in enumerate(groups):
        families[g.family].append(c)

    # Strongest first, in the order of docs/hall-seating-rules.pdf
    weight = {
        "wheel": 2000,                                            # a wheelchair user far from the entrance
        "alone": 400,                                             # child without an adult, wheelchair user without help
        # between these two comes Group.keep: 150 to move someone who already has a seat
        "split": round(100 * LEVEL[p.familyTogether]) if p.respectExplicitFamilyGroups else 0,
        "restroom": 90 if p.accessibleNearFacilities else 0,     # far from a restroom; just less than splitting the family
        "together": 80,                                           # two families the organizer wants at one table
        "wish": 45,                                               # far from the stage or entrance somebody asked for; two such wishes do not split a family
        "friends": 40,
        "kept": 15,                                               # not at the table that is kept for them
        "own": 2,                                                 # times 0 to 10, like the two below: a group the organizer wants in one part of the hall
        "place": round(2 * LEVEL[p.shortWalk]) if p.prioritiseElderlyComfort else 0,
        "host": round(2 * LEVEL[p.hostsNearStage]) if p.prioritiseVip else 0,
        "calm": round(18 * LEVEL[p.shortWalk]) if p.prioritiseElderlyComfort else 0,
        "warm": round(12 * LEVEL[p.warmSeats]) if p.elderlyWarmAreas else 0,
        "child": 8,
        "balance": 2,
    }
    average = math.ceil(len(people) / max(1, len(tables)))
    problem = Problem(
        guests=people, tables=tables, cap=cap, acc=acc, places=places,
        groups=groups, families=dict(families),
        foes={tuple(sorted((group_of[a], group_of[b]))) for a, b in pairs},  # type: ignore[misc]
        friends={tuple(sorted((group_of[a], group_of[b]))) for a, b in friend_pairs},  # type: ignore[misc]
        pinned=pinned, blocked=blocked, before=before, table_before={g: table_of_seat[s] for g, s in before.items()},
        weight=weight, loose=loose, own=own, kept=kept, target=max(average, math.ceil(0.7 * max(cap, default=1))),
    )
    # Apply interpretable enabled custom organiser rules
    prio_w = {"must": 120, "high": 24, "normal": 10, "low": 4}
    for r, tgts in custom_targets:
        if r.action == "apart_from_guest" and r.actionTargetId in group_of:
            other_c = group_of[r.actionTargetId]
            for gid in tgts:
                if gid in group_of and group_of[gid] != other_c:
                    a, b = sorted((group_of[gid], other_c))
                    problem.foes.add((a, b))
        elif r.action == "reserve_table" and r.actionTargetId in places.index and p.reserveDesignatedAreas:
            t_idx = places.index[r.actionTargetId]
            allowed_cs = {group_of[gid] for gid in tgts if gid in group_of}
            if allowed_cs:
                problem.custom_keep_tables.setdefault(t_idx, set()).update(allowed_cs)
        elif r.action == "avoid_area" and r.actionTargetId in places.index and p.avoidRestrictedAreas:
            t_idx = places.index[r.actionTargetId]
            for gid in tgts:
                if gid in group_of:
                    problem.custom_avoid.setdefault(group_of[gid], set()).add(t_idx)
        elif r.action in ("near_stage", "near_entrance", "near_restroom"):
            place = r.action.removeprefix("near_")
            for gid in tgts:
                if gid in group_of:
                    problem.custom_near.setdefault(group_of[gid], []).append((place, prio_w.get(r.priority, 10)))

    def custom_cost(c: int, t: int) -> int:
        base = problem.seat_cost(groups[c], t)
        for place, pw in problem.custom_near.get(c, ()):
            if near := places.near(place, t, groups[c].accessible):
                base += round(pw * (near[0] / 2 + 5 * (not near[2])))
        return base

    problem.comfort = [[custom_cost(c, t) for t in range(len(tables))] for c in range(len(groups))]
    for a, b in problem.foes:
        problem.foes_of[a].add(b)
        problem.foes_of[b].add(a)
    for i, r in enumerate(own):
        if r.rule.kind == "apart" and (sides := problem.sides(i)):
            for a in sides[0]:
                problem.foes_of[a].update(sides[1])
            for b in sides[1]:
                problem.foes_of[b].update(sides[0])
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
        return room[t] > 0 and (not g.accessible or aroom[t] > 0) and p.may_sit(c, t) and not (p.foes_of[c] & here[t])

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
            if t is not None and left[c] and allowed(c, t) and p.loose.get(gid) != 0:  # whoever was changed is placed afresh, with their family
                add(c, t, 1)
                left[c] -= 1

    def fits(need: Dict[int, int], t: int) -> bool:
        return (
            sum(need.values()) <= room[t]
            and sum(k for c, k in need.items() if p.groups[c].accessible) <= aroom[t]
            and not any(p.foes_of[c] & (here[t] | need.keys()) for c in need)
            and all(p.may_sit(c, t) for c in need)
        )

    partners: Dict[int, Set[int]] = defaultdict(set)  # families who should share a table
    for i, r in enumerate(p.own):
        if r.rule.kind == "together" and (sides := p.sides(i)):
            for side, others in (sides, sides[::-1]):
                for c in side:
                    partners[c].update(others)

    def rank(need: Dict[int, int], t: int, members: List[int]) -> tuple:
        with_family = any(c in here[t] for c in members)
        comfort = sum(k * p.comfort[c][t] for c, k in need.items())
        if any(partners[c] & here[t] for c in need):
            comfort -= p.weight["together"]
        wastes_access = aroom[t] > 0 and not any(p.groups[c].accessible for c in need)
        return (not with_family, comfort, wastes_access, room[t])

    def urgency(members: List[int]) -> tuple:
        mine = [p.groups[c] for c in members]
        return (not any(g.accessible for g in mine), not any(g.restroom for g in mine), not any(g.own for g in mine), not any(g.host for g in mine), not any(g.elder for g in mine), -sum(left[c] for c in members))

    def next_at(t: int, members: List[int], need: Dict[int, int]) -> Optional[int]:
        """Who of a divided family joins those already at this table: someone to help, then those who need care.
        The other adults come last, so that some are left for the next table."""
        mine = [p.groups[c] for c in members if c in here[t]]
        adult, wheel = any(not g.child for g in mine), any(g.accessible for g in mine)
        helper = any(not g.child and not g.accessible for g in mine)

        def turn(c: int) -> int:
            g = p.groups[c]
            if not g.child and not g.accessible:
                return 0 if not adult or (wheel and not helper) else 3
            return 1 if g.accessible else 2

        return min((c for c in need if need[c] and allowed(c, t)), key=lambda c: (turn(c), not p.groups[c].restroom), default=None)

    for members in sorted(p.families.values(), key=urgency):
        need = {c: left[c] for c in members if left[c]}
        while need:
            good = [t for t in T if fits(need, t)]
            if good:
                t = min(good, key=lambda t: rank(need, t, members))
                for c, k in need.items():
                    add(c, t, k)
                break
            # No table takes all of them. Send as many as possible together, an adult with each part, weighing a better place
            # against splitting the family into smaller parts.
            people = sum(need.values())
            price = lambda c, t: p.comfort[c][t] + 2 * p.weight["split"] / min(room[t], people)  # noqa: E731
            order = sorted(need, key=lambda c: (not p.groups[c].accessible, not p.groups[c].restroom, p.groups[c].child))
            first = next(((c, min((t for t in T if allowed(c, t)), key=lambda t: (price(c, t), room[t]))) for c in order if any(allowed(c, t) for t in T)), None)
            if first is None:
                break  # truly no space; reported to the organizer
            c, t = first
            while c is not None:
                add(c, t, 1)
                need[c] -= 1
                c = next_at(t, members, need)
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
    held = p.blocked | set(chairs)
    for t, names in at_table.items():
        arrange(p, t, [n for n in names if n not in p.pinned], held, chairs)
    return chairs


def arrange(p: Problem, t: int, names: List[str], held: Set[str], chairs: Dict[str, str]) -> None:
    """Picks the chair each person at one table gets: carers beside the people they help, families side by
    side, and the calm chairs for seniors and children. People who already sat here keep their chair."""
    seats = {s.seatId: s for s in p.places.tables[t].seats}
    near = p.places.neighbours()
    free = [s for s in seats if s not in held]
    needs = lambda g: p.guests[g].requiresAccessibleSeat  # noqa: E731

    sits: Dict[str, str] = {}  # seat -> guest, for this table
    later = []
    for gid in sorted(names, key=lambda g: (not needs(g), family_key(p.guests[g]), p.guests[g].ageCategory == "child")):
        old = p.before.get(gid)
        if old in free and old not in sits and (seats[old].isAccessible or not needs(gid)):
            sits[old] = gid
        else:
            later.append(gid)
    for gid in later:
        options = [s for s in free if s not in sits and (seats[s].isAccessible or not needs(gid))]
        if not options:  # someone who does not need it keeps a wheelchair-friendly chair: they change places
            taken = next(s for s in free if seats[s].isAccessible and not needs(sits[s]))
            sits[next(s for s in free if s not in sits)] = sits[taken]
            sits[taken] = gid
        else:
            sits[min(options, key=lambda s: seats[s].isAccessible and not needs(gid))] = gid

    fixed = {s: g for s, g in chairs.items() if s in seats}  # reserved chairs at this table
    family: Dict[str, List[str]] = defaultdict(list)
    for g in [*sits.values(), *fixed.values()]:
        family[family_key(p.guests[g])].append(g)

    def cost() -> int:
        total, here = 0, {**sits, **fixed}
        for s, gid in sits.items():
            g = p.guests[gid]
            total += 9 * (p.table_before.get(gid) == t and p.before[gid] != s) + 3 * (seats[s].isAccessible and not needs(gid))
            if s in p.places.unsafe:
                total += 6 if g.ageCategory == "child" or (g.ageCategory == "elderly" and s in p.places.busy) else 0
            kin = family[family_key(g)]
            if len(kin) == 1:
                continue
            beside = {here[n] for n in near[s] if n in here}
            total += 4 * (not any(k in beside for k in kin))
            if g.ageCategory == "child" or needs(gid):
                carers = [k for k in kin if k != gid and p.guests[k].ageCategory != "child" and not needs(k)]
                total += 7 * bool(carers and not any(k in beside for k in carers))
        return total

    best = cost()
    for _ in range(6 if len(free) <= 20 else 2):  # swap pairs of chairs for as long as it helps
        before = best
        for i, a in enumerate(free):
            for b in free[i + 1:]:
                x, y = sits.get(a), sits.get(b)
                if best == 0 or x == y or (x and needs(x) and not seats[b].isAccessible) or (y and needs(y) and not seats[a].isAccessible):
                    continue
                _put(sits, a, y), _put(sits, b, x)
                now = cost()
                if now < best:
                    best = now
                else:
                    _put(sits, a, x), _put(sits, b, y)
        # Swapping two people cannot mend every circle: also let one person squeeze in elsewhere, the others moving up
        ring = [s for s in free if s not in sits or not needs(sits[s])]
        for i in range(len(ring) if best and len(ring) <= 20 else 0):
            for j in range(len(ring)):
                if best == 0 or i == j:
                    continue
                was = [sits.get(s) for s in ring]
                row = was[:]
                row.insert(j, row.pop(i))
                for s, gid in zip(ring, row):
                    _put(sits, s, gid)
                now = cost()
                if now < best:
                    best = now
                else:
                    for s, gid in zip(ring, was):
                        _put(sits, s, gid)
        if best == before:
            break
    chairs.update(sits)


def _put(sits: Dict[str, str], seat: str, guest: Optional[str]) -> None:
    if guest is None:
        sits.pop(seat, None)
    else:
        sits[seat] = guest
