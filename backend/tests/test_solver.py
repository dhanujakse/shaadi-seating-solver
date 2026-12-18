"""The seating rules. Every plan here is checked by code that is separate from the optimizer."""
import random

import pytest

from app.models import Attendance, Event, Guest, Layout, OptimizationRequest
from app.solver.engine import make_plan
from app.solver.rules import check, guests_to_seat, plan_status, preflight
from app.templates import add_what_is_missing, build_room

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
