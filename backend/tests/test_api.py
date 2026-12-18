"""The whole product through its API, on both storage engines (SQLite and DynamoDB)."""
import os
import time
import uuid

import boto3
import pytest
from fastapi.testclient import TestClient
from moto import mock_aws

from app import repo as repo_module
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


def sign_up(name="asha"):
    p = visitor()
    s = p.ok("POST", "/api/auth/register", json={"name": "Asha Planner", "username": f"{name}-{uuid.uuid4().hex[:6]}", "password": "correct horse"})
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
    assert steps == {"event": True, "venue": True, "tables": False, "guests": False, "plan": False, "publish": False}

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
    assert all(s["done"] for s in asha.ok("GET", f"/api/weddings/{wid}/overview")["steps"])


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
    ids = {"wedding_id": wid, "event_id": eid, "venue_id": vid, "guest_id": gid, "party_id": pid, "job_id": f"{eid}-j0123456789", "version_id": f"{eid}-s0123456789", "action": "replace"}
    public = ("/api/auth/", "/api/invite/", "/api/reply/", "/api/rsvp/", "/api/health")
    couple_may = {"/api/auth/me", "/api/weddings/{wedding_id}", "/api/weddings/{wedding_id}/overview", "/api/weddings/{wedding_id}/events", "/api/weddings/{wedding_id}/venues",
                  "/api/weddings/{wedding_id}/parties", "/api/weddings/{wedding_id}/invitation", "/api/events/{event_id}/plan", "/api/events/{event_id}/plan.csv",
                  "/api/events/{event_id}/parking", "/api/events/{event_id}/parking/analysis"}
    checked = 0
    for path, methods in app.openapi()["paths"].items():
        if path.startswith(public):
            continue
        for method in methods:
            url = path.format(**ids)
            assert visitor().request(method, url, json={}).status_code == 401, (method, path)
            if "{" in path:
                assert other.request(method, url, json={}).status_code == 404, (method, path)
            if not (method == "get" and path in couple_may):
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
    visitor().ok("POST", "/api/auth/register", 409, json={"name": "Copy", "username": asha.username.upper(), "password": "longenough"})
    short = visitor().ok("POST", "/api/auth/register", 422, json={"name": "Copy", "username": "someone", "password": "short"})
    assert "password" in short["detail"]
    for _ in range(10):
        visitor().ok("POST", "/api/auth/login", 401, json={"username": asha.username, "password": "wrong"})
    visitor().ok("POST", "/api/auth/login", 429, json={"username": asha.username, "password": "correct horse"})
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
    asha.ok("POST", f"/api/weddings/{wid}/couple-login", 409, json={"username": asha.username})


def test_shortage_is_explained_then_fixed_with_one_button():
    asha = sign_up()
    wid, _, eid = new_wedding(asha)
    asha.ok("POST", f"/api/events/{eid}/layout/apply-template", json={"template": "round_table", "guestCountHint": 10})
    asha.ok("POST", f"/api/weddings/{wid}/guests/bulk", json={"guests": [{"name": f"Guest {i}", "requiresAccessibleSeat": i < 4} for i in range(35)]})
    result = plan(asha, eid)["result"]
    assert result["status"] == "INFEASIBLE" and all(p["canAutoFix"] for p in result["problems"])
    assert asha.ok("GET", f"/api/events/{eid}/layout")["assignments"] == {}, "a failed plan is never saved"
    asha.ok("POST", f"/api/events/{eid}/layout/auto-fix")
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
