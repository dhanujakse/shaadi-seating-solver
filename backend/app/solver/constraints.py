"""Everything that decides where people sit, as one list.

`collect` gathers the requirements from where they are kept: the guests (added by hand, from a list, through the QR code
or a personal link), the organizer's rules, the general preferences and the room. `cases` says whether a requirement is
met by a set of seats, and `review` finds mandatory requirements that exclude each other. Nothing here knows the
optimizer, so a fault in the optimizer cannot hide itself.
"""
from __future__ import annotations

import hashlib
from collections import Counter, defaultdict
from dataclasses import dataclass
from typing import Any, Dict, FrozenSet, Iterable, List, Optional, Set

from ..models import WISH_FIELDS, Constraint, ConstraintConflict, ConstraintReview, Event, Guest, Layout, Party
from .places import Places
from .rules import capacity_of, custom_rule_targets, family_key, host_families, own_rules, status_for

PRIORITY = {"high": "HIGH", "normal": "MEDIUM", "medium": "MEDIUM", "low": "LOW"}
RANK = {"must": 4, "high": 3, "medium": 2, "low": 1}
PLACE = {"stage": "the stage", "entrance": "the entrance", "restroom": "a restroom"}
WISH = {  # what a guest can ask for -> category, place, words
    "nearStage": ("near", "stage", "near the stage"), "nearEntrance": ("near", "entrance", "near the entrance"),
    "nearRestroom": ("near", "restroom", "near a restroom"), "quiet": ("quiet", None, "at a quiet table"),
    "warm": ("warm", None, "at a warm table"), "shortWalk": ("easy_walk", None, "near the entrance or the stage"),
}
ACTION = {"near_stage": "nearStage", "near_entrance": "nearEntrance", "near_restroom": "nearRestroom", "quiet": "quiet", "warm": "warm"}
AREA = ("near", "easy_walk", "warm", "quiet", "at_table", "avoid_table")  # about the table one person sits at


def constraint_id(event_id: str, ref: str) -> str:
    """The same requirement always gets the same ID, so sending something twice can never make two of it."""
    return f"{event_id}-c{hashlib.sha256(ref.encode()).hexdigest()[:24]}"


def told_by(g: Guest, key: str) -> str:
    """Who told us about a wish. Replies from before this was written down could only be about these few things."""
    return g.origins.get(key) or ("qr" if g.partyId and key in ("warm", "shortWalk", "wheelchair") else "organizer")


def fingerprint(c: Constraint) -> str:
    """What the organizer has seen and confirmed. When any of it changes, they are asked again."""
    text = repr((c.category, c.type, c.priority, c.description, sorted(c.guestIds), sorted(c.otherIds), c.place, c.tableId))
    return hashlib.sha256(text.encode()).hexdigest()[:16]


def some(names: Iterable[str], most: int = 3) -> str:
    names = list(names)
    if len(names) > most:
        return f"{', '.join(names[:most])} and {len(names) - most} more"
    return f"{', '.join(names[:-1])} and {names[-1]}" if len(names) > 1 else "".join(names)


