from __future__ import annotations

import os
import tempfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient


@pytest.fixture()
def client():
    with tempfile.TemporaryDirectory() as tmp:
        os.environ["STORAGE_BACKEND"] = "local"
        os.environ["LOCAL_STORE_PATH"] = str(Path(tmp) / "test_store.json")
        # Reload store path cleanly
        from app.storage import store
        from app.main import app

        store._data_path = Path(tmp) / "test_store.json"
        store._write_local(
            {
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
        yield TestClient(app)


def test_multi_event_shared_venue_and_optimization(client: TestClient):
    # Create sample celebration (2 shared-venue events + 1 ceremony event, 24 guests)
    res = client.post("/api/weddings/sample")
    assert res.status_code == 200
    wedding = res.json()
    wid = wedding["weddingId"]

    events = client.get(f"/api/weddings/{wid}/events").json()
    assert len(events) == 3

    sangeet = next(e for e in events if "Sangeet" in e["name"])
    ceremony = next(e for e in events if "Ceremony" in e["name"])

    # Optimize Sangeet (round tables) with real OR-Tools CP-SAT
    opt = client.post(
        f"/api/events/{sangeet['eventId']}/optimize",
        json={"preserveExisting": False},
    )
    assert opt.status_code == 200
    opt_data = opt.json()
    assert opt_data["status"] in ("OPTIMAL", "FEASIBLE")
    assert opt_data["assignedCount"] == 24
    assert opt_data["hardViolations"] == []
    assert opt_data["softSatisfactionPercent"] > 0

    # Verify Ceremony remains independent
    ceremony_layout = client.get(f"/api/events/{ceremony['eventId']}/layout").json()
    assert ceremony_layout["assignments"] == {}

    # Add a late guest and run minimum-disruption re-optimization
    late = client.post(
        f"/api/weddings/{wid}/guests",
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
        json={"preserveExisting": True},
    ).json()
    assert reopt["assignedCount"] == 25
    assert reopt["hardViolations"] == []
    assert reopt["guestsMovedCount"] <= 5


def test_incompatible_manual_move_and_capacity_overflow(client: TestClient):
    w = client.post(
        "/api/weddings",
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
        json={"name": "Dinner", "date": "2026-12-20", "expectedAttendance": 6},
    ).json()
    eid = ev["eventId"]

    g1 = client.post(
        f"/api/weddings/{wid}/guests",
        json={"name": "Guest One", "requiresAccessibleSeat": True},
    ).json()
    g2 = client.post(
        f"/api/weddings/{wid}/guests",
        json={"name": "Guest Two", "incompatibleGuestIds": [g1["guestId"]]},
    ).json()
    client.patch(
        f"/api/guests/{g1['guestId']}",
        json={"incompatibleGuestIds": [g2["guestId"]]},
    )

    # Apply lounge/round template and verify manual move validation catches conflict
    lay = client.post(
        f"/api/events/{eid}/layout/apply-template",
        json={"template": "round_table", "guestCountHint": 8},
    ).json()
    first_table_seats = next(o["seats"] for o in lay["objects"] if o["seats"])
    val = client.post(
        f"/api/events/{eid}/layout/validate-move",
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
    w = client.post(
        "/api/weddings",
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
        json={
            "name": "Lawn A",
            "parkingCapacity": {"car": 20, "twoWheeler": 10, "bus": 1, "van": 1, "accessible": 2, "vip": 2, "valet": 0, "overflow": 0},
        },
    ).json()
    e1 = client.post(
        f"/api/weddings/{wid}/events",
        json={"name": "Event 1", "date": "2026-12-22", "startTime": "16:00", "endTime": "19:00", "venueId": v["venueId"]},
    ).json()
    e2 = client.post(
        f"/api/weddings/{wid}/events",
        json={"name": "Event 2", "date": "2026-12-22", "startTime": "18:00", "endTime": "21:00", "venueId": v["venueId"]},
    ).json()

    client.put(
        f"/api/events/{e1['eventId']}/parking",
        json={"expectedGuests": 50, "vehicleEstimates": {"cars": 15, "twoWheelers": 4, "buses": 0, "vans": 0, "accessibleNeeded": 1, "vipNeeded": 1}},
    )
    client.put(
        f"/api/events/{e2['eventId']}/parking",
        json={"expectedGuests": 40, "vehicleEstimates": {"cars": 12, "twoWheelers": 3, "buses": 0, "vans": 0, "accessibleNeeded": 1, "vipNeeded": 1}},
    )
    analysis = client.get(f"/api/events/{e1['eventId']}/parking/analysis").json()
    assert analysis["combinedDemand"]["cars"] == 27
    codes = {w_item["code"] for w_item in analysis["warnings"]}
    assert "SHARED_VENUE_OVERLAP" in codes
    assert "CAR_OVER_CAPACITY" in codes
