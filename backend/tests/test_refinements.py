import io
import os
from fastapi.testclient import TestClient
from openpyxl import load_workbook

os.environ.setdefault("RUN_JOBS_INLINE", "1")
from app.main import app  # noqa: E402

client = TestClient(app)


def _signup_and_wedding():
    res = client.post("/api/auth/register", json={"fullName": "Priya Organizer", "email": f"priya_{os.urandom(4).hex()}@example.com", "password": "StrongPassword!123"})
    assert res.status_code == 201, res.text
    token = res.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}
    w = client.post("/api/weddings", json={
        "name": "Priya & Arun",
        "startDate": "2026-12-24",
        "endDate": "2026-12-26",
        "organizerName": "Priya Organizer",
        "guestSource": "list",
    }, headers=headers)
    assert w.status_code == 201, w.text
    return headers, w.json()["weddingId"]


def test_excel_template_download_and_round_trip_upload():
    headers, wid = _signup_and_wedding()
    res = client.get(f"/api/weddings/{wid}/guests/empty-file?kind=xlsx", headers=headers)
    assert res.status_code == 200
    assert "spreadsheetml.sheet" in res.headers["content-type"]
    wb = load_workbook(io.BytesIO(res.content))
    ws = wb["Guests"]
    assert [c.value for c in ws[1]] == ["Name", "Family name", "Who"]
    ws.append(["Meera Iyer", "Iyer", "Senior citizen"])
    ws.append(["Arjun Iyer", "Iyer", "Adult"])
    buf = io.BytesIO()
    wb.save(buf)
    check = client.post(f"/api/weddings/{wid}/guests/check-file", content=buf.getvalue(), headers=headers)
    assert check.status_code == 200, check.text
    body = check.json()
    assert body["errorCount"] == 0
    assert len(body["rows"]) == 2
    assert body["rows"][0]["name"] == "Meera Iyer"


def test_duplicate_event_prevention_and_override():
    headers, wid = _signup_and_wedding()
    v = client.post(f"/api/weddings/{wid}/venues", json={
        "name": "Lotus Hall",
        "classification": "indoor",
        "seatingCapacity": 200,
    }, headers=headers)
    assert v.status_code == 201
    vid = v.json()["venueId"]

    base_ev = {
        "name": "Haldi",
        "eventType": "Haldi",
        "date": "2026-12-25",
        "startTime": "10:00",
        "endTime": "12:00",
        "venueId": vid,
        "expectedAttendance": 80,
        "rsvpEnabled": True,
    }
    first = client.post(f"/api/weddings/{wid}/events", json=base_ev, headers=headers)
    assert first.status_code == 201

    # Case & whitespace normalized duplicate at same date/time -> 409 DUPLICATE_EVENT
    dup = client.post(f"/api/weddings/{wid}/events", json={**base_ev, "name": "  haldi  "}, headers=headers)
    assert dup.status_code == 409
    assert dup.json()["code"] == "DUPLICATE_EVENT"

    # Same name on different non-overlapping time -> allowed
    evening = client.post(f"/api/weddings/{wid}/events", json={**base_ev, "startTime": "18:00", "endTime": "20:00"}, headers=headers)
    assert evening.status_code == 201

    # Explicit override -> allowed
    forced = client.post(f"/api/weddings/{wid}/events", json={**base_ev, "allowDuplicate": True}, headers=headers)
    assert forced.status_code == 201


