"""The seating rules. Every plan here is checked by code that is separate from the optimizer."""
import random

import pytest

from app.models import Attendance, Event, Guest, Layout, LayoutObject, OptimizationRequest
from app.solver.changes import seat_changes
from app.solver.engine import make_plan
from app.solver.places import Places
from app.solver.problem import build, starting_plan
from app.solver.reasons import rule_check, why
from app.solver.rules import check, guests_to_seat, plan_status, preflight
from app.templates import add_what_is_missing, build_room, mark_accessible

NOW = "2027-01-01T00:00:00+00:00"
EVENT = Event(eventId="w-e", weddingId="w", name="Dinner", date="2027-01-20", createdAt=NOW, updatedAt=NOW)


def person(n, family=None, status="confirmed", **kw):
    attendance = {"w-e": Attendance(attendingStatus=status)} if status else {}
    return Guest(guestId=f"g{n}", weddingId="w", name=f"Guest {n}", familyGroupId=family, attendance=attendance, createdAt=NOW, **kw)


def crowd(n, seed, start=0, sizes=(2, 3, 4, 4, 5, 5, 6)):
    rnd, out, f = random.Random(seed), [], 0
    while len(out) < n:
        f += 1
        for m in range(min(rnd.choice(sizes), n - len(out))):
            age = "elderly" if m == 0 and rnd.random() < 0.4 else "child" if m >= 2 and rnd.random() < 0.5 else "adult"
            out.append(person(start + len(out), f"f{start}-{f}", ageCategory=age, requiresAccessibleSeat=age == "elderly" and rnd.random() < 0.25))
    return out


def room(guests, template="round_table", per_table=10, **kw):
    objects, w, h = build_room(template, guests, per_table, **kw)
    return Layout(layoutId="l", eventId="w-e", weddingId="w", canvasWidth=w, canvasHeight=h, objects=objects, updatedAt=NOW)


def solve(layout, guests, seconds=3, event=EVENT, **kw):
    result = make_plan(event, layout, guests, OptimizationRequest(maxTimeSeconds=seconds, **kw), "r1")
    chairs = {a.seatId: a.guestId for a in result.assignments}
    assert len(set(chairs.values())) == len(chairs), "someone has two chairs"
    assert not [c for c in check(layout, guests, event, chairs) if c.severity == "hard"]
    return result, layout.model_copy(update={"assignments": chairs})


def tables(result):
    return {a.guestId: a.objectId for a in result.assignments}


def test_everyone_confirmed_is_seated_once_and_nobody_else():
    guests = [person(1), person(2), person(3, status="declined"), person(4, status=None)]
    result, _ = solve(room(8), guests)
    assert result.status == "OPTIMAL"
    assert set(tables(result)) == {"g1", "g2"}


def test_unconfirmed_guests_are_seated_only_when_the_organizer_asks():
    guests = [person(1), person(2, status=None), person(3, status="declined")]
    result, _ = solve(room(8), guests, event=EVENT.model_copy(update={"seatUnconfirmed": True}))
    assert set(tables(result)) == {"g1", "g2"}


def test_separated_guests_never_share_a_table_even_from_one_family():
    guests = crowd(20, 3)
    guests[0].incompatibleGuestIds = [guests[1].guestId]  # one direction is enough
    where = tables(solve(room(30), guests)[0])
    assert where[guests[0].guestId] != where[guests[1].guestId]


def test_accessible_guests_get_accessible_chairs_and_a_relative_beside_them():
    guests = [person(1, "a", requiresAccessibleSeat=True), person(2, "a"), person(3, "b", requiresAccessibleSeat=True), person(4, "b")]
    layout = room(20)
    result, _ = solve(layout, guests)
    accessible = {s.seatId for o in layout.objects for s in o.seats if s.isAccessible}
    assert {a.seatId for a in result.assignments if a.guestId in ("g1", "g3")} <= accessible
    where = tables(result)
    assert where["g1"] == where["g2"] and where["g3"] == where["g4"]


def test_family_larger_than_a_table_keeps_children_with_an_adult():
    family = [person(i, "big", ageCategory="adult" if i < 4 else "child") for i in range(13)]
    where = tables(solve(room(30), family)[0])
    for i in range(4, 13):
        assert any(where[f"g{a}"] == where[f"g{i}"] for a in range(4))