def collect(event: Event, guests: List[Guest], layout: Optional[Layout] = None, parties: Iterable[Party] = ()) -> List[Constraint]:
    """Every requirement for this event. Who has declined does not need anything."""
    here = [g for g in guests if status_for(g, event.eventId) != "declined"]
    people = {g.guestId: g for g in here}
    p = event.priorities
    out: Dict[str, Constraint] = {}

    def add(ref: str, source: str, category: str, text: str, level: str, chosen: bool = True, **kw: Any) -> None:
        hard = level == "must"
        out[ref] = Constraint(
            constraintId=constraint_id(event.eventId, ref), weddingId=event.weddingId, eventId=event.eventId, ref=ref, source=source,  # type: ignore[arg-type]
            category=category, description=text, type="HARD" if hard else "SOFT", priority=None if hard else PRIORITY[level],  # type: ignore[arg-type]
            priorityChosen=chosen, **{"verified": not (hard and source in ("qr", "reply")), **kw},
        )

    def strongest(*levels: Optional[str]) -> Optional[str]:
        return max((x for x in levels if x), key=RANK.__getitem__, default=None)

    add("venue:capacity", "venue", "capacity", "No table gets more guests than it has chairs.", "must")
    add("venue:one-chair", "venue", "one_chair", "Every guest who is coming gets exactly one chair in this room.", "must")
    for o in layout.objects if layout else []:
        for s in o.seats:
            if s.reservedForGuestId in people:
                add(f"seat:{s.seatId}", "organizer", "reserved_chair", f"Chair {s.label} at {o.label} is reserved for {people[s.reservedForGuestId].name}.", "must",
                    guestIds=[s.reservedForGuestId], tableId=o.objectId)

    # ── what guests asked for, or the organizer wrote down for one guest ──────
    for g in here:
        gid = g.guestId

        def told(key: str, g: Guest = g) -> str:
            return told_by(g, key)

        if g.requiresAccessibleSeat:
            note = f" Note: {g.accessibilityNotes}" if g.accessibilityNotes else ""
            add(f"guest:{gid}:wheelchair", told("wheelchair"), "wheelchair_chair", f"{g.name} needs a wheelchair-friendly chair.{note}", "must", guestIds=[gid], verified=True)
        for key, (category, place, words) in WISH.items():
            if not getattr(g.comfortPreferences, WISH_FIELDS[key]):
                continue
            if g.ageCategory == "elderly" and key in ("warm", "shortWalk") and key not in g.importance and key not in g.origins:
                continue  # every senior has these two from the general preferences
            level = g.importance.get(key)
            add(f"guest:{gid}:{key}", told(key), category, f"{g.name} {'must' if level == 'must' else 'would like to'} sit {words}.",
                level or p.defaultWish, bool(level), guestIds=[gid], place=place)
        for other in g.preferredCompanionIds:
            if other in people and other != gid:
                a, b = sorted((gid, other))
                level = strongest(g.importance.get(f"with:{other}"), people[other].importance.get(f"with:{gid}"))
                add(f"pair:{a}~{b}:with", told(f"with:{other}"), "together", f"{people[a].name} and {people[b].name} {'must' if level == 'must' else 'would like to'} share a table.",
                    level or p.defaultWish, bool(level), guestIds=[a], otherIds=[b])
        for other in g.incompatibleGuestIds:
            if other in people and other != gid:
                a, b = sorted((gid, other))
                level = strongest(g.importance.get(f"apart:{other}"), people[other].importance.get(f"apart:{gid}")) or "must"
                add(f"pair:{a}~{b}:apart", told(f"apart:{other}"), "apart", f"{people[a].name} and {people[b].name} {'must' if level == 'must' else 'should'} not share a table.",
                    level, guestIds=[a], otherIds=[b])
        for c in g.customConstraints:
            if c.eventId and c.eventId != event.eventId:
                continue
            ref, level, chosen = f"guest:{gid}:custom:{c.constraintId}", c.importance or p.defaultWish, bool(c.importance)
            text, source = f"{g.name}: {c.text}", told(f"custom:{c.constraintId}")
            if c.action in ACTION:
                category, place, _ = WISH[ACTION[c.action]]
                add(ref, source, category, text, level, chosen, guestIds=[gid], place=place)
            elif c.action in ("sit_at_table", "avoid_table"):
                add(ref, source, "at_table" if c.action == "sit_at_table" else "avoid_table", text, level, chosen, guestIds=[gid], tableId=c.targetId)
            elif c.action in ("with_guest", "apart_from_guest"):
                if c.targetId in people and c.targetId != gid:
                    add(ref, source, "together" if c.action == "with_guest" else "apart", text, level, chosen, guestIds=[gid], otherIds=[c.targetId])
            else:
                add(ref, source, "note", text, level, chosen, guestIds=[gid], applied=False, verified=c.resolved)
        answer = g.attendance.get(event.eventId)
        if answer and (answer.seatingNotes or "").strip():
            add(f"guest:{gid}:note", "reply", "note", f"{g.name} wrote: {(answer.seatingNotes or '').strip()}", p.defaultWish, False, guestIds=[gid], applied=False, verified=False)
    for party in parties:
        coming = [i for i in party.guestIds if i in people]
        if party.separationRequest and coming:
            add(f"party:{party.partyId}:apart", "qr", "note", f"{party.primaryGuest} would rather not sit with: {party.separationRequest}", p.defaultWish, False,
                guestIds=coming, familyGroupId=party.partyId, applied=False, verified=False)

    # ── families: only people who registered together, or whom the organizer put together ──
    families: Dict[str, List[Guest]] = defaultdict(list)
    for g in here:
        if g.familyGroupId:
            families[g.familyGroupId].append(g)
    for fid, members in families.items():
        level = strongest(*(g.importance.get("family") for g in members))
        wanted = p.respectExplicitFamilyGroups and p.familyTogether != "off"
        if len(members) > 1 and (wanted or level == "must"):
            name = members[0].familyGroupName or f"{members[0].name}'s family"
            add(f"family:{fid}", "qr" if any(g.partyId == fid for g in members) else "organizer", "family",
                f"{name} ({len(members)} people) {'must' if level == 'must' else 'would like to'} sit together at one table.", level or p.familyTogether, bool(level),
                guestIds=[g.guestId for g in members], familyGroupId=fid)

    # ── the organizer's own rules ─────────────────────────────────────────────
    labels = {o.objectId: o.label for o in layout.objects} if layout else {}
    for r in own_rules(event, here):
        who, rule = sorted(r.who), r.rule
        ref, level, chosen = f"rule:{rule.ruleId}", rule.importance or ("must" if rule.mandatory else p.defaultWish), bool(rule.importance) or rule.mandatory
        if rule.kind == "near" and who:
            add(ref, "organizer_rule", "near", f"{r.name} sit near {PLACE[rule.place or 'stage']}.", level, chosen, guestIds=who, place=rule.place)
        elif rule.kind == "table" and who:
            add(ref, "organizer_rule", "table_kept", f"{labels.get(rule.tableId or '', 'A table that was removed')} is kept for {r.name}.", level, chosen, guestIds=who, tableId=rule.tableId)
        elif rule.kind in ("apart", "together") and who and r.other:
            words = "share a table" if rule.kind == "together" else "never share a table"
            add(ref, "organizer_rule", rule.kind, f"{r.name} and {r.other_name} {words}.", level, chosen, guestIds=who, otherIds=sorted(r.other))
    for cr in event.customRules:
        who = sorted(custom_rule_targets(cr, here))
        switched_off = (cr.action == "reserve_table" and not p.reserveDesignatedAreas) or (cr.action == "avoid_area" and not p.avoidRestrictedAreas)
        if not cr.enabled or (switched_off and cr.priority != "must"):
            continue
        ref, text, level = f"custom:{cr.ruleId}", f"{cr.name}: {cr.description.rstrip('.')}.", "medium" if cr.priority == "normal" else cr.priority
        if cr.action == "custom":
            add(ref, "organizer_rule", "note", text, level, guestIds=who, applied=False, verified=False)
        elif cr.action in ACTION and who:
            category, place, _ = WISH[ACTION[cr.action]]
            add(ref, "organizer_rule", category, text, level, guestIds=who, place=place)
        elif cr.action in ("reserve_table", "avoid_area", "sit_at_table") and who:
            kind = {"reserve_table": "table_kept", "avoid_area": "avoid_table", "sit_at_table": "at_table"}[cr.action]
            add(ref, "organizer_rule", kind, text, level, guestIds=who, tableId=cr.actionTargetId or "")
        elif cr.action == "apart_from_guest" and cr.actionTargetId in people and set(who) - {cr.actionTargetId}:
            add(ref, "organizer_rule", "apart", text, level, guestIds=[i for i in who if i != cr.actionTargetId], otherIds=[cr.actionTargetId])

    # ── general preferences: each one only for the guests it is about ─────────
    def about(test: Any) -> List[str]:
        return [g.guestId for g in here if test(g)]

    hosts = host_families(here)
    adults = {family_key(g) for g in here if g.ageCategory != "child" and not g.requiresAccessibleSeat}
    overall = (
        ("children", True, "high", "care", None, "Children sit with an adult of their family.", about(lambda g: g.ageCategory == "child" and family_key(g) in adults)),
        ("helpers", True, "high", "care", None, "Wheelchair users have somebody of their family at the table to help.", about(lambda g: g.requiresAccessibleSeat and family_key(g) in adults)),
        ("wheelchair-entrance", True, "high", "near", "entrance", "Wheelchair users sit near the entrance.", about(lambda g: g.requiresAccessibleSeat)),
        ("wheelchair-restroom", p.accessibleNearFacilities, "normal", "near", "restroom", "Wheelchair users sit near a restroom they can use.", about(lambda g: g.requiresAccessibleSeat)),
        ("vip", p.prioritiseVip, p.hostsNearStage, "near", "stage", "VIP guests and close family sit near the stage.", about(lambda g: family_key(g) in hosts and not g.requiresAccessibleSeat)),
        ("elderly-walk", p.prioritiseElderlyComfort, p.shortWalk, "easy_walk", None, "Seniors sit near the entrance or the stage.", about(lambda g: g.ageCategory == "elderly" and not g.requiresAccessibleSeat)),
        ("elderly-warm", p.elderlyWarmAreas, p.warmSeats, "warm", None, "Seniors sit where it is warm.", about(lambda g: g.ageCategory == "elderly")),
    )
    for key, on, level, category, place, text, who in overall:
        if on and level != "off" and who:
            add(f"general:{key}", "global", category, text, level, guestIds=who, place=place)
    off = set(event.switchedOff)
    for c in out.values():
        if c.constraintId in off:
            c.active = False
        if c.constraintId in event.confirmed and event.confirmed[c.constraintId] == fingerprint(c):
            c.verified = True
    return [*out.values()]