def test_wheelchair_never_auto_placed_and_respects_organizer_choice():
    headers, wid = _signup_and_wedding()
    ev = client.post(f"/api/weddings/{wid}/events", json={
        "name": "Reception",
        "eventType": "Reception",
        "date": "2026-12-26",
        "startTime": "18:00",
        "endTime": "22:00",
        "expectedAttendance": 20,
        "rsvpEnabled": False,
    }, headers=headers)
    assert ev.status_code == 201
    eid = ev.json()["eventId"]

    # Apply template -> zero automatic wheelchair seats
    tpl = client.post(f"/api/events/{eid}/layout/apply-template", json={
        "template": "round_table",
        "guestCountHint": 20,
        "seatsPerTable": 10,
    }, headers=headers)
    assert tpl.status_code == 200
    room = tpl.json()
    assert sum(1 for o in room["objects"] for s in o["seats"] if s["isAccessible"]) == 0

    # Add wheelchair guest
    g = client.post(f"/api/weddings/{wid}/guests", json={
        "name": "Raman",
        "familyGroupName": "Iyer",
        "requiresAccessibleSeat": True,
        "answers": {eid: "confirmed"},
    }, headers=headers)
    assert g.status_code == 201
    gid = g.json()["guestId"]

    # Auto-fix must NOT place wheelchair seats automatically
    fixed = client.post(f"/api/events/{eid}/layout/auto-fix", headers=headers)
    assert fixed.status_code == 200
    assert sum(1 for o in fixed.json()["objects"] for s in o["seats"] if s["isAccessible"]) == 0

    # Optimize fails preflight with NOT_ENOUGH_ACCESSIBLE and canAutoFix=False
    opt_blocked = client.post(f"/api/events/{eid}/optimize", json={"preserveExisting": True}, headers=headers)
    assert opt_blocked.status_code == 202
    job_blocked = opt_blocked.json()
    while job_blocked["status"] in ("QUEUED", "RUNNING"):
        job_blocked = client.get(f"/api/jobs/{job_blocked['jobId']}", headers=headers).json()
    res_blocked = job_blocked["result"]
    assert res_blocked is not None
    assert res_blocked["status"] == "INFEASIBLE"
    assert res_blocked["problems"][0]["code"] == "NOT_ENOUGH_ACCESSIBLE"
    assert res_blocked["problems"][0]["canAutoFix"] is False

    # Organizer selects a specific chair on Table 2
    objects = fixed.json()["objects"]
    table2 = [o for o in objects if o["seats"]][1]
    chosen_seat_id = table2["seats"][2]["seatId"]
    table2["seats"][2]["isAccessible"] = True
    saved = client.put(f"/api/events/{eid}/layout", json={"objects": objects, "baseVersion": fixed.json()["version"]}, headers=headers)
    assert saved.status_code == 200

    # Now optimize seats Raman strictly in organizer's chosen seat
    opt_ok = client.post(f"/api/events/{eid}/optimize", json={"preserveExisting": False}, headers=headers)
    assert opt_ok.status_code == 202
    job_ok = opt_ok.json()
    while job_ok["status"] in ("QUEUED", "RUNNING"):
        job_ok = client.get(f"/api/jobs/{job_ok['jobId']}", headers=headers).json()
    res_ok = job_ok["result"]
    assert res_ok is not None
    assert res_ok["status"] in ("OPTIMAL", "FEASIBLE")
    assigned = {a["guestId"]: a["seatId"] for a in res_ok["assignments"]}
    assert assigned[gid] == chosen_seat_id


def _run_optimize(eid: str, headers: dict, preserve_existing: bool = False, preview_only: bool = False) -> dict:
    opt = client.post(
        f"/api/events/{eid}/optimize",
        json={"preserveExisting": preserve_existing, "previewOnly": preview_only},
        headers=headers,
    )
    assert opt.status_code == 202, opt.text
    job = opt.json()
    while job["status"] in ("QUEUED", "RUNNING"):
        job = client.get(f"/api/jobs/{job['jobId']}", headers=headers).json()
    assert job["status"] == "SUCCEEDED", job
    return job["result"]


def _setup_event_with_room(headers: dict, wid: str, seats_count: int = 16, seats_per_table: int = 8) -> str:
    ev = client.post(f"/api/weddings/{wid}/events", json={
        "name": "Reception",
        "eventType": "Reception",
        "date": "2026-12-26",
        "startTime": "18:00",
        "endTime": "22:00",
        "expectedAttendance": seats_count,
        "rsvpEnabled": True,
    }, headers=headers)
    assert ev.status_code == 201, ev.text
    eid = ev.json()["eventId"]
    tpl = client.post(f"/api/events/{eid}/layout/apply-template", json={
        "template": "round_table",
        "guestCountHint": seats_count,
        "seatsPerTable": seats_per_table,
    }, headers=headers)
    assert tpl.status_code == 200, tpl.text
    return eid