def test_reserved_chair_goes_to_its_guest_and_is_held_until_they_decline():
    layout = room(20)
    seat = next(o for o in layout.objects if o.seats).seats[3]
    seat.reservedForGuestId = "g1"
    guests = [person(i) for i in range(1, 20)]
    assert {a.seatId: a.guestId for a in solve(layout, guests)[0].assignments}[seat.seatId] == "g1"
    guests[0].attendance["w-e"].attendingStatus = "not_responded"
    assert seat.seatId not in {a.seatId for a in solve(layout, guests)[0].assignments}
    guests[0].attendance["w-e"].attendingStatus = "declined"
    result, _ = solve(layout, guests + [person(50), person(51)])
    assert seat.seatId in {a.seatId for a in result.assignments}


def test_shortage_is_explained_and_fixable():
    layout, guests = room(20), crowd(26, 1)
    result, _ = solve(layout, guests)
    assert result.status == "INFEASIBLE" and not result.assignments
    assert "You need 6 more" in result.problems[0].message
    fixed = add_what_is_missing(layout, 26, 2)
    assert solve(fixed, guests)[0].assignedCount == 26


def test_accessible_shortage_is_explained():
    layout = room(10)
    for o in layout.objects:
        for s in o.seats:
            s.isAccessible = False
    problems = preflight(layout, [person(1, requiresAccessibleSeat=True)], EVENT)
    assert problems[0].code == "NOT_ENOUGH_ACCESSIBLE"


def test_impossible_separations_are_proven_not_hidden():
    guests = [person(i) for i in range(3)]
    guests[0].incompatibleGuestIds, guests[1].incompatibleGuestIds = ["g1", "g2"], ["g2"]
    result, _ = solve(room(20), guests)  # three people who all need separate tables, but only two tables
    assert result.status == "INFEASIBLE"
    assert len(result.unassignedGuests) == 1 and result.problems[0].guests


def test_seniors_prefer_warm_tables():
    layout = room(40, venue="hybrid")
    guests = [person(i, ageCategory="elderly" if i < 8 else "adult") for i in range(30)]
    result, _ = solve(layout, guests)
    warm = {o.objectId for o in layout.objects if o.seats and o.comfortType == "indoor"}
    assert all(tables(result)[f"g{i}"] in warm for i in range(8))


@pytest.mark.parametrize("seed", [7, 11])
def test_400_guests_then_six_late_ones(seed):
    layout, guests = room(420), crowd(400, seed)
    rnd = random.Random(seed)
    for _ in range(8):
        a, b = rnd.sample(guests, 2)
        if a.familyGroupId != b.familyGroupId:
            a.incompatibleGuestIds.append(b.guestId)
    first, planned = solve(layout, guests, seconds=5)
    assert first.status in ("OPTIMAL", "FEASIBLE") and first.assignedCount == 400
    late = guests + crowd(6, seed + 1, start=1000, sizes=(3,))
    assert not plan_status(planned, late, EVENT).canPublish
    second, replanned = solve(planned, late, seconds=5)
    assert second.assignedCount == 406
    assert second.guestsMovedCount <= 6, f"{second.guestsMovedCount} people moved for 6 late guests"
    assert plan_status(replanned, late, EVENT).canPublish


@pytest.mark.parametrize("template", ["two_block", "round_table", "long_table", "u_shape", "semi_circular", "lounge", "mixed"])
@pytest.mark.parametrize("guests", [8, 100, 420])
def test_every_room_style_has_enough_chairs_inside_the_room(template, guests):
    objects, w, h = build_room(template, guests)
    seats = [s for o in objects for s in o.seats]
    assert guests <= len(seats) <= guests * 1.3 + 40
    assert len({s.seatId for s in seats}) == len(seats)
    for o in objects:
        assert o.x >= 0 and o.y >= 0 and o.x + o.width <= w + 1 and o.y + o.height <= h + 1, (o.label, o.x, o.y, w, h)
    solid = [o for o in objects if o.type != "aisle" and not (template == "semi_circular" and o.seats)]
    for i, a in enumerate(solid):
        for b in solid[i + 1:]:
            apart = a.x + a.width <= b.x or b.x + b.width <= a.x or a.y + a.height <= b.y or b.y + b.height <= a.y
            assert apart, f"{a.label or a.type} overlaps {b.label or b.type}"


