"""The whole product through its API, on both storage engines (SQLite and DynamoDB)."""
import os
import re
import time
import uuid
from urllib.parse import parse_qs, urlsplit

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from app import outside, repo as repo_module
from app.db import DynamoTable, LocalTable
from app.main import app

repo = repo_module.repo


@pytest.fixture(params=["local", "dynamodb"], autouse=True)
def storage(request, tmp_path, monkeypatch):
    if request.param == "local":
        monkeypatch.setattr(repo, "table", LocalTable(tmp_path / "t.db"))
        yield
        return
    for key in ("AWS_ACCESS_KEY_ID", "AWS_SECRET_ACCESS_KEY", "AWS_SESSION_TOKEN"):
        monkeypatch.setenv(key, "testing")
    monkeypatch.setenv("AWS_DEFAULT_REGION", "ap-south-1")
    with mock_aws():
        boto3.client("dynamodb").create_table(
            TableName="t", BillingMode="PAY_PER_REQUEST",
            AttributeDefinitions=[{"AttributeName": n, "AttributeType": "S"} for n in ("pk", "sk", "g1", "g2")],
            KeySchema=[{"AttributeName": "pk", "KeyType": "HASH"}, {"AttributeName": "sk", "KeyType": "RANGE"}],
            GlobalSecondaryIndexes=[{"IndexName": "gsi1", "KeySchema": [{"AttributeName": "g1", "KeyType": "HASH"}, {"AttributeName": "g2", "KeyType": "RANGE"}], "Projection": {"ProjectionType": "ALL"}}],
        )
        monkeypatch.setattr(repo, "table", DynamoTable("t"))
        yield


class Person(TestClient):
    def ok(self, method, path, status=(200, 201, 202), **kw):
        r = self.request(method, path, **kw)
        assert r.status_code in (status if isinstance(status, tuple) else (status,)), f"{method} {path}: {r.status_code} {r.text}"
        return r.json() if "json" in r.headers.get("content-type", "") else r.text


def visitor():
    return Person(app, raise_server_exceptions=False)


GOOD = "Correct-horse-7"


def sign_up(name="asha"):
    p = visitor()
    s = p.ok("POST", "/api/auth/register", json={"fullName": "Asha Planner", "email": f"{name}-{uuid.uuid4().hex[:6]}@example.com", "password": GOOD})
    p.headers["Authorization"] = f"Bearer {s['token']}"
    p.username = s["user"]["username"]
    return p


def new_wedding(p, expected=20, **event):
    w = p.ok("POST", "/api/weddings", json={"name": "Priya & Arun", "coupleOrFamilyNames": "Priya & Arun", "startDate": "2027-01-19", "endDate": "2027-01-20", "organizerName": "Asha"})
    wid = w["weddingId"]
    v = p.ok("POST", f"/api/weddings/{wid}/venues", json={"name": "Grand Hall", "address": "Madurai", "parkingCapacity": {"car": 2, "overflow": 0}})
    e = p.ok("POST", f"/api/weddings/{wid}/events", json={"name": "Reception", "date": "2027-01-20", "venueId": v["venueId"], "expectedAttendance": expected, **event})
    return wid, v["venueId"], e["eventId"]


def family(*names, events, **kw):
    people = [{"name": n} if isinstance(n, str) else n for n in names]
    return {"submissionId": uuid.uuid4().hex, "attending": True, "eventIds": events, "attendees": people, **kw}


def mark_wheelchair_chairs(p, eid, how_many=2):
    """The organizer says which chairs a wheelchair user can use. They are never invented: here, those closest to the entrance."""
    room = p.ok("GET", f"/api/events/{eid}/layout")
    door = next(o for o in room["objects"] if o["type"] == "entrance")
    away = lambda o: abs(o["x"] + o["width"] / 2 - door["x"] - door["width"] / 2) + abs(o["y"] + o["height"] / 2 - door["y"] - door["height"] / 2)  # noqa: E731
    for seat in [s for o in sorted((o for o in room["objects"] if o["seats"]), key=away) for s in o["seats"]][:how_many]:
        seat["isAccessible"] = True
    return p.ok("PUT", f"/api/events/{eid}/layout", json={"objects": room["objects"], "baseVersion": room["version"]})


def plan(p, eid, **kw):
    job = p.ok("POST", f"/api/events/{eid}/optimize", json={"maxTimeSeconds": 3, **kw})
    for _ in range(200):
        if job["status"] in ("SUCCEEDED", "FAILED"):
            return job
        time.sleep(0.1)
        job = p.ok("GET", f"/api/jobs/{job['jobId']}")
    raise AssertionError("the plan never finished")