def test_manual_same_family_name_not_auto_grouped_and_qr_family_explicitly_grouped():
    from app.models import Guest
    from app.solver.rules import family_key

    headers, wid = _signup_and_wedding()
    eid = _setup_event_with_room(headers, wid)

    # Scenario 5: 4 manual guests sharing familyGroupName "Sharma" without explicit grouping
    manual_ids = []
    for name in ["Aarav Sharma", "Neha Sharma", "Karan Sharma", "Meera Sharma"]:
        g = client.post(f"/api/weddings/{wid}/guests", json={
            "name": name,
            "familyGroupName": "Sharma",
            "answers": {eid: "confirmed"},
        }, headers=headers)
        assert g.status_code == 201, g.text
        data = g.json()
        assert data["familyGroupId"] is None
        manual_ids.append(data["guestId"])

    guests_all = client.get(f"/api/weddings/{wid}/guests", headers=headers).json()
    manual_models = [Guest(**g) for g in guests_all if g["guestId"] in manual_ids]
    keys = {family_key(m) for m in manual_models}
    assert len(keys) == 4, "Manual guests with same familyGroupName must NOT be grouped automatically"

    # Bulk upload also must not auto-group by familyGroupName
    bulk = client.post(f"/api/weddings/{wid}/guests/bulk", json={
        "guests": [
            {"name": "Rohan Patel", "familyGroupName": "Patel", "ageCategory": "adult"},
            {"name": "Sita Patel", "familyGroupName": "Patel", "ageCategory": "adult"},
        ]
    }, headers=headers)
    assert bulk.status_code == 201, bulk.text
    assert bulk.json()["added"] == 2
    guests_after_bulk = client.get(f"/api/weddings/{wid}/guests", headers=headers).json()
    patel_models = [Guest(**g) for g in guests_after_bulk if g.get("familyGroupName") == "Patel"]
    assert len(patel_models) == 2
    assert all(m.familyGroupId is None for m in patel_models)
    assert len({family_key(m) for m in patel_models}) == 2

    # Scenario 4: QR registration of 4 family members with familyTogether=True -> explicit shared familyGroupId
    inv_res = client.get(f"/api/weddings/{wid}/invitation", headers=headers)
    assert inv_res.status_code == 200, inv_res.text
    token = inv_res.json()["token"]
    qr_res = client.post(f"/api/invite/{token}/rsvp", json={
        "submissionId": "qr-nair-family-1",
        "attending": True,
        "eventIds": [eid],
        "contactPhone": "+91 9876543210",
        "attendees": [
            {"name": "Vikram Nair", "ageCategory": "adult", "requiresAccessibleSeat": False},
            {"name": "Ananya Nair", "ageCategory": "adult", "requiresAccessibleSeat": False},
            {"name": "Rhea Nair", "ageCategory": "child", "requiresAccessibleSeat": False},
            {"name": "Dev Nair", "ageCategory": "elderly", "requiresAccessibleSeat": False},
        ],
        "vehicle": {"mode": "car", "count": 1, "parkingRequired": True, "accessibleTransport": False},
        "preferences": {"warmZone": False, "familyTogether": True},
    })
    assert qr_res.status_code == 201, qr_res.text
    receipt = qr_res.json()

    # Check guests created via QR have one explicit shared familyGroupId (partyId)
    all_after_qr = client.get(f"/api/weddings/{wid}/guests", headers=headers).json()
    nairs = [Guest(**g) for g in all_after_qr if "Nair" in g["name"]]
    assert len(nairs) == 4
    qr_family_ids = {m.familyGroupId for m in nairs}
    assert len(qr_family_ids) == 1 and None not in qr_family_ids
    assert len({family_key(m) for m in nairs}) == 1

    # Editing QR registration (adding 5th family member) preserves the explicit group
    qr_edit = client.put(f"/api/reply/{receipt['editToken']}", json={
        "attending": True,
        "eventIds": [eid],
        "contactPhone": "+91 9876543210",
        "attendees": [
            {"guestId": nairs[0].guestId, "name": "Vikram Nair", "ageCategory": "adult", "requiresAccessibleSeat": False},
            {"guestId": nairs[1].guestId, "name": "Ananya Nair", "ageCategory": "adult", "requiresAccessibleSeat": False},
            {"guestId": nairs[2].guestId, "name": "Rhea Nair", "ageCategory": "child", "requiresAccessibleSeat": False},
            {"guestId": nairs[3].guestId, "name": "Dev Nair", "ageCategory": "elderly", "requiresAccessibleSeat": False},
            {"name": "Lakshmi Nair", "ageCategory": "elderly", "requiresAccessibleSeat": False},
        ],
        "vehicle": {"mode": "car", "count": 1, "parkingRequired": True, "accessibleTransport": False},
        "preferences": {"warmZone": False, "familyTogether": True},
    })
    assert qr_edit.status_code == 200, qr_edit.text
    nairs_after_edit = [Guest(**g) for g in client.get(f"/api/weddings/{wid}/guests", headers=headers).json() if "Nair" in g["name"]]
    assert len(nairs_after_edit) == 5
    assert {m.familyGroupId for m in nairs_after_edit} == qr_family_ids