# ── Is it met? ────────────────────────────────────────────────────────────────
def good_tables(c: Constraint, at: Places, wheelchair: bool = False) -> Optional[FrozenSet[int]]:
    """The tables where one person of this requirement is right. None: the organizer has not marked the place in the room,
    so it cannot be said. We never guess where it might be."""
    every = range(len(at.tables))
    if c.category == "near":
        marked = {"stage": at.has_stage, "entrance": at.has_door}.get(c.place or "", True)
        found = [at.near(c.place or "", t, wheelchair) for t in every] if marked else []
        return frozenset(t for t, f in enumerate(found) if f and f[2]) if any(found) else None
    if c.category == "easy_walk":
        return frozenset(t for t in every if (at.has_door and at.near_door[t]) or at.near_stage[t]) if at.has_door or at.has_stage else None
    if c.category == "warm":
        return frozenset(t for t in every if at.warm[t]) or None
    if c.category == "quiet":
        return frozenset(t for t in every if at.quiet[t]) if at.has_noise else None
    if c.category in ("at_table", "avoid_table", "table_kept"):
        if c.tableId not in at.index:
            return None
        mine = at.index[c.tableId]
        return frozenset([mine]) if c.category == "at_table" else frozenset(every) - {mine}
    return frozenset(every)


def welcome(cons: Iterable[Constraint], at: Places) -> Dict[int, Set[str]]:
    """Tables that are kept, and for whom. A chair reserved for one guest is stronger than a table kept for a group."""
    out: Dict[int, Set[str]] = defaultdict(set)
    for c in cons:
        if c.category == "table_kept" and c.active and c.tableId in at.index:
            out[at.index[c.tableId]].update(c.guestIds)
    for t in out:
        out[t].update(s.reservedForGuestId for s in at.tables[t].seats if s.reservedForGuestId)
    return out


