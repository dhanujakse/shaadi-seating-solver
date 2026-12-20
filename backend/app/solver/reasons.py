"""Says why each guest sits where they do, and checks the whole room against the hall rules.

The reasons come from where the guest really sits now, not from what the planner intended. So they stay
true after the organizer moves people by hand, and they also say when a place is not a good one.
Rule numbers are those of docs/hall-seating-rules.pdf.
"""
from __future__ import annotations

from collections import defaultdict
from dataclasses import dataclass
from typing import Dict, List, Optional

from ..models import Event, Guest, Layout, Reason, RuleMiss, RuleResult, WhyHere
from .places import Places
from .rules import family_key, host_families, kept_tables, needs_restroom, own_rules, separated_pairs, status_for

RULES = {  # shown after "12 of 12"
    2: "guests who need a wheelchair-friendly chair have one",
    3: "pairs who must be kept apart are at different tables",
    6: "wheelchair users sit near the entrance",
    7: "wheelchair users have family at their table to help",
    8: "children sit with an adult from their family",
    10: "families sit together at one table",
    11: "wheelchair users and guests who need it sit near a restroom",
    12: "pairs who asked to sit together do",
    13: "seniors and guests who need a short walk sit near the entrance or the stage",
    14: "close family and VIP guests sit near the stage",
    15: "seniors sit away from the busy spots",
    16: "guests who need a warm seat have one",
    17: "children sit away from doors, food counters and heaters",
    19: "places and tables you asked for yourself are given",
}


@dataclass
class Finding:
    rule: int
    ok: bool
    text: str
    because: str = ""  # finishes the sentence "... sits here because"
    key: str = ""      # findings with the same key are one case, such as one family