def test_the_whole_story():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    steps = {s["key"]: s["done"] for s in asha.ok("GET", f"/api/weddings/{wid}/overview")["steps"]}
    assert steps == {"event": True, "venue": True, "tables": False, "guests": False, "about": False, "plan": False, "publish": False}

    room = asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 10})
    assert sum(len(o["seats"]) for o in room["objects"]) >= 10

    # A guest scans the QR code and registers five people
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    raman = visitor()
    page = raman.ok("GET", f"/api/invite/{token}")
    assert page["wedding"]["coupleNames"] == "Priya & Arun" and page["events"][0]["venue"]["address"] == "Madurai"
    form = family(
        {"name": "Raman", "ageCategory": "elderly", "requiresAccessibleSeat": True}, {"name": "Lakshmi", "ageCategory": "elderly"}, "Arun K", "Priya K", {"name": "Kumar", "ageCategory": "child"},
        events=[eid], contactPhone="+91 98000 00000", vehicle={"mode": "car", "count": 1}, separationRequest="Not near the Kumar family",
    )
    receipt = raman.ok("POST", f"/api/invite/{token}/rsvp", 201, json=form)
    assert receipt["attendeeCount"] == 5
    # Tapping twice does not register them twice
    assert raman.ok("POST", f"/api/invite/{token}/rsvp", 200, json=form)["reference"] == receipt["reference"]

    row = asha.ok("GET", f"/api/weddings/{wid}/overview")["events"][0]
    assert row["people"] == {"confirmed": 5, "declined": 0, "waiting": 0}
    assert row["ages"] == {"adult": 2, "elderly": 2, "child": 1}
    assert row["vehicles"]["cars"] == 1, "five people in one car is one car"

    blocked = plan(asha, eid)["result"]
    assert blocked["status"] == "INFEASIBLE" and [p["code"] for p in blocked["problems"]] == ["NOT_ENOUGH_ACCESSIBLE"], "no wheelchair place is invented"
    mark_wheelchair_chairs(asha, eid)
    job = plan(asha, eid)
    assert job["status"] == "SUCCEEDED" and job["result"]["status"] == "OPTIMAL", job
    assert len({a["objectId"] for a in job["result"]["assignments"]}) == 1
    before = asha.ok("GET", f"/api/events/{eid}/layout")["assignments"]

    # The couple sees nothing until it is published
    login = asha.ok("POST", f"/api/weddings/{wid}/couple-login", json={"username": f"couple-{uuid.uuid4().hex[:6]}"})
    couple = visitor()
    s = couple.ok("POST", "/api/auth/login", json={"username": login["username"], "password": login["passcode"]})
    couple.headers["Authorization"] = f"Bearer {s['token']}"
    couple.ok("GET", f"/api/events/{eid}/plan", 404)
    assert asha.ok("POST", f"/api/events/{eid}/publish")["status"] == "published"
    assert couple.ok("GET", f"/api/events/{eid}/plan")["seated"] == 5

    # A late guest: publishing again is blocked until there is a chair for them, and nobody else moves
    raman.ok("POST", f"/api/invite/{token}/rsvp", json=family("Late Guest", events=[eid]))
    status = asha.ok("GET", f"/api/events/{eid}/plan-status")
    assert not status["canPublish"] and status["changedSincePublish"] and status["problems"][0]["guests"] == ["Late Guest"]
    assert "Late Guest" not in str(couple.ok("GET", f"/api/events/{eid}/plan"))
    asha.ok("POST", f"/api/events/{eid}/publish", 409)
    second = plan(asha, eid)["result"]
    assert second["assignedCount"] == 6 and second["guestsMovedCount"] == 0
    after = asha.ok("GET", f"/api/events/{eid}/layout")["assignments"]
    assert before.items() <= after.items()
    asha.ok("POST", f"/api/events/{eid}/publish")
    assert "Late Guest" in asha.ok("GET", f"/api/events/{eid}/plan.csv?published=true")
    left = lambda: [s["key"] for s in asha.ok("GET", f"/api/weddings/{wid}/overview")["steps"] if not s["done"]]  # noqa: E731
    assert left() == ["about"], "the organizer has not said who these families are"
    for g in asha.ok("GET", f"/api/weddings/{wid}/guests"):
        asha.ok("PATCH", f"/api/weddings/{wid}/guests", json={"updates": [{"guestId": g["guestId"], "category": "Friends"}]})
    assert left() == []


def test_every_change_to_a_guest_asks_for_new_seats():
    """The case that started this: change a guest, and the Guests page itself must say that seats are out of date."""
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 45})
    add = lambda name, **kw: asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": name, **kw})["guestId"]  # noqa: E731
    change = lambda gid, **kw: asha.ok("PATCH", f"/api/guests/{gid}", json=kw)  # noqa: E731
    answer = lambda gid, status: asha.ok("PUT", f"/api/events/{eid}/attendance", json={"updates": [{"guestId": gid, "attendingStatus": status}]})  # noqa: E731
    plan_of = lambda: asha.ok("GET", f"/api/weddings/{wid}/overview")["events"][0]["plan"]  # noqa: E731
    changes = lambda: {(c["name"], c["code"]) for c in plan_of()["changes"]}  # noqa: E731
    table_of = lambda: {g: next(o["label"] for o in room["objects"] if s in {x["seatId"] for x in o["seats"]}) for room in [asha.ok("GET", f"/api/events/{eid}/layout")] for s, g in room["assignments"].items()}  # noqa: E731
    sharma = [add(f"Sharma {i}", familyGroupId="s", familyGroupName="Sharma") for i in range(8)]
    iyer = [add(f"Iyer {i}", familyGroupId="i", familyGroupName="Iyer") for i in range(7)]
    mala, ravi, late = add("Mala"), add("Ravi"), add("Lata", attendingStatus="expected")
    assert changes() == set(), "before the first plan there is nothing to rearrange"
    plan(asha, eid)
    assert changes() == set() and plan_of()["changeCount"] == 0
    asha.ok("POST", f"/api/events/{eid}/publish")
    assert not plan_of()["changedSincePublish"]

    # Coming after all, not coming any more, and not sure any more
    answer(late, "confirmed"), answer(ravi, "declined"), answer(mala, "expected")
    assert changes() == {("Lata", "NO_CHAIR"), ("Ravi", "NOT_COMING"), ("Mala", "NO_REPLY")}
    plan(asha, eid)
    assert changes() == set() and late in table_of() and not {ravi, mala} & table_of().keys()
    assert plan_of()["changedSincePublish"], "the couple still sees the old plan"
    asha.ok("POST", f"/api/events/{eid}/publish")

    # Moved to another family: only this person moves, although everyone else already has a seat
    was = table_of()
    assert was[sharma[0]] != was[iyer[0]]
    change(sharma[7], phone="123", gender="female")
    assert changes() == set(), "a phone number does not decide where someone sits"
    change(sharma[7], familyGroupId="i", familyGroupName="Iyer")
    assert changes() == {("Sharma 7", "NEW_NEEDS")}
    result = plan(asha, eid)["result"]
    assert [m["name"] for m in result["movedGuests"]] == ["Sharma 7"] and result["stillOpen"] == []
    assert table_of()[sharma[7]] == was[iyer[0]] and changes() == set()

    # Now needs a wheelchair-friendly chair, and two people who must not share a table any more
    change(iyer[0], incompatibleGuestIds=[iyer[1]])
    assert [c for _, c in changes()] == ["RULE"]
    plan(asha, eid)
    assert changes() == set() and table_of()[iyer[0]] != table_of()[iyer[1]]

    # Friends who would like to sit together
    change(late, preferredCompanionIds=[sharma[0]])
    if changes():
        plan(asha, eid)
    assert table_of()[late] == table_of()[sharma[0]]

    # "Leave them where they are" settles a wish, but never a missing chair
    asha.ok("POST", f"/api/events/{eid}/publish")
    change(sharma[1], familyGroupId="i", familyGroupName="Iyer"), answer(ravi, "confirmed")
    assert changes() == {("Sharma 1", "NEW_NEEDS"), ("Ravi", "NO_CHAIR")}
    assert [c["code"] for c in asha.ok("POST", f"/api/events/{eid}/keep-seats")["changes"]] == ["NO_CHAIR"]

    # A corrected name or a new starting time also makes the published plan out of date
    plan(asha, eid)
    asha.ok("POST", f"/api/events/{eid}/publish")
    change(ravi, name="Ravi Kumar")
    assert plan_of()["changedSincePublish"] and changes() == set()
    asha.ok("POST", f"/api/events/{eid}/publish")
    asha.ok("PATCH", f"/api/events/{eid}", json={"startTime": "17:15"})
    assert plan_of()["changedSincePublish"]