def test_custom_constraints_persistent_reminders_preview_and_safe_failure():
    headers, wid = _signup_and_wedding()
    eid = _setup_event_with_room(headers, wid, seats_count=16, seats_per_table=8)

    # Seat initial guests cleanly
    g1 = client.post(f"/api/weddings/{wid}/guests", json={
        "name": "Ravi Rao",
        "category": "vip",
        "ageCategory": "elderly",
        "answers": {eid: "confirmed"},
    }, headers=headers).json()["guestId"]
    g2 = client.post(f"/api/weddings/{wid}/guests", json={
        "name": "Anita Rao",
        "category": "friend",
        "answers": {eid: "confirmed"},
    }, headers=headers).json()["guestId"]

    res1 = _run_optimize(eid, headers, preserve_existing=False, preview_only=False)
    assert res1["status"] in ("OPTIMAL", "FEASIBLE")
    assert res1["assignedCount"] == 2
    saved_before = client.get(f"/api/events/{eid}/layout", headers=headers).json()["assignments"]
    assert len(saved_before) == 2

    # Scenario 1: Add guest who is declined / uninvited -> existing seating & reminder remain clean
    client.post(f"/api/weddings/{wid}/guests", json={
        "name": "Declined Guest",
        "answers": {eid: "declined"},
    }, headers=headers)
    assert client.get(f"/api/events/{eid}/layout", headers=headers).json()["assignments"] == saved_before
    st_declined = client.get(f"/api/events/{eid}/plan-status", headers=headers).json()
    assert st_declined["reminderState"] == "none"

    # Scenario 2 & 3: Add custom constraint to existing guest + add new confirmed guest with custom constraint
    upd = client.patch(f"/api/guests/{g2}", json={
        "customConstraints": [
            {"constraintId": "c1", "text": "Needs quiet corner away from speakers", "resolved": False},
        ],
    }, headers=headers)
    assert upd.status_code == 200, upd.text
    assert len(upd.json()["customConstraints"]) == 1

    # Existing seating MUST NOT disappear
    assert client.get(f"/api/events/{eid}/layout", headers=headers).json()["assignments"] == saved_before

    # Reminder must be persistent across subsequent plan-status and overview fetches (Scenario 8)
    st_req = client.get(f"/api/events/{eid}/plan-status", headers=headers).json()
    assert st_req["reminderState"] == "required"
    assert any("custom guest constraint" in w.lower() for w in st_req["warnings"])
    ov = client.get(f"/api/weddings/{wid}/overview", headers=headers).json()
    assert ov["events"][0]["plan"]["reminderState"] == "required"

    # Scenario 9: Dismiss / Ignore preserves existing seating & sets reminderState='ignored'
    ign = client.post(f"/api/events/{eid}/reminder", json={"action": "dismiss"}, headers=headers)
    assert ign.status_code == 200, ign.text
    assert ign.json()["reminderState"] == "ignored"
    assert client.get(f"/api/events/{eid}/layout", headers=headers).json()["assignments"] == saved_before
    assert client.get(f"/api/events/{eid}/plan-status", headers=headers).json()["reminderState"] == "ignored"

    # Delete reminder
    dlt = client.post(f"/api/events/{eid}/reminder", json={"action": "delete"}, headers=headers)
    assert dlt.status_code == 200, dlt.text
    assert dlt.json()["reminderState"] == "deleted"

    # Scenario 6 & 7: Configure global VIP/elderly preferences & custom organiser rule -> reactivates reminder
    rules_res = client.put(f"/api/events/{eid}/rules", json={
        "priorities": {
            "familyTogether": "high",
            "warmSeats": "normal",
            "shortWalk": "high",
            "hostsNearStage": "normal",
            "keepSeats": "high",
            "prioritiseVip": True,
            "wheelchairAtOrganizerLocations": True,
            "prioritiseElderlyComfort": True,
            "elderlyWarmAreas": True,
            "respectExplicitFamilyGroups": True,
            "accessibleNearFacilities": True,
            "reserveDesignatedAreas": True,
            "respectCapacity": True,
            "avoidRestrictedAreas": True,
        },
        "customRules": [
            {
                "ruleId": "cr1",
                "name": "Separate Ravi & Anita",
                "description": "Keep apart across tables",
                "targetType": "guest",
                "targetValue": g1,
                "action": "apart_from_guest",
                "actionTargetId": g2,
                "priority": "must",
                "enabled": True,
            },
            {
                "ruleId": "cr2",
                "name": "Photographer line of sight",
                "description": "Leave gap near backdrop",
                "targetType": "vip",
                "targetValue": "",
                "action": "custom",
                "priority": "normal",
                "enabled": True,
            },
        ],
    }, headers=headers)
    assert rules_res.status_code == 200, rules_res.text
    st_after_rules = client.get(f"/api/events/{eid}/plan-status", headers=headers).json()
    assert st_after_rules["reminderState"] == "required"
    assert any("custom rule" in w.lower() or "attention" in w.lower() for w in st_after_rules["warnings"])

    # Scenario 11 (Preview before apply): previewOnly=True does NOT alter saved layout.assignments
    preview = _run_optimize(eid, headers, preserve_existing=False, preview_only=True)
    assert preview["status"] in ("OPTIMAL", "FEASIBLE")
    assert len(preview["assignments"]) == 2
    assert any("custom constraint" in s.lower() or "custom rule" in s.lower() for s in preview["stillOpen"])
    # Saved DB assignments must remain unchanged until confirmed!
    assert client.get(f"/api/events/{eid}/layout", headers=headers).json()["assignments"] == saved_before

    # Verify the custom apart_from_guest rule actually separated g1 & g2 in the proposed assignments
    by_guest = {a["guestId"]: a["objectId"] for a in preview["assignments"]}
    assert by_guest[g1] != by_guest[g2]

    # Scenario 10: Impossible constraint (wheelchair guest with 0 wheelchair seats) fails safely without wiping DB layout
    wg = client.post(f"/api/weddings/{wid}/guests", json={
        "name": "Wheelchair Guest",
        "requiresAccessibleSeat": True,
        "answers": {eid: "confirmed"},
    }, headers=headers).json()["guestId"]
    impossible_preview = _run_optimize(eid, headers, preserve_existing=False, preview_only=True)
    assert impossible_preview["status"] == "INFEASIBLE"
    # Existing saved seating is STILL completely preserved!
    assert client.get(f"/api/events/{eid}/layout", headers=headers).json()["assignments"] == saved_before

    # While Wheelchair Guest remains unseated, even after applying the 2-guest plan the reminder remains active
    room_now = client.get(f"/api/events/{eid}/layout", headers=headers).json()
    applied_map = {a["seatId"]: a["guestId"] for a in preview["assignments"]}
    put_res = client.put(f"/api/events/{eid}/layout", json={
        "assignments": applied_map,
        "baseVersion": room_now["version"],
    }, headers=headers)
    assert put_res.status_code == 200, put_res.text
    versions = client.get(f"/api/events/{eid}/layout/versions", headers=headers).json()
    assert len(versions) >= 1
    still_needed = client.post(f"/api/events/{eid}/keep-seats", headers=headers)
    assert still_needed.status_code == 200, still_needed.text
    assert still_needed.json()["reminderState"] == "required"

    # Once Wheelchair Guest is removed (or seated cleanly), keep-seats clears the reminder cleanly
    assert client.delete(f"/api/guests/{wg}", headers=headers).status_code == 200
    keep_res = client.post(f"/api/events/{eid}/keep-seats", headers=headers)
    assert keep_res.status_code == 200, keep_res.text
    assert keep_res.json()["reminderState"] == "none"


