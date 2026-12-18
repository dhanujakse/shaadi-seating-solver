from __future__ import annotations

from typing import List, Optional, Tuple

from .models import (
    Event,
    EventGuest,
    Layout,
    ParkingAnalysis,
    ParkingCapacity,
    ParkingConfig,
    ParkingWarning,
    VehicleEstimates,
    Venue,
)


def _to_minutes(hhmm: str) -> int:
    try:
        parts = hhmm.split(":")
        return int(parts[0]) * 60 + int(parts[1])
    except Exception:
        return 0


def _times_overlap(e1: Event, e2: Event) -> bool:
    if e1.date != e2.date:
        return False
    s1, e1_end = _to_minutes(e1.startTime), _to_minutes(e1.endTime)
    s2, e2_end = _to_minutes(e2.startTime), _to_minutes(e2.endTime)
    if e1_end <= s1:
        e1_end += 24 * 60
    if e2_end <= s2:
        e2_end += 24 * 60
    return max(s1, s2) < min(e1_end, e2_end)


def _effective_demand(cfg: Optional[ParkingConfig], event_guests: List[EventGuest]) -> VehicleEstimates:
    base = cfg.vehicleEstimates if cfg else VehicleEstimates()
    cars = base.cars
    two_wheelers = base.twoWheelers
    buses = base.buses
    vans = base.vans

    if cfg is None or cfg.useRsvpVehicleData:
        rsvp_cars = sum(1 for eg in event_guests if eg.attendingStatus in ("confirmed", "expected") and eg.vehicleMode == "car")
        rsvp_2w = sum(1 for eg in event_guests if eg.attendingStatus in ("confirmed", "expected") and eg.vehicleMode == "two_wheeler")
        rsvp_bus = sum(1 for eg in event_guests if eg.attendingStatus in ("confirmed", "expected") and eg.vehicleMode == "bus")
        # Add RSVP counts only if manual estimate is 0 or smaller than confirmed RSVP vehicles
        cars = max(cars, rsvp_cars)
        two_wheelers = max(two_wheelers, rsvp_2w)
        buses = max(buses, rsvp_bus)

    return VehicleEstimates(
        cars=cars,
        twoWheelers=two_wheelers,
        buses=buses,
        vans=vans,
        accessibleNeeded=base.accessibleNeeded,
        vipNeeded=base.vipNeeded,
    )