def test_a_family_that_changes_its_own_reply_is_noticed():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 30})
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    guest = visitor()
    edit = guest.ok("POST", f"/api/invite/{token}/rsvp", json=family("Mala", "Ravi", events=[eid]))["editToken"]
    plan(asha, eid)
    changes = lambda: {(c["name"], c["code"]) for c in asha.ok("GET", f"/api/events/{eid}/plan-status")["changes"]}  # noqa: E731
    reply = guest.ok("GET", f"/api/reply/{edit}")["reply"]
    reply["attendees"].append({"name": "Grandfather", "ageCategory": "elderly"})
    guest.ok("PUT", f"/api/reply/{edit}", json=reply)
    assert changes() == {("Grandfather", "NO_CHAIR")}
    reply = guest.ok("GET", f"/api/reply/{edit}")["reply"]
    reply.update(attending=False, eventIds=[])
    guest.ok("PUT", f"/api/reply/{edit}", json=reply)
    assert changes() == {("Mala", "NOT_COMING"), ("Ravi", "NOT_COMING")}


def test_adding_a_restroom_later_moves_the_people_who_need_it():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 120})
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    reply = visitor().ok("POST", f"/api/invite/{token}/rsvp", json=family("Mala", events=[eid]))["editToken"]
    mala = asha.ok("GET", f"/api/weddings/{wid}/guests")[0]["guestId"]
    asha.ok("POST", f"/api/weddings/{wid}/guests/bulk", json={"guests": [{"name": f"G{i}"} for i in range(40)]})
    asha.ok("PATCH", f"/api/guests/{mala}", json={"comfortPreferences": {"preferNearRestroom": True}})
    plan(asha, eid)
    status = lambda: asha.ok("GET", f"/api/events/{eid}/plan-status")  # noqa: E731
    table_of = lambda room: next(o for o in room["objects"] for s in o["seats"] if room["assignments"].get(s["seatId"]) == mala)  # noqa: E731
    rest = lambda x, y, **kw: {"objectId": "wc", "type": "restroom", "label": "Restroom", "x": x, "y": y, "width": 130, "height": 80, "capacity": 0, "seats": [], **kw}  # noqa: E731

    def save(*pieces):
        room = asha.ok("GET", f"/api/events/{eid}/layout")
        return asha.ok("PUT", f"/api/events/{eid}/layout", json={"objects": [o for o in room["objects"] if o["type"] != "restroom"] + list(pieces), "assignments": room["assignments"], "baseVersion": room["version"]})

    assert status()["changes"] == []
    asha.ok("POST", f"/api/events/{eid}/publish")
    room = asha.ok("GET", f"/api/events/{eid}/layout")
    here, (w, h) = table_of(room), (room["canvasWidth"], room["canvasHeight"])
    save(rest(w - 140 if here["x"] < w / 2 else 10, h - 90 if here["y"] < h / 2 else 10))  # in the opposite corner
    now = status()
    assert [(c["name"], c["code"]) for c in now["changes"]] == [("Mala", "NEW_NEEDS")] and "restroom" in now["changes"][0]["text"]
    assert now["changedSincePublish"] and now["warnings"] == []
    result = plan(asha, eid)["result"]
    assert [m["name"] for m in result["movedGuests"]] == ["Mala"] and status()["changes"] == []
    sheet = asha.ok("GET", f"/api/events/{eid}/plan")["restrooms"]
    assert sheet[0]["label"] == "Restroom" and not sheet[0]["wheelchairFriendly"]
    assert table_of(asha.ok("GET", f"/api/events/{eid}/layout"))["label"] in {o["label"] for o in room["objects"]} and len(sheet[0]["closest"]) == 4

    # Editing her own reply keeps the organizer's note, and a wheelchair makes the app ask about the restroom
    guest = visitor()
    mine = guest.ok("GET", f"/api/reply/{reply}")["reply"]
    mine["attendees"][0]["requiresAccessibleSeat"] = True
    guest.ok("PUT", f"/api/reply/{reply}", json=mine)
    me = next(g for g in asha.ok("GET", f"/api/weddings/{wid}/guests") if g["guestId"] == mala)
    assert me["comfortPreferences"]["preferNearRestroom"]
    assert "no restroom is marked as wheelchair-friendly" in status()["warnings"][0]
    save(rest(10, h - 90, wheelchairFriendly=True))
    assert status()["warnings"] == []


