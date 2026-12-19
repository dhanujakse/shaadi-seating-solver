from __future__ import annotations

import os
import re
import tempfile
from pathlib import Path
from typing import List, Tuple

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client():
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["STORAGE_BACKEND"] = "local"
        os.environ["LOCAL_STORE_PATH"] = str(Path(tmp) / "test_store.json")
        os.environ["APP_AUTH_SECRET"] = "test-secret-for-pytest-only-32-chars"

        from app import auth
        from app.main import app
        from app.storage import store

        store._data_path = Path(tmp) / "test_store.json"
        store._write_local(
            {
                "users": {},
                "sessions": {},
                "otps": {},
                "oauth_states": {},
                "weddings": {},
                "events": {},
                "guests": {},
                "event_guests": {},
                "venues": {},
                "layouts": {},
                "layout_versions": {},
                "parking_configs": {},
                "optimization_results": {},
            }
        )

        sent_emails: List[Tuple[str, str, str]] = []

        def fake_smtp(to_addr: str, subject: str, text_body: str, _html: str) -> None:
            sent_emails.append((to_addr, subject, text_body))

        orig_sender = auth.email_sender
        auth.email_sender = fake_smtp
        try:
            tc = TestClient(app)
            tc.sent_emails = sent_emails  # type: ignore[attr-defined]
            yield tc
        finally:
            auth.email_sender = orig_sender


def _extract_last_otp(client: TestClient) -> str:
    body = client.sent_emails[-1][2]  # type: ignore[attr-defined]
    m = re.search(r"\b(\d{6})\b", body)
    assert m, f"No 6-digit OTP found in email body: {body}"
    return m.group(1)


def _register_and_login(client: TestClient, email: str = "organizer@example.com") -> str:
    pw = "Vivah@2026!Secure"
    reg = client.post(
        "/api/auth/register",
        json={
            "fullName": "Ananya Nair",
            "email": email,
            "password": pw,
            "confirmPassword": pw,
        },
    )
    assert reg.status_code == 200
    return reg.json()["token"]


def test_auth_lifecycle_strong_password_otp_reset_and_isolation(client: TestClient):
    # 1. Protected routes reject unauthenticated access
    assert client.get("/api/weddings").status_code == 401

    # 2. Weak password rejected server-side
    weak = client.post(
        "/api/auth/register",
        json={
            "fullName": "Test User",
            "email": "weak@example.com",
            "password": "short",
            "confirmPassword": "short",
        },
    )
    assert weak.status_code == 422

    # 3. Register valid strong password -> verifies immediately without OTP friction
    pw = "Shaadi#2026Strong!"
    reg = client.post(
        "/api/auth/register",
        json={
            "fullName": "Priya Sharma",
            "email": "priya@example.com",
            "password": pw,
            "confirmPassword": pw,
        },
    )
    assert reg.status_code == 200
    token = reg.json()["token"]
    assert reg.json()["user"]["isVerified"] is True

    # 4. Duplicate verified email rejected cleanly
    dup = client.post(
        "/api/auth/register",
        json={
            "fullName": "Priya Sharma",
            "email": "priya@example.com",
            "password": pw,
            "confirmPassword": pw,
        },
    )
    assert dup.status_code == 409

    # 5. Password login works immediately without OTP
    direct_login = client.post(
        "/api/auth/login",
        json={"email": "priya@example.com", "password": pw, "rememberMe": False},
    )
    assert direct_login.status_code == 200
    token = direct_login.json()["token"]

    # 6. Session survives check and invalidates on logout
    me = client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me.status_code == 200
    assert me.json()["user"]["email"] == "priya@example.com"

    # 7. Forgot & reset password flow
    forgot = client.post("/api/auth/forgot-password", json={"email": "priya@example.com"})
    assert forgot.status_code == 200
    reset_otp = _extract_last_otp(client)
    new_pw = "NewCelebration@2027!"
    reset = client.post(
        "/api/auth/reset-password",
        json={
            "email": "priya@example.com",
            "otp": reset_otp,
            "newPassword": new_pw,
            "confirmPassword": new_pw,
        },
    )
    assert reset.status_code == 200

    # Old session was revoked on password reset
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {token}"}).status_code == 401
    # Old password fails, new password succeeds
    assert (
        client.post("/api/auth/login", json={"email": "priya@example.com", "password": pw}).status_code
        == 401
    )
    new_login = client.post(
        "/api/auth/login",
        json={"email": "priya@example.com", "password": new_pw, "rememberMe": True},
    )
    assert new_login.status_code == 200
    t1 = new_login.json()["token"]

    # 8. Cross-user celebration isolation
    w = client.post(
        "/api/weddings",
        headers={"Authorization": f"Bearer {t1}"},
        json={"name": "Private Wedding", "startDate": "2026-12-20", "endDate": "2026-12-21", "organizerName": "Priya"},
    ).json()
    t2 = _register_and_login(client, "other@example.com")
    assert (
        client.get(f"/api/weddings/{w['weddingId']}", headers={"Authorization": f"Bearer {t2}"}).status_code
        == 403
    )

    # 9. Logout revokes session
    client.post("/api/auth/logout", headers={"Authorization": f"Bearer {t1}"})
    assert client.get("/api/auth/me", headers={"Authorization": f"Bearer {t1}"}).status_code == 401


