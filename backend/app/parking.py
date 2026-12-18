"""Parking: how many vehicles will come, and will they fit? Separate from seating."""
from __future__ import annotations

from typing import List, Optional, Tuple

from .models import Event, Guest, ParkingAnalysis, ParkingCapacity, ParkingConfig, ParkingWarning, Party, VehicleEstimates, Venue
from .solver.rules import status_for


def _minutes(hhmm: str) -> int:
    hours, minutes = hhmm.split(":")
    return int(hours) * 60 + int(minutes)


def _overlap(a: Event, b: Event) -> bool:
    """Same day and overlapping hours. An event that ends after midnight is handled."""
    if a.date != b.date:
        return False

    def span(e: Event) -> Tuple[int, int]:
        start, end = _minutes(e.startTime), _minutes(e.endTime)
        return start, end if end > start else end + 24 * 60

    (s1, e1), (s2, e2) = span(a), span(b)
    return max(s1, s2) < min(e1, e2)


def vehicles_from_replies(event: Event, guests: List[Guest], parties: List[Party]) -> VehicleEstimates:
    """Vehicles are counted per family: five people in one car need one space."""
    total = {"car": 0, "two_wheeler": 0, "bus": 0}
    accessible = 0
    coming = {g.guestId for g in guests if status_for(g, event.eventId) == "confirmed"}
    for p in parties:
        if not any(i in coming for i in p.guestIds):
            continue
        if p.vehicle.mode in total and p.vehicle.parkingRequired:
            total[p.vehicle.mode] += p.vehicle.count
            accessible += p.vehicle.accessibleTransport
    seen = set()
    for g in guests:  # guests who answered a personal link instead of the family form
        answer = g.attendance.get(event.eventId)
        if g.partyId or g.guestId not in coming or not answer or answer.vehicleMode not in total:
            continue
        key = (g.familyGroupId or g.guestId, answer.vehicleMode)
        if key not in seen:
            seen.add(key)
            total[answer.vehicleMode] += 1
    return VehicleEstimates(cars=total["car"], twoWheelers=total["two_wheeler"], buses=total["bus"], accessibleNeeded=accessible)


def _demand(config: Optional[ParkingConfig], replies: VehicleEstimates) -> VehicleEstimates:
    """The larger of the organizer's own estimate and what guests have told us."""
    own = config.vehicleEstimates if config else VehicleEstimates()
    if config and not config.useRsvpVehicleData:
        return own
    return VehicleEstimates(**{k: max(v, getattr(replies, k)) for k, v in own.model_dump().items()})


def analyze_parking(
    event: Event, venue: Optional[Venue], config: Optional[ParkingConfig], others: List[Tuple[Event, Optional[ParkingConfig]]],
    guests: List[Guest], parties: List[Party],
) -> ParkingAnalysis:
    capacity = venue.parkingCapacity if venue else ParkingCapacity(car=0, twoWheeler=0, bus=0, van=0, accessible=0)
    replies = vehicles_from_replies(event, guests, parties)
    direct = _demand(config, replies)
    combined, overlapping = direct.model_copy(), []
    for other, other_config in others:  # events at the same venue
        if not _overlap(event, other):
            continue
        extra = _demand(other_config, vehicles_from_replies(other, guests, parties))
        combined = VehicleEstimates(**{k: v + getattr(extra, k) for k, v in combined.model_dump().items()})
        overlapping.append({"eventId": other.eventId, "name": other.name, "timeSlot": f"{other.startTime} to {other.endTime}", "addedCars": extra.cars, "addedTwoWheelers": extra.twoWheelers})

    rows = {  # name: (needed, available)
        "cars": (combined.cars, capacity.car + capacity.valet),
        "twoWheelers": (combined.twoWheelers, capacity.twoWheeler),
        "busesAndVans": (combined.buses + combined.vans, capacity.bus + capacity.van),
        "accessible": (combined.accessibleNeeded, capacity.accessible),
    }
    words = {"cars": "cars", "twoWheelers": "two-wheelers", "busesAndVans": "buses and vans", "accessible": "accessible vehicles"}
    warnings: List[ParkingWarning] = []
    if not venue:
        warnings.append(ParkingWarning(severity="info", code="NO_VENUE", message="Choose a venue for this event to check parking."))
    else:
        for key, (need, have) in rows.items():
            short = need - have
            if short <= 0:
                continue
            if key == "cars" and capacity.overflow >= short:
                warnings.append(ParkingWarning(severity="warning", code="USING_OVERFLOW", message=f"{need} cars are expected for {have} spaces. The other {short} can use the {capacity.overflow} extra spaces."))
                continue
            short -= capacity.overflow if key == "cars" else 0
            warnings.append(ParkingWarning(severity="critical", code=f"{key.upper()}_OVER_CAPACITY", message=f"Not enough space for {words[key]}: {need} expected, {short} too many."))
    if overlapping:
        warnings.append(ParkingWarning(severity="info", code="SHARED_VENUE_OVERLAP", message="Another event at this venue overlaps in time. Both are counted here."))
    return ParkingAnalysis(
        eventId=event.eventId, venueId=event.venueId, venueName=venue.name if venue else None, capacity=capacity, fromReplies=replies,
        directDemand=direct, overlappingEvents=overlapping, combinedDemand=combined,
        remainingSpaces={k: have - need for k, (need, have) in rows.items()},
        utilizationPercent={k: round(100 * need / have, 1) if have else (100.0 if need else 0.0) for k, (need, have) in rows.items()},
        warnings=warnings,
    )