def test_one_guest_can_answer_differently_for_each_event():
    asha = sign_up()
    wid, vid, reception = new_wedding(asha)
    sangeet = asha.ok("POST", f"/api/weddings/{wid}/events", json={"name": "Sangeet", "date": "2027-01-19", "venueId": vid})["eventId"]
    people = lambda: {r["event"]["name"]: r["people"]["confirmed"] for r in asha.ok("GET", f"/api/weddings/{wid}/overview")["events"]}  # noqa: E731
    asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Mala", "attendingStatus": "confirmed", "answers": {sangeet: "declined"}})
    assert people() == {"Reception": 1, "Sangeet": 0}
    asha.ok("POST", f"/api/weddings/{wid}/guests/bulk", json={"guests": [{"name": "A"}, {"name": "B"}], "attendingStatus": "expected", "answers": {sangeet: "confirmed"}})
    assert people() == {"Reception": 1, "Sangeet": 2}
    asha.ok("POST", f"/api/weddings/{wid}/guests", 422, json={"name": "X", "answers": {"made-up": "confirmed"}})


def test_more_guests_than_the_venue_holds_is_a_warning():
    asha = sign_up()
    wid, vid, eid = new_wedding(asha)
    asha.ok("PATCH", f"/api/venues/{vid}", json={"seatingCapacity": 3})
    asha.ok("POST", f"/api/weddings/{wid}/guests/bulk", json={"guests": [{"name": f"G{i}"} for i in range(4)]})
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 10})
    plan(asha, eid)
    status = asha.ok("GET", f"/api/events/{eid}/plan-status")
    assert "Grand Hall holds 3" in status["warnings"][0] and status["canPublish"]


def test_the_planner_remembers_what_matters_most():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 10})
    asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Mala"})
    plan(asha, eid, priorities={"familyTogether": "high"})
    plan(asha, eid)  # from the Guests page, which does not ask
    assert asha.ok("GET", f"/api/weddings/{wid}/events")[0]["priorities"]["familyTogether"] == "high"


def test_reply_can_be_changed_with_its_private_link():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "long_table", "guestCountHint": 10})
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    guest = visitor()
    edit = guest.ok("POST", f"/api/invite/{token}/rsvp", json=family("Mala", "Ravi", events=[eid]))["editToken"]
    plan(asha, eid)
    reply = guest.ok("GET", f"/api/reply/{edit}")["reply"]
    reply["attendees"] = [reply["attendees"][0], {"name": "Baby Tara", "ageCategory": "child"}]
    assert guest.ok("PUT", f"/api/reply/{edit}", json=reply)["attendeeCount"] == 2
    assert {g["name"] for g in asha.ok("GET", f"/api/weddings/{wid}/guests")} == {"Mala", "Baby Tara"}
    assert len(asha.ok("GET", f"/api/events/{eid}/layout")["assignments"]) == 1, "Ravi's chair is free again"
    reply.update(attending=False, eventIds=[], attendees=reply["attendees"][:1])
    guest.ok("PUT", f"/api/reply/{edit}", json=reply)
    assert asha.ok("GET", f"/api/weddings/{wid}/overview")["events"][0]["people"]["declined"] == 1
    # The invitation link is not an edit link, and a damaged link opens nothing
    guest.ok("GET", f"/api/reply/{token}", 404)
    guest.ok("GET", f"/api/reply/{edit[:-2]}xx", 404)


def test_invitation_can_be_closed_and_replaced():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    old = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    asha.ok("POST", f"/api/weddings/{wid}/invitation/close")
    assert visitor().ok("GET", f"/api/invite/{old}", 410)["code"] == "CLOSED"
    visitor().ok("POST", f"/api/invite/{old}/rsvp", 410, json=family("X", events=[eid]))
    new = asha.ok("POST", f"/api/weddings/{wid}/invitation/replace")["token"]
    assert new != old
    assert visitor().ok("GET", f"/api/invite/{old}", 410)["code"] == "LINK_REPLACED"
    visitor().ok("GET", f"/api/invite/{new}")
    assert visitor().get(f"/api/invite/{old}").headers["cache-control"] == "no-store", "browsers remember 410 answers"
    visitor().ok("GET", "/api/invite/rubbish", 404)
    visitor().ok("GET", "/api/invite/%F0%9F%98%80", 404)


def test_public_pages_reveal_nothing_private():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    a = asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Mala", "phone": "555-SECRET"})
    b = asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Ravi", "incompatibleGuestIds": [a["guestId"]]})
    link = next(x for x in asha.ok("GET", f"/api/events/{eid}/attendance") if x["guestId"] == b["guestId"])["rsvpToken"]
    page = visitor().get(f"/api/rsvp/{link}").text + visitor().get(f"/api/invite/{asha.ok('GET', f'/api/weddings/{wid}/invitation')['token']}").text
    for secret in ("555-SECRET", a["guestId"], "incompatible", "organizer", asha.username):
        assert secret not in page
    visitor().ok("POST", f"/api/rsvp/{link}", json={"attendingStatus": "declined"})
    asha.ok("PATCH", f"/api/events/{eid}", json={"rsvpEnabled": False})
    visitor().ok("POST", f"/api/rsvp/{link}", 410, json={"attendingStatus": "confirmed"})