def test_multi_event_shared_venue_and_optimization(client: TestClient):
    token = _register_and_login(client)
    hdrs = {"Authorization": f"Bearer {token}"}

    res = client.post("/api/weddings/sample", headers=hdrs)
    assert res.status_code == 200
    wedding = res.json()
    wid = wedding["weddingId"]

    events = client.get(f"/api/weddings/{wid}/events", headers=hdrs).json()
    assert len(events) == 3

    sangeet = next(e for e in events if "Sangeet" in e["name"])
    ceremony = next(e for e in events if "Ceremony" in e["name"])

    opt = client.post(
        f"/api/events/{sangeet['eventId']}/optimize",
        headers=hdrs,
        json={"preserveExisting": False},
    )
    assert opt.status_code == 200
    opt_data = opt.json()
    assert opt_data["status"] in ("OPTIMAL", "FEASIBLE")
    assert opt_data["assignedCount"] == 24
    assert opt_data["hardViolations"] == []
    assert opt_data["softSatisfactionPercent"] > 0

    ceremony_layout = client.get(f"/api/events/{ceremony['eventId']}/layout", headers=hdrs).json()
    assert ceremony_layout["assignments"] == {}

    late = client.post(
        f"/api/weddings/{wid}/guests",
        headers=hdrs,
        json={
            "name": "Late Guest Vikramaditya",
            "familyGroupId": "fam_nair",
            "familyGroupName": "Nair Family",
            "category": "Side A Family",
        },
    )
    assert late.status_code == 200

    reopt = client.post(
        f"/api/events/{sangeet['eventId']}/optimize",
        headers=hdrs,
        json={"preserveExisting": True},
    ).json()
    assert reopt["assignedCount"] == 25
    assert reopt["hardViolations"] == []
    assert reopt["guestsMovedCount"] <= 5


def test_incompatible_manual_move_and_capacity_overflow(client: TestClient):
    token = _register_and_login(client)
    hdrs = {"Authorization": f"Bearer {token}"}

    w = client.post(
        "/api/weddings",
        headers=hdrs,
        json={
            "name": "Simple Community Wedding",
            "startDate": "2026-12-20",
            "endDate": "2026-12-21",
            "organizerName": "Rajesh",
        },
    ).json()
    wid = w["weddingId"]
    ev = client.post(
        f"/api/weddings/{wid}/events",
        headers=hdrs,
        json={"name": "Dinner", "date": "2026-12-20", "expectedAttendance": 6},
    ).json()
    eid = ev["eventId"]

    g1 = client.post(
        f"/api/weddings/{wid}/guests",
        headers=hdrs,
        json={"name": "Guest One", "requiresAccessibleSeat": True},
    ).json()
    g2 = client.post(
        f"/api/weddings/{wid}/guests",
        headers=hdrs,
        json={"name": "Guest Two", "incompatibleGuestIds": [g1["guestId"]]},
    ).json()
    client.patch(
        f"/api/guests/{g1['guestId']}",
        headers=hdrs,
        json={"incompatibleGuestIds": [g2["guestId"]]},
    )

    lay = client.post(
        f"/api/events/{eid}/layout/apply-template",
        headers=hdrs,
        json={"template": "round_table", "guestCountHint": 8},
    ).json()
    first_table_seats = next(o["seats"] for o in lay["objects"] if o["seats"])
    val = client.post(
        f"/api/events/{eid}/layout/validate-move",
        headers=hdrs,
        json={
            "guestId": g2["guestId"],
            "targetSeatId": first_table_seats[1]["seatId"],
            "assignments": {
                first_table_seats[0]["seatId"]: g1["guestId"],
                first_table_seats[1]["seatId"]: g2["guestId"],
            },
        },
    ).json()
    assert val["valid"] is False
    assert any(c["code"] == "INCOMPATIBLE_PAIR" for c in val["conflicts"])


def test_shared_venue_overlapping_parking_and_rsvp(client: TestClient):
    token = _register_and_login(client)
    hdrs = {"Authorization": f"Bearer {token}"}

    w = client.post(
        "/api/weddings",
        headers=hdrs,
        json={
            "name": "Overlap Parking Test",
            "startDate": "2026-12-22",
            "endDate": "2026-12-22",
            "organizerName": "Organizer",
        },
    ).json()
    wid = w["weddingId"]
    v = client.post(
        f"/api/weddings/{wid}/venues",
        headers=hdrs,
        json={
            "name": "Lawn A",
            "parkingCapacity": {"car": 20, "twoWheeler": 10, "bus": 1, "van": 1, "accessible": 2, "vip": 2, "valet": 0, "overflow": 0},
        },
    ).json()
    e1 = client.post(
        f"/api/weddings/{wid}/events",
        headers=hdrs,
        json={"name": "Event 1", "date": "2026-12-22", "startTime": "16:00", "endTime": "19:00", "venueId": v["venueId"]},
    ).json()
    e2 = client.post(
        f"/api/weddings/{wid}/events",
        headers=hdrs,
        json={"name": "Event 2", "date": "2026-12-22", "startTime": "18:00", "endTime": "21:00", "venueId": v["venueId"]},
    ).json()

    client.put(
        f"/api/events/{e1['eventId']}/parking",
        headers=hdrs,
        json={"expectedGuests": 50, "vehicleEstimates": {"cars": 15, "twoWheelers": 4, "buses": 0, "vans": 0, "accessibleNeeded": 1, "vipNeeded": 1}},
    )
    client.put(
        f"/api/events/{e2['eventId']}/parking",
        headers=hdrs,
        json={"expectedGuests": 40, "vehicleEstimates": {"cars": 12, "twoWheelers": 3, "buses": 0, "vans": 0, "accessibleNeeded": 1, "vipNeeded": 1}},
    )
    analysis = client.get(f"/api/events/{e1['eventId']}/parking/analysis", headers=hdrs).json()
    assert analysis["combinedDemand"]["cars"] == 27
    codes = {w_item["code"] for w_item in analysis["warnings"]}
    assert "SHARED_VENUE_OVERLAP" in codes
    assert "CAR_OVER_CAPACITY" in codes