class Room:
    def __init__(self, layout: Layout, guests: List[Guest], event: Event):
        self.places, self.event = Places(layout), event
        self.people = {g.guestId: g for g in guests}
        seat = {s.seatId: (t, s) for t, o in enumerate(self.places.tables) for s in o.seats}
        self.seat = {gid: seat[s] for s, gid in layout.assignments.items() if s in seat and gid in self.people}
        self.in_seat = {s.seatId: gid for gid, (_, s) in self.seat.items()}
        self.hosts = host_families(guests)
        self.foes: Dict[str, List[str]] = defaultdict(list)
        for a, b in separated_pairs(guests, event):
            self.foes[a].append(b)
            self.foes[b].append(a)
        self.own = own_rules(event, guests)
        self.kept = kept_tables(self.own, layout)
        self.family: Dict[str, List[Guest]] = defaultdict(list)
        for gid in self.seat:
            self.family[family_key(self.people[gid])].append(self.people[gid])

    def label(self, gid: str) -> str:
        return self.places.tables[self.seat[gid][0]].label

    def findings(self, g: Guest) -> List[Finding]:
        """Every rule that says something about this seated guest, strongest first."""
        at, (t, seat) = self.places, self.seat[g.guestId]
        table, tables = at.tables[t].label, len(at.tables)
        kin = [k for k in self.family[family_key(g)] if k.guestId != g.guestId]
        here = [k for k in kin if self.seat[k.guestId][0] == t]
        carers = [k for k in kin if k.ageCategory != "child" and not k.requiresAccessibleSeat]
        beside = {self.in_seat.get(s) for s in at.beside(seat.seatId)}
        elder, child, host = g.ageCategory == "elderly", g.ageCategory == "child", family_key(g) in self.hosts
        out: List[Finding] = []
        add = lambda *a, **kw: out.append(Finding(*a, **kw))  # noqa: E731

        def closest(rank: int, what: str) -> str:
            return f"No table is closer to the {what} than {table}" if rank == 1 else f"{table} is number {rank} of {tables} in distance from the {what}"

        if seat.reservedForGuestId == g.guestId:
            add(4, True, "You reserved this chair.", "you reserved this chair")
        if g.requiresAccessibleSeat:
            add(2, seat.isAccessible, "The chair is wheelchair-friendly." if seat.isAccessible else "This chair is not wheelchair-friendly.",
                "the chair is wheelchair-friendly")
            near = at.near_door[t]
            add(6, near, f"{closest(at.door_rank[t], 'entrance')}, so there is {'little distance to cover' if near else 'a long way to go'}.",
                "it is close to the entrance")
            if carers:
                helper = next((k for k in carers if k.guestId in beside), None) or next((k for k in carers if k in here), None)
                where = "in the next chair" if helper and helper.guestId in beside else "at the same table"
                add(7, bool(helper), f"{helper.name} is {where} and can help." if helper else "No adult from the family is at this table to help.",
                    f"{helper.name} is there to help" if helper else "")
        if child and carers:
            adult = next((k for k in carers if k.guestId in beside), None) or next((k for k in carers if k in here), None)
            where = "in the next chair" if adult and adult.guestId in beside else "at the same table"
            add(8, bool(adult), f"{adult.name} from the family is {where}." if adult else "No adult from the family is at this table.",
                f"{adult.name} from the family is {'in the next chair' if adult.guestId in beside else 'at the table'}" if adult else "")
        if not g.requiresAccessibleSeat and (elder or g.comfortPreferences.preferShortWalk):
            if at.near_stage[t] and (elder and (host or not at.near_door[t])):
                add(13, True, f"{closest(at.stage_rank[t], 'stage')}: a good view, and easy to bless the couple.", "it is close to the couple on the stage")
            elif at.near_door[t]:
                add(13, True, f"{closest(at.door_rank[t], 'entrance')}, so it is a short walk.", "it is a short walk from the entrance")
            else:
                add(13, False, f"{closest(at.door_rank[t], 'entrance')}. That is a longer walk than we would like.")
        if needs_restroom(g) and (restroom := at.restroom(t, g.requiresAccessibleSeat)):
            _, rank, near = restroom
            kind = "wheelchair-friendly restroom" if g.requiresAccessibleSeat else "restroom"
            add(11, near, f"{closest(rank, kind)}{', so it can be reached quickly' if near else '. That is a long way in a hurry'}.", f"a {kind} is close by")
        if host and at.has_stage and not g.requiresAccessibleSeat:
            near = at.near_stage[t]
            who = "VIP guests" if g.category.strip().lower() == "vip" and not any(k.isCloseFamily for k in [g, *kin]) else "Close family of the couple"
            add(14, near, f"{who} should be near the stage. {closest(at.stage_rank[t], 'stage')}.", f"{who[0].lower() if who[0] == 'C' else who[0]}{who[1:]} sit near the stage")
        if elder and at.has_rush:
            calm = seat.seatId not in at.busy
            add(15, calm, "The chair is away from doors and the food queue." if calm else "People rush past this chair. One further from the doors or the food would be calmer.", "it is away from the rush")
        if elder or g.comfortPreferences.preferSheltered or g.comfortPreferences.preferNearIndoor:
            add(16, at.warm[t], "The table is indoors, covered or heated." if at.warm[t] else "The table is in the open and can get cold.", "it is warm")
        if child and at.has_rush:
            safe = seat.seatId not in at.unsafe
            add(17, safe, "No door, food counter or heater is right beside this chair." if safe else "This chair is right beside a door, food counter or heater.")
        if kin:
            away = [k for k in kin if k not in here]
            if away:
                text = "Part of the family is elsewhere: " + ", ".join(f"{k.name} ({self.label(k.guestId)})" for k in away[:4]) + ("…" if len(away) > 4 else "") + "."
            else:
                text = f"The whole family is here: {', '.join(k.name for k in kin[:6])}{'…' if len(kin) > 6 else ''}."
            add(10, not away, text, "the family sits together here", key=family_key(g))
        wishes = g.comfortPreferences
        for wanted, place in ((wishes.preferNearStage, "stage"), (wishes.preferNearEntrance, "entrance")):
            if wanted and (found := at.near(place, t, g.requiresAccessibleSeat)):
                add(19, found[2], f"You asked for a place near the {place}. {closest(found[1], place)}.", f"you asked for a place near the {place}", key=f"{g.guestId}~{place}")
        out += self.own_findings(g, t)
        for other in sorted(set(g.preferredCompanionIds) & set(self.seat)):
            same = self.seat[other][0] == t
            add(12, same, f"{self.people[other].name} was asked for as company and is {'here too' if same else 'at ' + self.label(other)}.",
                f"{self.people[other].name} is here too", key="~".join(sorted((g.guestId, other))))
        for other in self.foes.get(g.guestId, []):
            if other in self.seat:
                apart = self.seat[other][0] != t
                add(3, apart, f"{self.people[other].name} is {'at ' + self.label(other) if apart else 'at this table'}. You asked to keep them apart.",
                    key="~".join(sorted((g.guestId, other))))
        return out


    def own_findings(self, g: Guest, t: int) -> List[Finding]:
        """What the organizer's own rules say about this guest at table t."""
        out, at, gid = [], self.places, g.guestId
        table = at.tables[t]
        with_table = [r for r in self.own if r.rule.kind == "table" and r.rule.tableId in self.kept and gid in r.who]
        if with_table:
            mine = [at.index[r.rule.tableId] for r in with_table if r.rule.tableId in at.index]
            labels = " and ".join(at.tables[k].label for k in mine)
            out.append(Finding(19, t in mine, f"{labels} {'is' if len(mine) == 1 else 'are'} kept for {with_table[0].name}{'' if t in mine else ', but there was no space there for the whole family'}.",
                               f"{labels} is kept for {with_table[0].name}", key=f"{gid}~table"))
        for r in self.own:
            key = f"{gid}~{r.rule.ruleId}"
            if r.rule.kind == "near" and gid in r.who and (found := at.near(r.rule.place or "", t, g.requiresAccessibleSeat)):
                where = "a restroom" if r.rule.place == "restroom" else f"the {r.rule.place}"
                out.append(Finding(19, found[2], f"You asked for {r.name} to sit near {where}. {table.label} is number {found[1]} of {len(at.tables)} in distance from it.", f"you asked for {r.name} to sit near {where}", key=key))
            elif r.rule.kind == "apart" and gid in r.who | r.other:
                they, name = (r.other, r.other_name) if gid in r.who else (r.who, r.name)
                here = [o for o in they if o in self.seat and self.seat[o][0] == t]
                out.append(Finding(19, not here, f"You asked to keep {r.name} and {r.other_name} at different tables. {name if here else 'Nobody from ' + name} {'is also' if here else 'is'} here.", key=key))
            elif r.rule.kind == "together" and gid in r.who | r.other:
                they, name = (r.other, r.other_name) if gid in r.who else (r.who, r.name)
                tables = {self.seat[o][0] for o in they if o in self.seat}
                if tables:
                    out.append(Finding(19, t in tables, f"You asked for {r.name} and {r.other_name} to share a table. {name} {'is here too' if t in tables else 'is at ' + at.tables[min(tables)].label}.", f"{name} is here too", key=r.rule.ruleId))
        return out