def test_every_management_route_needs_the_right_login():
    asha, other = sign_up(), sign_up("other")
    wid, vid, eid = new_wedding(asha)
    gid = asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Mala"})["guestId"]
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    visitor().ok("POST", f"/api/invite/{token}/rsvp", json=family("Fam", events=[eid]))
    pid = asha.ok("GET", f"/api/weddings/{wid}/parties")[0]["partyId"]
    login = asha.ok("POST", f"/api/weddings/{wid}/couple-login", json={"username": f"c-{uuid.uuid4().hex[:6]}"})
    couple = visitor()
    couple.headers["Authorization"] = "Bearer " + couple.ok("POST", "/api/auth/login", json={"username": login["username"], "password": login["passcode"]})["token"]
    ids = {"wedding_id": wid, "event_id": eid, "venue_id": vid, "guest_id": gid, "party_id": pid, "job_id": f"{eid}-j0123456789", "version_id": f"{eid}-s0123456789", "constraint_id": f"{eid}-c0123456789", "action": "replace"}
    public = ("/api/auth/", "/api/invite/", "/api/reply/", "/api/rsvp/", "/api/health")
    couple_may = {"/api/auth/me", "/api/weddings/{wedding_id}", "/api/weddings/{wedding_id}/overview", "/api/weddings/{wedding_id}/events", "/api/weddings/{wedding_id}/venues",
                  "/api/weddings/{wedding_id}/parties", "/api/weddings/{wedding_id}/invitation", "/api/events/{event_id}/plan", "/api/events/{event_id}/plan.csv",
                  "/api/events/{event_id}/parking", "/api/events/{event_id}/parking/analysis"}
    checked = 0
    for path, methods in app.openapi()["paths"].items():
        if path.startswith(public):
            continue
        for method in methods:
            url = path.format(**ids, action_ref="act_0")
            assert visitor().request(method, url, json={}).status_code == 401, (method, path)
            if "{" in path:
                assert other.request(method, url, json={}).status_code == 404, (method, path)
            if "/assistant/" in path:  # the couple may ask questions too; what they can find out is tested in test_answers.py
                assert couple.request(method, url, json={}).status_code in (200, 404, 422, 503), (method, path)  # 503: voice is not set up
            elif not (method == "get" and path in couple_may):
                assert couple.request(method, url, json={}).status_code == 403, (method, path)
            checked += 1
    assert checked > 35
    # Mixing your own wedding with someone else's ID does not get around it
    mine, _, my_event = new_wedding(other)
    other.ok("PUT", f"/api/events/{my_event}/attendance", 404, json={"updates": [{"guestId": gid, "attendingStatus": "declined"}]})
    other.ok("POST", f"/api/events/{my_event}/layout/versions/{eid}-s0123456789/restore", 404)
    other.ok("PATCH", f"/api/events/{my_event}", 422, json={"venueId": vid})
    other.ok("POST", f"/api/weddings/{mine}/guests", 422, json={"name": "X", "incompatibleGuestIds": [gid]})
    # The couple never sees phone numbers or 'keep apart' notes
    assert couple.ok("GET", f"/api/weddings/{wid}/parties")[0]["contactPhone"] is None
    home = couple.ok("GET", f"/api/weddings/{wid}/overview")
    assert home["events"][0]["plan"] is None and home["steps"] == [] and home["wedding"]["ownerId"] == ""


def test_accounts():
    asha = sign_up()
    visitor().ok("POST", "/api/auth/register", 409, json={"fullName": "Copy", "email": asha.username.upper(), "password": GOOD})
    for weak in ("short", "alllowercase-123", "NoNumbersHere!", "NoSymbols12345"):
        assert "at least 12 characters" in visitor().ok("POST", "/api/auth/register", 422, json={"fullName": "Copy", "email": "someone@example.com", "password": weak})["detail"]
    assert "valid email" in visitor().ok("POST", "/api/auth/register", 422, json={"fullName": "Copy", "email": "someone", "password": GOOD})["detail"]
    # "Remember me" keeps you signed in for a month instead of twelve hours
    day = visitor().ok("POST", "/api/auth/login", json={"email": asha.username.upper(), "password": GOOD, "rememberMe": False})
    month = visitor().ok("POST", "/api/auth/login", json={"email": asha.username, "password": GOOD, "rememberMe": True})
    assert day["expiresAt"] < time.time() + 13 * 3600 and month["expiresAt"] > time.time() + 29 * 86400
    for _ in range(10):
        visitor().ok("POST", "/api/auth/login", 401, json={"username": asha.username, "password": "wrong"})
    visitor().ok("POST", "/api/auth/login", 429, json={"username": asha.username, "password": GOOD})
    bad = visitor()
    bad.headers["Authorization"] = asha.headers["Authorization"][:-3] + "abc"
    bad.ok("GET", "/api/weddings", 401)
    # Resetting the couple's passcode signs out the old one
    wid, _, _ = new_wedding(asha)
    name = f"c-{uuid.uuid4().hex[:6]}"
    first = asha.ok("POST", f"/api/weddings/{wid}/couple-login", json={"username": name})
    couple = visitor()
    couple.headers["Authorization"] = "Bearer " + couple.ok("POST", "/api/auth/login", json={"username": name, "password": first["passcode"]})["token"]
    couple.ok("GET", f"/api/weddings/{wid}")
    asha.ok("POST", f"/api/weddings/{wid}/couple-login", json={"username": name})
    couple.ok("GET", f"/api/weddings/{wid}", 401)
    # A couple's login cannot take somebody's email, or another couple's username
    asha.ok("POST", f"/api/weddings/{wid}/couple-login", 422, json={"username": "someone@example.com"})
    second, _, _ = new_wedding(asha)
    asha.ok("POST", f"/api/weddings/{second}/couple-login", 409, json={"username": name})