def test_guests_to_seat_ignores_other_events():
    guest = person(1)
    assert not guests_to_seat([guest], EVENT.model_copy(update={"eventId": "w-other"}))


# ── The hall rules of docs/hall-seating-rules.pdf ─────────────────────────────
def where(result, layout):
    """guestId -> (index of the table, chair)"""
    places = Places(layout)
    return places, {a.guestId: (places.index[a.objectId], a.seatId) for a in result.assignments}


@pytest.mark.parametrize("template", ["round_table", "two_block", "long_table", "semi_circular", "u_shape", "mixed", "lounge"])
def test_everyone_gets_the_part_of_the_hall_the_rules_give_them(template):
    guests = crowd(150, 5)
    for g in guests:
        g.isCloseFamily = g.familyGroupId in ("f0-3", "f0-9")
    layout = room(200, template)
    result, planned = solve(layout, guests)
    places, seat = where(result, layout)
    hosts = {"f0-3", "f0-9"}
    for g in guests:
        t, _ = seat[g.guestId]
        if g.requiresAccessibleSeat:
            assert places.near_door[t], f"{g.name} uses a wheelchair but sits far from the entrance"
    front = [places.near_stage[seat[g.guestId][0]] for g in guests if g.familyGroupId in hosts and not g.requiresAccessibleSeat]
    assert sum(front) >= len(front) * 0.8
    seniors = [g for g in guests if g.ageCategory == "elderly"]
    easy = sum(places.easy(seat[g.guestId][0]) for g in seniors if not g.requiresAccessibleSeat) / sum(not g.requiresAccessibleSeat for g in seniors)
    assert easy == 1, f"only {easy:.0%} of seniors are near the entrance or the stage"
    assert sum(seat[g.guestId][1] not in places.busy for g in seniors) >= len(seniors) * 0.95
    # The check the organizer sees is worked out again from the room, and agrees
    check_ = {r.rule: r for r in rule_check(planned, guests, EVENT)}
    assert check_[6].met == check_[6].total and check_[13].total - check_[13].met == len(check_[13].missed) == round((1 - easy) * check_[13].total)


def test_a_family_too_big_for_one_sofa_has_an_adult_on_each():
    """Already in the starting plan, so that the optimizer does not spend its time repairing it."""
    guests = crowd(150, 5)
    p = build(room(200, "lounge"), guests, EVENT, OptimizationRequest())
    counts = starting_plan(p)
    alone = 0
    for members in p.families.values():
        kids, adults, _, _ = p.roles(members)
        alone += sum(counts.get((c, t), 0) for t in range(len(p.tables)) for c in kids if adults and not any(counts.get((a, t)) for a in adults))
    assert alone == 0 and not any(p.missing(counts, c) for c in range(len(p.groups)))


def test_making_the_hall_longer_keeps_wheelchair_chairs_near_the_entrance():
    layout = room(30)
    longer = add_what_is_missing(layout, 120, 3)
    places = Places(longer)
    assert sum(s.isAccessible for t, o in enumerate(places.tables) if places.near_door[t] for s in o.seats) >= 3


def test_a_family_comes_along_when_a_wheelchair_user_moves_nearer_to_the_entrance():
    guests = [person(1, "a", requiresAccessibleSeat=True), person(2, "a"), person(3, "a"), person(4, "a"), person(5, "a")] + [person(i) for i in range(6, 26)]
    _, planned = solve(room(30), guests)
    late = guests + [person(i) for i in range(26, 90)]
    longer = add_what_is_missing(planned, len(late) + 10, 2)
    result, again = solve(longer, late)
    places, seat = where(result, again)
    assert places.near_door[seat["g1"][0]] and len({seat[f"g{i}"][0] for i in range(1, 6)}) == 1
    assert {m.guestId for m in result.movedGuests} <= {f"g{i}" for i in range(1, 6)}, "nobody outside the family moves"


def restroom(x, y, friendly=True, name="Restroom"):
    return LayoutObject(objectId=name, type="restroom", label=name, x=x, y=y, width=130, height=80, wheelchairFriendly=friendly)