def test_custom_and_multilingual_invitation_greeting_and_message():
    headers, wid = _signup_and_wedding()
    eid = _setup_event_with_room(headers, wid)
    inv_res = client.get(f"/api/weddings/{wid}/invitation", headers=headers)
    assert inv_res.status_code == 200
    token = inv_res.json()["token"]

    # Default invitation has no custom greeting override (null -> frontend falls back to "Warm greetings!")
    pub_default = client.get(f"/api/invite/{token}")
    assert pub_default.status_code == 200, pub_default.text
    assert pub_default.json()["wedding"]["greeting"] is None

    # Save a multilingual / custom greeting and welcome message
    upd = client.patch(f"/api/weddings/{wid}", json={
        "inviteGreeting": "नमस्ते!",
        "inviteMessage": "With the blessings of our elders, please join us for our wedding!",
    }, headers=headers)
    assert upd.status_code == 200, upd.text
    assert upd.json()["inviteGreeting"] == "नमस्ते!"

    # Public QR invitation reflects the chosen greeting and message
    pub_custom = client.get(f"/api/invite/{token}")
    assert pub_custom.status_code == 200
    assert pub_custom.json()["wedding"]["greeting"] == "नमस्ते!"
    assert "blessings of our elders" in pub_custom.json()["wedding"]["message"]

    # Personal guest link also receives the updated greeting
    client.post(f"/api/weddings/{wid}/guests", json={"name": "Kavya Menon", "answers": {eid: "not_responded"}}, headers=headers)
    att = client.get(f"/api/events/{eid}/attendance", headers=headers).json()
    personal_token = att[0]["rsvpToken"]
    pers = client.get(f"/api/rsvp/{personal_token}")
    assert pers.status_code == 200
    assert pers.json()["wedding"]["greeting"] == "नमस्ते!"