@pytest.fixture
def google(monkeypatch):
    """Stands in for Google: whoever is in `person` comes back signed in."""
    person = {"email": "", "email_verified": True, "name": "Real Owner"}
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "id")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "secret")
    monkeypatch.setattr(outside, "_fetch", lambda url, form=None, token="": {"access_token": "t"} if form else person)
    return person


def back_from_google(status=(200,)):
    home = "http://localhost:5173/auth/google/callback"
    url = visitor().ok("GET", "/api/auth/google/start", params={"redirectUri": home})["authUrl"]
    assert url.startswith("https://accounts.google.com/") and "secret" not in url
    state = parse_qs(urlsplit(url).query)["state"][0]
    return visitor().ok("POST", "/api/auth/google/callback", status, json={"code": "c", "state": state})


def test_google_sign_in(google):
    google["email"] = f"New-{uuid.uuid4().hex[:6]}@Example.com"
    first, again = back_from_google(), back_from_google()
    assert first["user"] == again["user"] and first["user"]["username"] == google["email"].lower()
    assert "Google" in visitor().ok("POST", "/api/auth/login", 400, json={"email": google["email"], "password": GOOD})["detail"]
    google["email_verified"] = False
    back_from_google(403)
    # A changed or made-up note from Google is refused, and Google may only send people back to our own site
    visitor().ok("POST", "/api/auth/google/callback", 400, json={"code": "c", "state": "made.up"})
    visitor().ok("GET", "/api/auth/google/start", 422, params={"redirectUri": "https://evil.example/auth/google/callback"})
    visitor().ok("GET", "/api/auth/google/start", 422, params={"redirectUri": "http://localhost:5173@evil.example/auth/google/callback"})


def test_google_hands_an_account_to_its_real_owner(google):
    stranger = sign_up("victim")  # somebody signs up with an address that is not theirs
    google["email"] = stranger.username
    owner = back_from_google()
    assert owner["user"]["username"] == stranger.username
    stranger.ok("GET", "/api/weddings", 401)
    visitor().ok("POST", "/api/auth/login", 400, json={"email": stranger.username, "password": GOOD})


def test_google_and_mail_are_optional():
    assert visitor().ok("GET", "/api/auth/providers") == {"googleOAuthConfigured": False, "emailOtpConfigured": False}
    visitor().ok("GET", "/api/auth/google/start", 503)
    visitor().ok("POST", "/api/auth/forgot-password", 503, json={"email": "a@example.com"})


def test_forgotten_password(monkeypatch):
    for key in outside.MAIL_SETTINGS:
        monkeypatch.setenv(key, "x")
    sent, clock = [], [time.time()]
    monkeypatch.setattr(outside, "send_mail", lambda to, subject, text: sent.append((to, re.search(r"\d{6}", text)[0])))
    asha = sign_up()
    ask = lambda status, email=asha.username: visitor().ok("POST", "/api/auth/forgot-password", status, json={"email": email})  # noqa: E731
    reset = lambda status, code: visitor().ok("POST", "/api/auth/reset-password", status, json={"email": asha.username, "otp": code, "newPassword": "Brand-new-pass-8"})  # noqa: E731
    # A stranger cannot find out who has an account, not even by asking twice
    nobody = f"nobody-{uuid.uuid4().hex[:6]}@example.com"
    assert ask(200, nobody) == ask(200) and len(sent) == 1
    assert ask(429, nobody).keys() == ask(429).keys()
    to, code = sent[0]
    wrong = f"{(int(code) + 1) % 10**6:06d}"
    assert to == asha.username
    reset(400, wrong)
    assert reset(200, code) == {"reset": True}
    reset(400, code)  # works once
    asha.ok("GET", "/api/weddings", 401)  # old sessions are signed out
    visitor().ok("POST", "/api/auth/login", 401, json={"email": asha.username, "password": GOOD})
    visitor().ok("POST", "/api/auth/login", json={"email": asha.username, "password": "Brand-new-pass-8"})
    # Five wrong guesses use up a code, and an old code stops working
    monkeypatch.setattr("app.routes.accounts.time.time", lambda: clock[0])
    clock[0] += 61
    ask(200)
    for _ in range(5):
        reset(400, f"{(int(sent[-1][1]) + 1) % 10**6:06d}")
    reset(400, sent[-1][1])
    clock[0] += 61
    ask(200)
    clock[0] += 601
    reset(400, sent[-1][1])


def test_shortage_is_explained_then_fixed_with_one_button():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 10})
    asha.ok("POST", f"/api/weddings/{wid}/guests/bulk", json={"guests": [{"name": f"Guest {i}", "requiresAccessibleSeat": i < 4} for i in range(35)]})
    result = plan(asha, eid)["result"]
    assert result["status"] == "INFEASIBLE" and {p["code"]: p["canAutoFix"] for p in result["problems"]} == {"NOT_ENOUGH_SEATS": True, "NOT_ENOUGH_ACCESSIBLE": False}
    assert asha.ok("GET", f"/api/events/{eid}/layout")["assignments"] == {}, "a failed plan is never saved"
    asha.ok("POST", f"/api/events/{eid}/layout/auto-fix")
    assert plan(asha, eid)["result"]["status"] == "INFEASIBLE", "where a wheelchair fits is for the organizer to say"
    mark_wheelchair_chairs(asha, eid, 4)
    assert plan(asha, eid)["result"]["assignedCount"] == 35
    asha.ok("POST", f"/api/events/{eid}/publish")