@pytest.mark.parametrize("template", ["round_table", "long_table", "lounge"])
def test_guests_who_need_it_sit_near_a_restroom_they_can_use(template):
    guests = crowd(110, 5)
    asked = [g for g in guests if g.ageCategory == "adult"][:4]
    for g in asked:
        g.comfortPreferences.preferNearRestroom = True
    layout = room(150, template)
    # One beside the entrance that a wheelchair fits in, and one at the far end that it does not
    layout.objects += [restroom(30, layout.canvasHeight - 100), restroom(30, 30, False, "Upstairs restroom")]
    mark_accessible(layout, 14)
    result, planned = solve(layout, guests)
    places, seat = where(result, layout)
    wheelchairs = [g for g in guests if g.requiresAccessibleSeat]
    assert wheelchairs
    for g in wheelchairs:
        assert places.near_door[seat[g.guestId][0]], "the entrance still comes first"
    for g in wheelchairs + asked:
        assert places.restroom(seat[g.guestId][0], g.requiresAccessibleSeat)[2], f"{g.name} is far from a restroom"
    rule = next(r for r in rule_check(planned, guests, EVENT) if r.rule == 11)
    assert rule.met == rule.total == len(wheelchairs) + 4
    assert any("wheelchair-friendly restroom" in r.text for r in why(planned, guests, EVENT, wheelchairs[0]).reasons)


def test_a_restroom_without_wheelchair_access_does_not_count_for_wheelchair_users():
    layout = room(40)
    layout.objects.append(restroom(30, 30, False))
    places = Places(layout)
    assert places.restroom(0, True) is None and places.restroom(0, False) is not None
    guests = [person(1, requiresAccessibleSeat=True), person(2)]
    _, planned = solve(layout, guests)
    assert 11 not in {r.rule for r in why(planned, guests, EVENT, guests[0]).reasons}


def test_one_marked_person_counts_for_the_whole_family():
    guests = [person(1, "a", isCloseFamily=True), person(2, "a"), person(3, "a")] + [person(i) for i in range(4, 40)]
    layout = room(90)
    places, seat = where(solve(layout, guests)[0], layout)
    assert all(places.front[seat[g][0]] == 0 for g in ("g1", "g2", "g3"))


def test_relatives_sit_in_the_next_chair_to_the_people_they_help():
    guests = [person(1, "a", requiresAccessibleSeat=True, ageCategory="elderly"), person(2, "a"), person(3, "b", ageCategory="child"), person(4, "b"), person(5, "b"), person(6), person(7)]
    layout = room(10)
    places, seat = where(solve(layout, guests)[0], layout)
    chair = {g: s for g, (_, s) in seat.items()}
    assert chair["g2"] in places.beside(chair["g1"])
    assert {chair["g4"], chair["g5"]} & set(places.beside(chair["g3"]))


def test_reasons_are_true_for_the_place_a_guest_has_now():
    guests = [person(1, "a", requiresAccessibleSeat=True, ageCategory="elderly"), person(2, "a"), person(3, "b", ageCategory="elderly"), person(4, "b")] + [person(i) for i in range(5, 60)]
    guests[2].incompatibleGuestIds = ["g1"]
    layout = room(120)
    _, planned = solve(layout, guests)
    told = why(planned, guests, EVENT, guests[0])
    assert told.seated and "wheelchair-friendly" in told.summary and "close to the entrance" in told.summary and "Guest 2" in told.summary
    assert all(r.ok for r in told.reasons)
    assert any(r.rule == 3 and "keep them apart" in r.text for r in why(planned, guests, EVENT, guests[2]).reasons)
    # Moved by hand to the far corner: the answer changes with it
    places = Places(planned)
    far = max((t for t in range(len(places.tables)) if not places.easy(t)), key=lambda t: places.ease(t))
    spot = places.tables[far].seats[0].seatId
    moved = planned.model_copy(update={"assignments": {**{s: g for s, g in planned.assignments.items() if g != "g3" and s != spot}, spot: "g3"}})
    told = why(moved, guests, EVENT, guests[2])
    assert {r.rule for r in told.reasons if not r.ok} == {10, 13}
    assert any(m.guestId == "g3" for r in rule_check(moved, guests, EVENT) if r.rule == 13 for m in r.missed)