def analyze_parking(
    event: Event,
    venue: Optional[Venue],
    config: Optional[ParkingConfig],
    event_guests: List[EventGuest],
    sibling_events: List[Tuple[Event, Optional[ParkingConfig], List[EventGuest]]],
    layout: Optional[Layout] = None,
) -> ParkingAnalysis:
    capacity = venue.parkingCapacity if venue else ParkingCapacity()
    direct = _effective_demand(config, event_guests)

    overlapping_info = []
    comb_cars = direct.cars
    comb_2w = direct.twoWheelers
    comb_buses = direct.buses
    comb_vans = direct.vans
    comb_acc = direct.accessibleNeeded
    comb_vip = direct.vipNeeded

    if event.venueId:
        for other_ev, other_cfg, other_guests in sibling_events:
            if other_ev.eventId == event.eventId:
                continue
            if other_ev.venueId == event.venueId and _times_overlap(event, other_ev):
                od = _effective_demand(other_cfg, other_guests)
                comb_cars += od.cars
                comb_2w += od.twoWheelers
                comb_buses += od.buses
                comb_vans += od.vans
                comb_acc += od.accessibleNeeded
                comb_vip += od.vipNeeded
                overlapping_info.append(
                    {
                        "eventId": other_ev.eventId,
                        "name": other_ev.name,
                        "timeSlot": f"{other_ev.startTime}–{other_ev.endTime}",
                        "addedCars": od.cars,
                        "addedTwoWheelers": od.twoWheelers,
                    }
                )

    combined = VehicleEstimates(
        cars=comb_cars,
        twoWheelers=comb_2w,
        buses=comb_buses,
        vans=comb_vans,
        accessibleNeeded=comb_acc,
        vipNeeded=comb_vip,
    )

    car_pool = capacity.car + capacity.valet
    remaining = {
        "cars": car_pool - combined.cars,
        "twoWheelers": capacity.twoWheeler - combined.twoWheelers,
        "busesAndVans": (capacity.bus + capacity.van) - (combined.buses + combined.vans),
        "accessible": capacity.accessible - combined.accessibleNeeded,
        "vip": capacity.vip - combined.vipNeeded,
        "overflow": capacity.overflow,
    }

    def pct(used: int, cap: int) -> float:
        if cap <= 0:
            return 100.0 if used > 0 else 0.0
        return round((used / cap) * 100.0, 1)

    utilization = {
        "cars": pct(combined.cars, car_pool),
        "twoWheelers": pct(combined.twoWheelers, capacity.twoWheeler),
        "busesAndVans": pct(combined.buses + combined.vans, capacity.bus + capacity.van),
        "accessible": pct(combined.accessibleNeeded, capacity.accessible),
    }

    warnings: List[ParkingWarning] = []
    if (
        direct.cars == 0
        and direct.twoWheelers == 0
        and direct.buses == 0
        and direct.vans == 0
    ):
        warnings.append(
            ParkingWarning(
                severity="info",
                code="MISSING_ESTIMATES",
                message="Vehicle estimates are currently 0. Enter estimated cars, two-wheelers, or buses manually to validate capacity.",
            )
        )
    if remaining["cars"] < 0:
        shortfall = abs(remaining["cars"])
        if capacity.overflow >= shortfall:
            warnings.append(
                ParkingWarning(
                    severity="warning",
                    code="USING_OVERFLOW",
                    message=f"Car demand ({combined.cars}) exceeds primary+valet spaces ({car_pool}) by {shortfall}. Overflow capacity ({capacity.overflow}) can absorb this.",
                )
            )
        else:
            warnings.append(
                ParkingWarning(
                    severity="critical",
                    code="CAR_OVER_CAPACITY",
                    message=f"Car demand ({combined.cars}) exceeds total car + valet + overflow capacity ({car_pool + capacity.overflow}) by {shortfall - capacity.overflow} vehicles.",
                )
            )
    if remaining["twoWheelers"] < 0:
        warnings.append(
            ParkingWarning(
                severity="critical",
                code="TWO_WHEELER_OVER_CAPACITY",
                message=f"Two-wheeler demand ({combined.twoWheelers}) exceeds available spaces ({capacity.twoWheeler}) by {abs(remaining['twoWheelers'])}.",
            )
        )
    if remaining["busesAndVans"] < 0:
        warnings.append(
            ParkingWarning(
                severity="critical",
                code="BUS_OVER_CAPACITY",
                message=f"Bus/van demand ({combined.buses + combined.vans}) exceeds available spaces ({capacity.bus + capacity.van}).",
            )
        )
    if remaining["accessible"] < 0:
        warnings.append(
            ParkingWarning(
                severity="critical",
                code="ACCESSIBLE_SHORTAGE",
                message=f"Accessible parking demand ({combined.accessibleNeeded}) exceeds designated accessible bays ({capacity.accessible}).",
            )
        )
    if capacity.overflow == 0 and remaining["cars"] <= 5:
        warnings.append(
            ParkingWarning(
                severity="warning",
                code="NO_OVERFLOW",
                message="No overflow parking is configured and car parking buffer is tight.",
            )
        )
    if overlapping_info:
        warnings.append(
            ParkingWarning(
                severity="warning",
                code="SHARED_VENUE_OVERLAP",
                message=f"Shared venue time overlap detected with {len(overlapping_info)} other event(s). Combined parking demand is shown.",
            )
        )

    # Check canvas parking/drop-off overlaps if layout has parking zones
    if layout:
        p_zones = [o for o in layout.objects if o.type == "parking_zone"]
        for i in range(len(p_zones)):
            for j in range(i + 1, len(p_zones)):
                a, b = p_zones[i], p_zones[j]
                overlap_x = a.x < b.x + b.width and a.x + a.width > b.x
                overlap_y = a.y < b.y + b.height and a.y + a.height > b.y
                if overlap_x and overlap_y:
                    warnings.append(
                        ParkingWarning(
                            severity="warning",
                            code="PARKING_ZONE_OVERLAP",
                            message=f"Canvas zones '{a.label}' and '{b.label}' overlap physically on the layout.",
                        )
                    )

    return ParkingAnalysis(
        eventId=event.eventId,
        venueId=event.venueId,
        venueName=venue.name if venue else None,
        capacity=capacity,
        directDemand=direct,
        overlappingEvents=overlapping_info,
        combinedDemand=combined,
        remainingSpaces=remaining,
        utilizationPercent=utilization,
        warnings=warnings,
    )