def test_room_editing():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    room = asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "mixed", "guestCountHint": 30})
    a = asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Mala"})["guestId"]
    b = asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Ravi", "incompatibleGuestIds": [a]})["guestId"]
    seats = next(o["seats"] for o in room["objects"] if o["seats"])
    bad = asha.ok("POST", f"/api/events/{eid}/layout/validate-move", json={"guestId": b, "assignments": {seats[0]["seatId"]: a, seats[1]["seatId"]: b}})
    assert not bad["valid"] and bad["conflicts"][0]["message"].count("must not share a table") == 1 and len([c for c in bad["conflicts"] if c["severity"] == "hard"]) == 1
    # Every piece in the editor can be saved, including the two that used to be rejected
    extra = [{"objectId": f"o{i}", "type": t, "label": t, "x": 1, "y": 1, "width": 50, "height": 50, "capacity": 0, "seats": []} for i, t in enumerate(["square_table", "heater", "armchair", "comfort_zone"])]
    saved = asha.ok("PUT", f"/api/events/{eid}/layout", json={"objects": room["objects"] + extra, "assignments": {seats[0]["seatId"]: a, seats[1]["seatId"]: a, "ghost": b, seats[2]["seatId"]: "nobody"}, "baseVersion": room["version"]})
    assert saved["assignments"] == {seats[0]["seatId"]: a}
    asha.ok("PUT", f"/api/events/{eid}/layout", 409, json={"objects": [], "baseVersion": room["version"]})
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "lounge", "guestCountHint": 10})
    versions = asha.ok("GET", f"/api/events/{eid}/layout/versions")
    back = asha.ok("POST", f"/api/events/{eid}/layout/versions/{versions[1]['versionId']}/restore")
    assert len(back["objects"]) == len(room["objects"])


def test_organizer_edits_keep_and_clear_the_right_things():
    asha = sign_up()
    wid, vid, eid = new_wedding(asha)
    g = asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Mala", "phone": "123", "familyGroupName": "Rao"})
    assert g["attendance"][eid]["attendingStatus"] == "confirmed"
    g = asha.ok("PATCH", f"/api/guests/{g['guestId']}", json={"phone": None, "comfortPreferences": {"preferSheltered": True}})
    assert g["phone"] is None and g["familyGroupName"] == "Rao" and g["comfortPreferences"]["preferSheltered"]
    asha.ok("PATCH", f"/api/guests/{g['guestId']}", 422, json={"name": "  "})
    asha.ok("PUT", f"/api/events/{eid}/attendance", json={"updates": [{"guestId": g["guestId"], "attendingStatus": "declined"}]})
    copy = asha.ok("POST", f"/api/events/{eid}/duplicate", json={"newName": "Second evening"})
    assert asha.ok("GET", f"/api/weddings/{wid}/guests")[0]["attendance"][copy["eventId"]]["attendingStatus"] == "declined"
    asha.ok("DELETE", f"/api/venues/{vid}")
    assert all(e["venueId"] is None for e in asha.ok("GET", f"/api/weddings/{wid}/events"))
    asha.ok("DELETE", f"/api/events/{copy['eventId']}")
    asha.ok("PATCH", f"/api/weddings/{wid}", 422, json={"endDate": "2020-01-01"})
    asha.ok("POST", f"/api/weddings/{wid}/events", 422, json={"name": "Bad", "date": "tomorrow"})
    asha.ok("DELETE", f"/api/weddings/{wid}")
    asha.ok("GET", f"/api/weddings/{wid}", 404)
    assert asha.ok("GET", "/api/weddings") == []


def test_parking_counts_families_and_warns():
    asha = sign_up()
    wid, vid, eid = new_wedding(asha)
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    for i in range(3):
        visitor().ok("POST", f"/api/invite/{token}/rsvp", json=family(f"A{i}", f"B{i}", f"C{i}", events=[eid], vehicle={"mode": "car", "count": 1}))
    visitor().ok("POST", f"/api/invite/{token}/rsvp", json=family("Dropped off", events=[eid], vehicle={"mode": "car", "count": 1, "parkingRequired": False}))
    a = asha.ok("GET", f"/api/events/{eid}/parking/analysis")
    assert a["fromReplies"]["cars"] == 3 and a["remainingSpaces"]["cars"] == -1
    assert [w["code"] for w in a["warnings"]] == ["CARS_OVER_CAPACITY"]
    asha.ok("POST", f"/api/weddings/{wid}/events", json={"name": "Tea", "date": "2027-01-20", "startTime": "21:00", "endTime": "01:00", "venueId": vid})
    asha.ok("PUT", f"/api/events/{eid}/parking", json={"vehicleEstimates": {"cars": 1}, "useRsvpVehicleData": False})
    a = asha.ok("GET", f"/api/events/{eid}/parking/analysis")
    assert a["directDemand"]["cars"] == 1 and len(a["overlappingEvents"]) == 1


def test_spreadsheet_formulas_in_names_are_harmless():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "=HYPERLINK(\"http://evil\")"})
    asha.ok("POST", f"/api/events/{eid}/layout/auto-fix")
    plan(asha, eid)
    assert "\"'=HYPERLINK" in asha.ok("GET", f"/api/events/{eid}/plan.csv")