def test_moving_a_senior_to_the_doorway_is_allowed_with_a_warning():
    layout, guests = room(90, "two_block"), [person(1, ageCategory="elderly")]
    chair = sorted(Places(layout).busy)[0]
    found = check(layout, guests, EVENT, {chair: "g1"})
    assert [(c.severity, c.code) for c in found] == [("warning", "BUSY_SPOT")]


def test_a_room_without_stage_or_entrance_still_works():
    layout = room(40)
    layout.objects = [o for o in layout.objects if o.seats]
    guests = crowd(30, 2)
    guests[0].isCloseFamily = True
    result, planned = solve(layout, guests)
    assert result.assignedCount == 30 and 14 not in {r.rule for r in rule_check(planned, guests, EVENT)}


# ── The organizer's own rules ─────────────────────────────────────────────────
def ruled(*rules):
    side = lambda v: {"kind": "family" if v.startswith("f") else "group", "value": v}  # noqa: E731
    made = [{"ruleId": f"r{i}", **r, "who": side(r["who"]), **({"other": side(r["other"])} if "other" in r else {})} for i, r in enumerate(rules)]
    return Event(**{**EVENT.model_dump(), "rules": made})


def two_sides(n, seed=4):
    guests = crowd(n, seed)
    for g in guests:
        number = int(g.familyGroupId.split("-")[1])
        g.category = "Bride's side" if number % 2 else "Groom's side"
    return guests


def own(layout, guests, event):
    return next((r for r in rule_check(layout, guests, event) if r.rule == 19), None)


def families_split(layout, guests):
    at = where_is(layout)
    return sum(len({at[g.guestId] for g in guests if g.familyGroupId == f}) > 1 for f in {g.familyGroupId for g in guests})


def where_is(layout):
    table = {s.seatId: o.label for o in layout.objects for s in o.seats}
    return {g: table[s] for s, g in layout.assignments.items()}


def test_two_groups_never_share_a_table_in_a_large_hall():
    guests = two_sides(200)
    event = ruled({"kind": "apart", "who": "Bride's side", "other": "Groom's side"})
    layout = room(240)
    result, planned = solve(layout, guests, seconds=6, event=event)
    sides = {}
    for g in guests:
        sides.setdefault(where_is(planned)[g.guestId], set()).add(g.category)
    assert result.assignedCount == 200 and all(len(s) == 1 for s in sides.values())
    assert families_split(planned, guests) <= families_split(solve(layout, guests, seconds=6)[1], guests) + 2, "the rule must not tear families apart"
    # The independent check notices when it is broken by hand
    a = next(s for s, g in planned.assignments.items() if g == guests[0].guestId)
    other = next(g for g in guests if g.category != guests[0].category)
    b = next(s for s, g in planned.assignments.items() if g == other.guestId)
    swapped = {**planned.assignments, a: other.guestId, b: guests[0].guestId}
    assert {"KEPT_APART"} == {c.code for c in check(layout, guests, event, swapped) if c.severity == "hard" and c.code == "KEPT_APART"}


def test_a_kept_table_holds_only_its_guests_and_their_families_stay_whole():
    guests = [person(i, f"f{i // 4}", category="VIP" if i < 8 else "Friends") for i in range(60)]
    layout = room(80)
    table = layout.objects[[bool(o.seats) for o in layout.objects].index(True)]
    event = ruled({"kind": "table", "who": "VIP", "tableId": table.objectId})
    result, planned = solve(layout, guests, event=event)
    assert {g for g, t in tables(result).items() if t == table.objectId} == {f"g{i}" for i in range(8)}
    assert families_split(planned, guests) == 0 and own(planned, guests, event).missed == []
    # More of them than chairs: the rest sit elsewhere, but still nobody else sits here
    many = [g.model_copy(update={"category": "VIP"}) if i < 24 else g for i, g in enumerate(guests)]
    result, planned = solve(layout, many, event=event)
    here = {g for g, t in tables(result).items() if t == table.objectId}
    assert result.assignedCount == 60 and 8 <= len(here) and all(int(g[1:]) < 24 for g in here) and families_split(planned, many) == 0


def test_a_reserved_chair_at_a_kept_table_still_belongs_to_its_guest():
    guests = [person(i, category="VIP" if i < 3 else "Friends") for i in range(12)]
    layout = room(30)
    table = next(o for o in layout.objects if o.seats)
    table.seats[0].reservedForGuestId = "g9"
    result, _ = solve(layout, guests, event=ruled({"kind": "table", "who": "VIP", "tableId": table.objectId}))
    assert {g for g, t in tables(result).items() if t == table.objectId} == {"g0", "g1", "g2", "g9"}