class Seating:
    """Who sits where, ready to be asked about."""

    def __init__(self, layout: Layout, guests: List[Guest], cons: List[Constraint], chairs: Optional[Dict[str, str]] = None, places: Optional[Places] = None):
        self.places, self.people = places or Places(layout), {g.guestId: g for g in guests}
        self.chairs = layout.assignments if chairs is None else chairs
        seats = {s.seatId: (t, s) for t, o in enumerate(self.places.tables) for s in o.seats}
        self.at = {gid: seats[s] for s, gid in self.chairs.items() if s in seats and gid in self.people}
        self.table = {gid: t for gid, (t, _) in self.at.items()}
        self.family: Dict[str, List[str]] = defaultdict(list)
        for gid in self.at:
            self.family[family_key(self.people[gid])].append(gid)
        self.kept = {True: welcome((c for c in cons if c.hard), self.places), False: welcome(cons, self.places)}

    def names(self, who: Iterable[str]) -> str:
        return some(self.people[i].name for i in who)

    def label(self, t: int) -> str:
        return self.places.tables[t].label


@dataclass
class Case:
    """One guest, pair or family a requirement is about."""

    guests: List[str]
    ok: bool
    text: str = ""


def cases(c: Constraint, s: Seating) -> Optional[List[Case]]:
    """Every case of this requirement among seated guests. None when it cannot be judged."""
    who, others = [i for i in c.guestIds if i in s.table], [i for i in c.otherIds if i in s.table]
    if not c.applied:
        return None
    if c.category == "capacity":
        full = Counter(s.table.values())
        return [Case([], full[t] <= capacity_of(o), f"{o.label} has too many guests.") for t, o in enumerate(s.places.tables)]
    if c.category == "one_chair":
        twice = [g for g, n in Counter(s.chairs.values()).items() if n > 1]
        return [Case(twice, not twice, "Somebody has two chairs.")]
    if c.category == "wheelchair_chair":
        return [Case([i], s.at[i][1].isAccessible, f"{s.people[i].name} needs a wheelchair-friendly chair, but {s.at[i][1].label} is not one.") for i in who]
    if c.category == "reserved_chair":
        taken = [i for i, (_, seat) in s.at.items() if f"seat:{seat.seatId}" == c.ref and i not in c.guestIds]
        return [Case(taken, not taken, f"{s.names(taken)} sits there.")]
    if c.category == "care":
        out = []
        for i in who:
            carers = [k for k in s.family[family_key(s.people[i])] if s.people[k].ageCategory != "child" and not s.people[k].requiresAccessibleSeat]
            if carers:
                out.append(Case([i], any(s.table[k] == s.table[i] for k in carers), f"Nobody of the family is with {s.people[i].name} at {s.label(s.table[i])}."))
        return out
    if c.category == "family":
        tables = sorted({s.table[i] for i in who})
        return [Case(who, len(tables) == 1, f"They are at {some(s.label(t) for t in tables)}.")] if len(who) > 1 else []
    if c.category in ("together", "apart"):
        shared = {s.table[i] for i in who} & {s.table[i] for i in others}
        if not who or not others:
            return []
        if c.category == "together":
            return [Case([*who, *others], bool(shared), f"{s.names(who)} and {s.names(others)} are at different tables.")]
        few = [i for i in min(who, others, key=len) if s.table[i] in shared]
        return [Case(few, not shared, f"{s.names(few)} {'is' if len(few) == 1 else 'are'} with them at {some(s.label(t) for t in sorted(shared))}.")]
    if c.category == "table_kept":
        if c.tableId not in s.places.index:
            return None
        t = s.places.index[c.tableId]
        guests = [i for i, at in s.table.items() if at == t and i not in s.kept[c.hard].get(t, ())]
        return [Case(guests, not guests, f"{s.names(guests)} {'sits' if len(guests) == 1 else 'sit'} there.")]
    good = {w: good_tables(c, s.places, w) for w in {s.people[i].requiresAccessibleSeat for i in who}}
    known = [i for i in who if good[s.people[i].requiresAccessibleSeat] is not None]
    if who and not known:
        return None
    return [Case([i], s.table[i] in good[s.people[i].requiresAccessibleSeat], f"{s.people[i].name} sits at {s.label(s.table[i])}.") for i in known]  # type: ignore[operator]


