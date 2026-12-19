"""A realistic sample wedding: about 400 people invited to a reception in a 42-table hall."""
from __future__ import annotations

import random
from typing import List

from .ids import new_id, new_wedding_id, now_iso
from .models import (
    Attendance, ComfortPreferences, Event, Guest, Layout, ParkingCapacity, Party, PartyPreferences, PartyVehicle, Venue, Wedding,
)
from .repo import Repo
from .templates import build_room

FAMILIES = [
    "Nair", "Iyer", "Sharma", "Patel", "Reddy", "Khan", "Fernandes", "Das", "Singh", "Menon", "Gupta", "Pillai", "Qureshi",
    "Joshi", "Mathew", "Rao", "Bose", "Kulkarni", "Gill", "Verma", "Subramanian", "Thomas", "Chopra", "Banerjee", "Shetty",
]
WOMEN = [
    "Ananya", "Diya", "Grace", "Harpreet", "Jaya", "Kavita", "Lakshmi", "Meera", "Neha", "Pooja", "Priyanka", "Ritu", "Sana", "Shreya",
    "Simran", "Tara", "Uma", "Zoya", "Divya", "Leela", "Nisha",
]
MEN = [
    "Aarav", "Arjun", "Farhan", "Ishaan", "Kabir", "Manoj", "Nikhil", "Omar", "Raghav", "Rahul", "Rohan", "Sanjay", "Suresh", "Varun",
    "Vikram", "Yusuf", "Deepak", "Gopal", "Mohan",
]
CLOSE_FAMILY = (2, 8, 16, 24, 31)  # these families host the wedding and sit near the stage


def create_sample_wedding(repo: Repo, owner: str, organizer_name: str) -> Wedding:
    rnd, now = random.Random(2027), now_iso()
    wid = new_wedding_id()
    wedding = Wedding(
        weddingId=wid, ownerId=owner, name="Priya & Arun's Wedding", coupleOrFamilyNames="Priya & Arun",
        startDate="2027-01-19", endDate="2027-01-20", organizerName=organizer_name, createdAt=now, updatedAt=now,
    )
    venue = Venue(
        venueId=new_id(wid, "v"), weddingId=wid, name="Grand Wedding Hall", address="Alagar Kovil Road, Madurai",
        venueType="marriage_hall", classification="indoor", seatingCapacity=450, widthFt=160, lengthFt=120,
        accessibilitySummary="Ramp at the main entrance", createdAt=now, updatedAt=now,
        parkingCapacity=ParkingCapacity(car=90, twoWheeler=60, bus=3, van=4, accessible=8, vip=0, valet=0, overflow=20),
    )
    reception = Event(
        eventId=new_id(wid, "e"), weddingId=wid, name="Wedding Reception", eventType="Reception", date="2027-01-20",
        startTime="18:30", endTime="22:30", venueId=venue.venueId, expectedAttendance=400, createdAt=now, updatedAt=now,
    )
    sangeet = Event(
        eventId=new_id(wid, "e"), weddingId=wid, name="Sangeet Night", eventType="Sangeet", date="2027-01-19",
        startTime="18:00", endTime="22:00", venueId=venue.venueId, expectedAttendance=120, createdAt=now, updatedAt=now,
    )

    guests: List[Guest] = []
    parties: List[Party] = []
    names: set = set()
    number = 0
    while len(guests) < 400:
        surname = FAMILIES[number % len(FAMILIES)]
        number += 1
        size = min(rnd.choice([2, 3, 4, 4, 5, 5, 6]), 400 - len(guests))
        # The first 95 families have replied, a few have declined, and the rest are still to answer
        answer = "declined" if number % 19 == 0 else "confirmed" if len(guests) < 375 else None
        pid = new_id(wid, "p")
        family: List[Guest] = []
        for m in range(size):
            age = "elderly" if m == 0 and rnd.random() < 0.4 else "child" if m >= 2 and rnd.random() < 0.5 else "adult"
            replies = {}
            if answer:
                replies[reception.eventId] = Attendance(attendingStatus=answer, updatedAt=now)  # type: ignore[arg-type]
                replies[sangeet.eventId] = Attendance(attendingStatus=answer if number % 3 == 0 else "declined", updatedAt=now)  # type: ignore[arg-type]
            first = rnd.choice([f for f in WOMEN + MEN if f"{f} {surname}" not in names])  # nobody should look as if they are listed twice
            names.add(f"{first} {surname}")
            family.append(Guest(
                guestId=new_id(wid, "g"), weddingId=wid, partyId=pid if answer else None, name=f"{first} {surname}",
                familyGroupId=pid, familyGroupName=f"{surname} family", category=rnd.choice(["Bride's side", "Groom's side", "Friends"]) if m == 0 else family[0].category,
                relationship="Family head" if m == 0 else None, ageCategory=age,  # type: ignore[arg-type]
                gender="female" if first in WOMEN else "male", isCloseFamily=m == 0 and number in CLOSE_FAMILY,
                requiresAccessibleSeat=age == "elderly" and rnd.random() < 0.3,
                comfortPreferences=ComfortPreferences(preferSheltered=age == "elderly", preferShortWalk=age == "elderly"), attendance=replies, createdAt=now,
            ))
        guests += family
        if answer:
            parties.append(Party(
                partyId=pid, weddingId=wid, reference=f"SAMPLE-{number:03d}", primaryGuest=family[0].name, attending=answer == "confirmed",
                eventIds=[reception.eventId] + ([sangeet.eventId] if number % 3 == 0 else []) if answer == "confirmed" else [],
                guestIds=[g.guestId for g in family],
                vehicle=PartyVehicle(mode=rnd.choice(["car", "car", "car", "two_wheeler", "taxi", "none"]), count=1),
                preferences=PartyPreferences(warmZone=family[0].ageCategory == "elderly"), createdAt=now, updatedAt=now,
            ))
    for a, b in ((4, 60), (90, 151), (200, 330)):  # three pairs who must be kept apart
        guests[a].incompatibleGuestIds.append(guests[b].guestId)

    # Save the rooms and guests first, so a half-finished sample never looks complete
    for ev, seats in ((reception, 420), (sangeet, 130)):
        objects, w, h = build_room("round_table", seats)
        repo.create_layout(Layout(
            layoutId=new_id(ev.eventId, "l"), eventId=ev.eventId, weddingId=wid, canvasWidth=w, canvasHeight=h,
            templateUsed="round_table", objects=objects, updatedAt=now,
        ))
        repo.save_event(ev)
    repo.save_venue(venue)
    repo.save_guests(guests)
    repo.save_parties(parties)
    return repo.save_wedding(wedding)