def test_a_group_sits_near_the_place_the_organizer_chose():
    guests = [person(i, f"f{i // 4}", category="Friends" if i < 20 else "Colleagues") for i in range(120)]
    layout = room(150)
    for place in ("stage", "entrance"):
        event = ruled({"kind": "near", "who": "Friends", "place": place})
        _, planned = solve(layout, guests, event=event)
        found = own(planned, guests, event)
        assert (found.met, found.total) == (20, 20), (place, found.missed)
        assert families_split(planned, guests) == 0


def test_two_families_who_should_share_a_table_do():
    guests = [person(i, f"f{i // 4}") for i in range(60)]
    event = ruled({"kind": "together", "who": "f1", "other": "f13"})
    _, planned = solve(room(80), guests, event=event)
    at = where_is(planned)
    assert len({at[f"g{i}"] for i in (4, 5, 6, 7, 52, 53, 54, 55)}) == 1
    # With 70 chairs one of the 15 families has to be divided, and it may be one of these two. They still share a table.
    _, planned = solve(room(70), guests, event=event)
    assert families_split(planned, guests) == 1 and not own(planned, guests, event).missed
    # Too many for one table: each family stays whole, and the organizer is told
    big = [person(i, f"f{i // 7}") for i in range(42)]
    event = ruled({"kind": "together", "who": "f1", "other": "f3"})
    _, planned = solve(room(60), big, event=event)
    assert families_split(planned, big) == 0 and "share a table" in own(planned, big, event).missed[0].text


def test_a_rule_added_later_moves_only_the_people_it_is_about():
    guests = [person(i, f"f{i // 4}") for i in range(100)]
    layout = room(130)
    _, first = solve(layout, guests)
    places = Places(first)
    order = {o.label: places.stage_rank[t] for t, o in enumerate(places.tables)}
    furthest = max(range(0, 100, 4), key=lambda i: order[where_is(first)[f"g{i}"]]) // 4
    event = ruled({"kind": "near", "who": f"f{furthest}", "place": "stage"}).model_copy(update={"arrangedAt": "2027-01-02", "rulesAt": "2027-01-03"})
    assert {c.guestId for c in seat_changes(first, guests, event)} == {f"g{furthest * 4 + k}" for k in range(4)}
    result, second = solve(first, guests, event=event)
    assert {m.guestId for m in result.movedGuests} <= {f"g{furthest * 4 + k}" for k in range(4)}
    assert bool(own(second, guests, event).missed) == bool(result.stillOpen), "when the tables there are full, the organizer is told"
    _, third = solve(first, guests, event=event, preserveExisting=False)
    assert own(third, guests, event).missed == []


def test_one_guest_who_would_like_the_stage_or_the_entrance_brings_the_family():
    guests = [person(i, f"f{i // 4}") for i in range(100)]
    guests[41].comfortPreferences.preferNearStage = True
    guests[81].comfortPreferences.preferNearEntrance = True
    _, planned = solve(room(130), guests)
    found = own(planned, guests, EVENT)
    assert (found.met, found.total) == (2, 2) and families_split(planned, guests) == 0


def test_400_guests_with_every_kind_of_own_rule():
    guests = two_sides(400, seed=7)
    layout = room(440)
    table = [o for o in layout.objects if o.seats][3]
    event = ruled(
        {"kind": "apart", "who": "Bride's side", "other": "Groom's side"}, {"kind": "near", "who": "Bride's side", "place": "stage"},
        {"kind": "table", "who": "f0-5", "tableId": table.objectId}, {"kind": "together", "who": "f0-7", "other": "f0-11"},
    )
    result, planned = solve(layout, guests, seconds=6, event=event)
    assert result.assignedCount == 400 and result.status in ("OPTIMAL", "FEASIBLE")
    at = where_is(planned)
    assert {g.familyGroupId for g in guests if at[g.guestId] == table.label} == {"f0-5"}
    assert len({at[g.guestId] for g in guests if g.familyGroupId in ("f0-7", "f0-11")}) <= 2
