from __future__ import annotations

import uuid
from datetime import datetime, timezone

from .models import (
    ComfortPreferences,
    Event,
    EventGuest,
    Guest,
    Layout,
    ParkingCapacity,
    ParkingConfig,
    VehicleEstimates,
    Venue,
    VenueZone,
    Wedding,
)
from .storage import Store
from .templates import generate_template_objects


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def create_sample_celebration(store: Store, owner_user_id: str | None = None) -> Wedding:
    """Create a realistic, culturally inclusive multi-event Indian wedding celebration."""
    now = _now()
    wid = _uid("wed")
    wedding = Wedding(
        weddingId=wid,
        ownerUserId=owner_user_id,
        name="Meera & Kabir — Winter Courtyard Celebrations",
        coupleOrFamilyNames="Meera Nair & Kabir Malhotra",
        startDate="2026-12-26",
        endDate="2026-12-28",
        organizerName="Ananya Nair & Family",
        description="Three-day celebration across an outdoor winter courtyard and an indoor community hall.",
        customGroupLabels=[
            "Side A Family",
            "Side B Family",
            "Close Friends",
            "Relatives",
            "Elderly",
            "VIP",
            "Children",
        ],
        createdAt=now,
        updatedAt=now,
    )
    store.save_wedding(wedding)

    # Two venues: 1 outdoor/hybrid courtyard (shared by Mehendi & Sangeet), 1 indoor community hall
    v1_id = _uid("ven")
    courtyard = Venue(
        venueId=v1_id,
        weddingId=wid,
        name="Gulmohar Heritage Courtyard",
        venueType="outdoor_lawn",
        widthFt=95,
        lengthFt=70,
        classification="hybrid",
        seatingCapacity=160,
        floorsOrSections=2,
        accessibilitySummary="Step-free ramp at main entrance leading to covered pavilion.",
        zones=[
            VenueZone(zoneId="z_cov", name="Covered Pavilion", zoneType="seating", comfortType="covered", x=80, y=135, width=530, height=430),
            VenueZone(zoneId="z_lawn", name="Open Garden Lounge", zoneType="lounge", comfortType="outdoor_exposed", x=635, y=135, width=305, height=430),
        ],
        parkingCapacity=ParkingCapacity(car=32, twoWheeler=25, bus=2, van=3, accessible=4, vip=4, valet=8, overflow=12),
        createdAt=now,
        updatedAt=now,
    )
    store.save_venue(courtyard)

    v2_id = _uid("ven")
    hall = Venue(
        venueId=v2_id,
        weddingId=wid,
        name="Shantiniketan Community Hall",
        venueType="community_hall",
        widthFt=85,
        lengthFt=65,
        classification="indoor",
        seatingCapacity=220,
        floorsOrSections=1,
        accessibilitySummary="Wide central aisle and ground-floor accessible rows.",
        zones=[
            VenueZone(zoneId="z_main", name="Main Indoor Hall", zoneType="seating", comfortType="indoor", x=40, y=40, width=920, height=600),
        ],
        parkingCapacity=ParkingCapacity(car=45, twoWheeler=40, bus=3, van=4, accessible=5, vip=6, valet=0, overflow=15),
        createdAt=now,
        updatedAt=now,
    )
    store.save_venue(hall)

    # 3 Events
    ev_mehendi = Event(
        eventId=_uid("evt"),
        weddingId=wid,
        name="Afternoon Mehendi & Tea",
        eventType="Mehendi",
        date="2026-12-26",
        startTime="14:00",
        endTime="17:30",
        description="Informal daytime lounge gathering in the courtyard.",
        venueId=v1_id,
        expectedAttendance=28,
        rsvpEnabled=True,
        status="planned",
        createdAt=now,
        updatedAt=now,
    )
    ev_sangeet = Event(
        eventId=_uid("evt"),
        weddingId=wid,
        name="Winter Evening Sangeet",
        eventType="Sangeet",
        date="2026-12-26",
        startTime="18:30",
        endTime="22:30",
        description="Dinner and music night sharing the courtyard with round tables and heated lounge.",
        venueId=v1_id,
        expectedAttendance=28,
        rsvpEnabled=True,
        status="planned",
        createdAt=now,
        updatedAt=now,
    )
    ev_ceremony = Event(
        eventId=_uid("evt"),
        weddingId=wid,
        name="Wedding Ceremony",
        eventType="Wedding Ceremony",
        date="2026-12-27",
        startTime="10:00",
        endTime="13:30",
        description="Traditional two-block indoor ceremony with central aisle and accessible front/aisle rows.",
        venueId=v2_id,
        expectedAttendance=28,
        rsvpEnabled=False,
        status="draft",
        createdAt=now,
        updatedAt=now,
    )

    for ev, tmpl in [
        (ev_mehendi, "lounge"),
        (ev_sangeet, "round_table"),
        (ev_ceremony, "two_block"),
    ]:
        layout = Layout(
            layoutId=_uid("lay"),
            eventId=ev.eventId,
            weddingId=wid,
            venueId=ev.venueId,
            templateUsed=tmpl,
            objects=generate_template_objects(tmpl, guest_count_hint=32),  # type: ignore[arg-type]
            assignments={},
            version=1,
            updatedAt=now,
        )
        ev.activeLayoutId = layout.layoutId
        store.save_layout(layout)
        store.save_event(ev)

    # Parking estimates for each event
    store.save_parking_config(
        ParkingConfig(
            parkingId=_uid("prk"),
            eventId=ev_mehendi.eventId,
            venueId=v1_id,
            expectedGuests=28,
            vehicleEstimates=VehicleEstimates(cars=14, twoWheelers=8, buses=0, vans=1, accessibleNeeded=2, vipNeeded=2),
            useRsvpVehicleData=True,
            createdAt=now if hasattr(ParkingConfig, "createdAt") else now,
            updatedAt=now,
        )
    )
    store.save_parking_config(
        ParkingConfig(
            parkingId=_uid("prk"),
            eventId=ev_sangeet.eventId,
            venueId=v1_id,
            expectedGuests=28,
            vehicleEstimates=VehicleEstimates(cars=24, twoWheelers=12, buses=1, vans=1, accessibleNeeded=3, vipNeeded=3),
            useRsvpVehicleData=True,
            updatedAt=now,
        )
    )
    store.save_parking_config(
        ParkingConfig(
            parkingId=_uid("prk"),
            eventId=ev_ceremony.eventId,
            venueId=v2_id,
            expectedGuests=28,
            vehicleEstimates=VehicleEstimates(cars=28, twoWheelers=16, buses=2, vans=2, accessibleNeeded=3, vipNeeded=4),
            useRsvpVehicleData=False,
            updatedAt=now,
        )
    )

    # 24 Diverse Guests across families, friends, elders, children, accessibility & incompatible pair
    raw_guests = [
        ("Raghavan Nair", "fam_nair", "Nair Family", "Side A Family", "elderly", True, True, True),
        ("Lakshmi Nair", "fam_nair", "Nair Family", "Side A Family", "elderly", False, True, True),
        ("Suresh Nair", "fam_nair", "Nair Family", "Side A Family", "adult", False, False, False),
        ("Kavita Nair", "fam_nair", "Nair Family", "Side A Family", "adult", False, False, False),
        ("Aarav Nair", "fam_nair", "Nair Family", "Children", "child", False, True, False),
        ("Harpreet Malhotra", "fam_mal", "Malhotra Family", "Side B Family", "elderly", True, True, True),
        ("Simran Malhotra", "fam_mal", "Malhotra Family", "Side B Family", "adult", False, True, False),
        ("Vikram Malhotra", "fam_mal", "Malhotra Family", "Side B Family", "adult", False, False, False),
        ("Zoya Malhotra", "fam_mal", "Malhotra Family", "Children", "child", False, True, False),
        ("Farhan Qureshi", "fam_qur", "Qureshi Family", "Close Friends", "adult", False, False, False),
        ("Amina Qureshi", "fam_qur", "Qureshi Family", "Close Friends", "adult", False, True, False),
        ("Dr. Thomas Mathew", "fam_mat", "Mathew Family", "VIP", "elderly", False, True, True),
        ("Grace Mathew", "fam_mat", "Mathew Family", "VIP", "adult", False, False, False),
        ("Rohan Deshmukh", "grp_frd", "College Circle", "Close Friends", "adult", False, False, False),
        ("Neha Kulkarni", "grp_frd", "College Circle", "Close Friends", "adult", False, False, False),
        ("Siddharth Iyer", "grp_frd", "College Circle", "Close Friends", "adult", False, False, False),
        ("Priya Menon", "grp_frd", "College Circle", "Close Friends", "adult", False, False, False),
        ("Devendra Joshi", "fam_jos", "Joshi Relatives", "Relatives", "adult", False, False, False),
        ("Sunita Joshi", "fam_jos", "Joshi Relatives", "Relatives", "adult", False, False, False),
        ("Ramesh Kapoor", "grp_col", "Work Colleagues", "Relatives", "adult", False, False, False),
        ("Shalini Kapoor", "grp_col", "Work Colleagues", "Relatives", "adult", False, False, False),
        ("Jaswinder Gill", "grp_vip", "Community Elders", "Elderly", "elderly", True, True, True),
        ("Baljit Gill", "grp_vip", "Community Elders", "Elderly", "elderly", False, True, True),
        ("Karanveer Sethi", "grp_col", "Work Colleagues", "Relatives", "adult", False, False, False),
    ]

    created_guests = []
    for name, fg_id, fg_name, cat, age, acc, shelter, short_walk in raw_guests:
        g = Guest(
            guestId=_uid("gst"),
            weddingId=wid,
            name=name,
            familyGroupId=fg_id,
            familyGroupName=fg_name,
            category=cat,
            ageCategory=age,  # type: ignore[arg-type]
            requiresAccessibleSeat=acc,
            comfortPreferences=ComfortPreferences(
                preferSheltered=shelter,
                preferShortWalk=short_walk,
                preferNearIndoor=short_walk,
            ),
            createdAt=now,
        )
        created_guests.append(g)

    # Mark one realistic incompatible pair (e.g., Devendra Joshi & Karanveer Sethi)
    created_guests[17].incompatibleGuestIds = [created_guests[23].guestId]
    created_guests[23].incompatibleGuestIds = [created_guests[17].guestId]

    for g in created_guests:
        store.save_guest(g)

    # Link guests to events with realistic Indian attendance statuses (confirmed, expected, manually_estimated)
    statuses = ["confirmed", "expected", "manually_estimated"]
    vehicles = ["car", "two_wheeler", "taxi", "none"]
    for ev in (ev_mehendi, ev_sangeet, ev_ceremony):
        for idx, g in enumerate(created_guests):
            eg = EventGuest(
                eventId=ev.eventId,
                guestId=g.guestId,
                attendingStatus=statuses[idx % len(statuses)],  # type: ignore[arg-type]
                vehicleMode=vehicles[idx % len(vehicles)] if ev.rsvpEnabled else None,  # type: ignore[arg-type]
                rsvpToken=_uid("rsvp"),
                updatedAt=now,
            )
            store.save_event_guest(eg)

    return wedding