def why(layout: Layout, guests: List[Guest], event: Event, guest: Guest) -> WhyHere:
    room = Room(layout, guests, event)
    if guest.guestId not in room.seat:
        status = status_for(guest, event.eventId)
        text = "is not coming to this event." if status == "declined" else "has no chair yet." if status == "confirmed" or event.seatUnconfirmed else "has not replied yet, so no chair is kept."
        return WhyHere(guestId=guest.guestId, seated=False, summary=f"{guest.name} {text}")
    found = room.findings(guest)
    parts = [f.because for f in found if f.ok and f.because][:3]
    if parts:
        text = f"{guest.name} sits here because " + (", ".join(parts[:-1]) + " and " + parts[-1] if len(parts) > 1 else parts[0]) + "."
    elif found and not all(f.ok for f in found):
        text = f"This is not the best place for {guest.name}."
    else:
        text = f"{guest.name} has no special needs, so any free chair is fine."
    return WhyHere(guestId=guest.guestId, seated=True, summary=text, reasons=[Reason(rule=f.rule, ok=f.ok, text=f.text) for f in found])


def rule_check(layout: Layout, guests: List[Guest], event: Event) -> List[RuleResult]:
    """How many guests each rule applies to, how many it is met for, and who is left."""
    room = Room(layout, guests, event)
    cases: Dict[int, Dict[str, Optional[RuleMiss]]] = defaultdict(dict)
    for gid in room.seat:
        g = room.people[gid]
        for f in room.findings(g):
            if f.rule in RULES:
                cases[f.rule].setdefault(f.key or gid, None if f.ok else RuleMiss(guestId=gid, name=g.name, table=room.label(gid), text=f.text))
    return [
        RuleResult(rule=r, text=RULES[r], total=len(cases[r]), met=sum(m is None for m in cases[r].values()), missed=[m for m in cases[r].values() if m])
        for r in sorted(cases)
    ]