def test_demo_wedding_is_ready_to_plan():
    p = visitor()
    s = p.ok("POST", "/api/auth/demo")
    p.headers["Authorization"] = f"Bearer {s['token']}"
    o = p.ok("GET", f"/api/weddings/{s['weddingId']}/overview")
    reception = next(r for r in o["events"] if r["event"]["name"] == "Wedding Reception")
    assert o["totalGuests"] == 400 and reception["totalSeats"] == 420 and reception["people"]["confirmed"] > 340
    if repo.table.name == "local":
        for row in o["events"]:
            job = plan(p, row["event"]["eventId"], maxTimeSeconds=5)
            assert job["result"]["assignedCount"] == row["toSeat"], job


def test_demo_can_be_switched_off(monkeypatch):
    monkeypatch.setenv("DEMO_ENABLED", "false")
    assert visitor().ok("GET", "/api/health")["demo"] is False
    visitor().ok("POST", "/api/auth/demo", 404)


def test_only_one_plan_at_a_time():
    asha = sign_up()
    _, _, eid = new_wedding(asha)
    assert repo.take_lock(eid, "someone-else", 60)
    asha.ok("POST", f"/api/events/{eid}/optimize", 409, json={})
    repo.release_lock(eid, "someone-else")
    assert plan(asha, eid)["result"]["problems"][0]["code"] == "NO_TABLES"


def test_lambda_steps_match_the_local_run():
    from app import workflow
    from app.models import Job, OptimizationRequest
    from app.ids import new_id, now_iso

    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/weddings/{wid}/guests", json={"name": "Mala"})
    asha.ok("POST", f"/api/events/{eid}/layout/auto-fix")
    job = repo.save_job(Job(jobId=new_id(eid, "j"), eventId=eid, request=OptimizationRequest(maxTimeSeconds=2), createdAt=now_iso(), startedAt=int(time.time())))
    assert workflow.step_handler({"jobId": job.jobId, "step": "check"}, None)["ready"]
    workflow.step_handler({"jobId": job.jobId, "step": "solve"}, None)
    # The organizer edits the room meanwhile: the finished plan must not overwrite it
    asha.ok("PUT", f"/api/events/{eid}/layout", json={"assignments": {}})
    with pytest.raises(workflow.PlanStopped) as stopped:
        workflow.step_handler({"jobId": job.jobId, "step": "finish"}, None)
    import json as j
    workflow.step_handler({"jobId": job.jobId, "step": "fail", "error": {"Cause": j.dumps({"errorType": "PlanStopped", "errorMessage": str(stopped.value)})}}, None)
    view = asha.ok("GET", f"/api/jobs/{job.jobId}")
    assert view["status"] == "FAILED" and "room was changed" in view["error"]


def test_reasons_and_rule_check_follow_the_saved_room():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    token = asha.ok("GET", f"/api/weddings/{wid}/invitation")["token"]
    people = [{"name": "Kamala", "ageCategory": "elderly", "gender": "female", "requiresAccessibleSeat": True}, {"name": "Ravi", "gender": "male"}, {"name": "Diya", "ageCategory": "child"}]
    guest = visitor()
    receipt = guest.ok("POST", f"/api/invite/{token}/rsvp", json=family(*people, events=[eid]))
    assert [a["gender"] for a in guest.ok("GET", f"/api/reply/{receipt['editToken']}")["reply"]["attendees"]] == ["female", "male", None]
    # A guest cannot make themselves close family: the form has no such field, and it is ignored if sent
    visitor().ok("POST", f"/api/invite/{token}/rsvp", json=family({"name": "Sly", "isCloseFamily": True}, events=[eid]))
    guests = {g["name"]: g for g in asha.ok("GET", f"/api/weddings/{wid}/guests")}
    assert not guests["Sly"]["isCloseFamily"]
    gid = guests["Kamala"]["guestId"]
    assert asha.ok("PATCH", f"/api/guests/{guests['Sly']['guestId']}", json={"isCloseFamily": True})["isCloseFamily"]

    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 60})
    before = asha.ok("GET", f"/api/events/{eid}/why/{gid}")
    assert not before["seated"] and "no chair yet" in before["summary"]
    mark_wheelchair_chairs(asha, eid)
    assert plan(asha, eid)["status"] == "SUCCEEDED"
    told = asha.ok("GET", f"/api/events/{eid}/why/{gid}")
    assert told["seated"] and "Ravi" in told["summary"] and all(r["ok"] for r in told["reasons"])
    rules = {r["rule"]: r for r in asha.ok("GET", f"/api/events/{eid}/rule-check")}
    assert {2, 6, 7, 8, 10, 14} <= set(rules) and all(r["met"] == r["total"] for r in rules.values())

    # Ravi is moved to another table by hand: both answers change with the saved room
    room = asha.ok("GET", f"/api/events/{eid}/layout")
    mine = next(o for o in room["objects"] if any(room["assignments"].get(s["seatId"]) == gid for s in o["seats"]))
    other = next(s["seatId"] for o in room["objects"] if o is not mine for s in o["seats"] if s["seatId"] not in room["assignments"])
    moved = {s: g for s, g in room["assignments"].items() if g != guests["Ravi"]["guestId"]} | {other: guests["Ravi"]["guestId"]}
    asha.ok("PUT", f"/api/events/{eid}/layout", json={"assignments": moved, "baseVersion": room["version"]})
    assert {r["rule"] for r in asha.ok("GET", f"/api/events/{eid}/why/{gid}")["reasons"] if not r["ok"]} == {7, 10}
    missed = {r["rule"]: [m["name"] for m in r["missed"]] for r in asha.ok("GET", f"/api/events/{eid}/rule-check") if r["missed"]}
    assert missed[7] == ["Kamala"] and missed[8] == ["Diya"]
    asha.ok("GET", f"/api/events/{eid}/why/{gid[:-1]}x", 404)