# ── Can all mandatory ones be kept together? ──────────────────────────────────
def missing_place(c: Constraint, at: Places) -> str:
    """What the organizer still has to mark in the room before this can be judged."""
    if c.category in ("at_table", "avoid_table", "table_kept"):
        return "The table you chose is no longer in the room."
    if c.category == "near":
        if c.ref == "general:wheelchair-restroom":
            return "No wheelchair-friendly restroom is marked in the room."
        return f"{ {'stage': 'The stage is', 'entrance': 'The entrance is', 'restroom': 'A restroom is'}.get(c.place or '', 'The place is') } not marked in the room."
    return {
        "easy_walk": "Neither the entrance nor the stage is marked in the room.",
        "warm": "No table is marked as indoors, covered or heated.",
        "quiet": "No stage, door or food counter is marked, so we cannot tell which tables are quiet.",
    }.get(c.category, "This cannot be judged in this room.")


def review(cons: List[Constraint], layout: Layout, people: List[Guest]) -> ConstraintReview:
    """What can be said before any seats are given. `people` are the guests who will get a chair."""
    at, present = Places(layout), {g.guestId: g for g in people}
    active = [c for c in cons if c.active and (not c.guestIds or any(i in present for i in c.guestIds))]
    conflicts: List[ConstraintConflict] = []
    incomplete: Counter = Counter()

    def name(who: Iterable[str]) -> str:
        return some(present[i].name for i in who)

    def clash(code: str, message: str, about: Iterable[Constraint], who: Iterable[str], tables: Iterable[int] = (), hint: str = "") -> None:
        conflicts.append(ConstraintConflict(
            code=code, message=message, suggestion=hint, constraintIds=[c.constraintId for c in about][:40],
            guests=[present[i].name for i in who if i in present][:40], tables=[at.tables[t].label for t in tables][:40],
        ))

    every = frozenset(range(len(at.tables)))
    allowed: Dict[str, FrozenSet[int]] = {i: every for i in present}
    because: Dict[str, List[Constraint]] = defaultdict(list)
    hard = [c for c in active if c.hard and c.applied]
    kept = welcome(hard, at)
    reserved = {s.reservedForGuestId: t for t, o in enumerate(at.tables) for s in o.seats if s.reservedForGuestId in present}
    for i in present:
        closed = frozenset(t for t, who in kept.items() if i not in who)
        if closed:
            allowed[i] -= closed
            because[i] += [c for c in hard if c.category == "table_kept" and at.index.get(c.tableId or "") in closed]
        if i in reserved:
            allowed[i] = frozenset([reserved[i]])
            because[i] += [c for c in hard if c.category == "reserved_chair" and i in c.guestIds]
    for c in active if at.tables else []:
        if not c.applied or c.category not in (*AREA, "table_kept"):
            continue
        who = [i for i in c.guestIds if i in present]
        good = {w: good_tables(c, at, w) for w in {present[i].requiresAccessibleSeat for i in who}}
        if None in good.values():
            incomplete[missing_place(c, at)] += 1
            if c.hard and c.category != "table_kept":
                clash("PLACE_NOT_MARKED", f"{c.description} {missing_place(c, at)}", [c], who, hint="Mark it under “Change the room”, or make this a preference.")
        elif c.hard and c.category != "table_kept":
            for i in who:
                allowed[i] &= good[present[i].requiresAccessibleSeat]  # type: ignore[operator]
                because[i].append(c)

    # People who must share one table count as one block
    leader = {i: i for i in present}

    def find(i: str) -> str:
        while leader[i] != i:
            i = leader[i]
        return i

    glue = [c for c in hard if c.category == "family" or (c.category == "together" and len(c.guestIds) == len(c.otherIds) == 1)]
    for c in glue:
        who = [i for i in [*c.guestIds, *c.otherIds] if i in present]
        for i in who[1:]:
            leader[find(i)] = find(who[0])
    blocks: Dict[str, List[str]] = defaultdict(list)
    for i in present:
        blocks[find(i)].append(i)
    ties_of = lambda block: [k for k in glue if not {*block}.isdisjoint([*k.guestIds, *k.otherIds])]  # noqa: E731
    for c in hard:
        if c.category != "apart":
            continue
        pair = next(((i, o) for i in c.guestIds for o in c.otherIds if i in present and o in present and find(i) == find(o)), None)
        if pair:
            clash("TOGETHER_AND_APART", f"{name(pair)} must not share a table, but they must also sit together.", [c, *ties_of(blocks[find(pair[0])])], pair, hint="Remove one of the two, or make one a preference.")
    chairs = [{s.reservedForGuestId for s in o.seats if s.reservedForGuestId in present} for o in at.tables]
    for block in blocks.values() if at.tables else []:
        if len(block) == 1 and allowed[block[0]]:
            continue
        reasons = [*{c.constraintId: c for c in [*(c for i in block for c in because[i]), *ties_of(block)]}.values()]
        free = frozenset.intersection(*(allowed[i] for i in block))
        if not free:
            clash("NO_TABLE_LEFT", f"No table fits everything {name(block)} must have: {some((f'“{c.description}”' for c in reasons), 4)}.", reasons, block, hint="Make one of these a preference, or change the room.")
            continue
        space = {t: capacity_of(at.tables[t]) - len(chairs[t] - {*block}) for t in free}
        best = max(space, key=lambda t: space[t])
        if space[best] < len(block):
            clash("GROUP_TOO_LARGE", f"{name(block)} must sit at one table ({len(block)} people), but the largest table they can use, {at.tables[best].label}, has {space[best]} free {'chair' if space[best] == 1 else 'chairs'}.",
                  reasons, block, [best], "Use a larger table, or make this a preference so that they can sit at tables next to each other.")
    for area in {a for a in allowed.values() if a and a != every}:
        who = [i for i, a in allowed.items() if a and a <= area]
        space_there = sum(capacity_of(at.tables[t]) for t in area)
        if len(who) > space_there:
            reasons = [*{c.constraintId: c for i in who for c in because[i]}.values()]
            clash("TOO_MANY_FOR_AREA", f"{len(who)} guests must sit at {some((at.tables[t].label for t in sorted(area)), 4)}, but there are only {space_there} chairs there.", reasons, who, sorted(area),
                  "Add chairs there, or make it a preference for some of them.")
    return ConstraintReview(
        ready=not conflicts, conflicts=conflicts,
        incomplete=[f"{text} {n} {'requirement depends' if n == 1 else 'requirements depend'} on it." for text, n in incomplete.items()],
        needsReview=[c.description for c in active if not c.verified][:60],
        noPriority=sum(not c.priorityChosen and c.applied for c in active),
    )
