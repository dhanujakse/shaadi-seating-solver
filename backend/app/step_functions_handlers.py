from __future__ import annotations

"""AWS Step Functions task handlers for the 5-stage VivahSthan optimization pipeline."""

from typing import Any, Dict

from .models import OptimizationRequest
from .optimizer import run_optimization
from .storage import store


def validate_guests_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    event_id = event["eventId"]
    ev = store.get_event(event_id)
    if not ev:
        raise ValueError(f"Event {event_id} not found")
    guests = store.list_guests(ev.weddingId)
    return {**event, "weddingId": ev.weddingId, "guestCount": len(guests)}


def validate_venue_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    event_id = event["eventId"]
    lay = store.get_layout_by_event(event_id)
    seat_count = sum(len(o.seats) for o in lay.objects) if lay else 0
    return {**event, "seatCount": seat_count}


def solve_and_verify_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    event_id = event["eventId"]
    ev = store.get_event(event_id)
    lay = store.get_layout_by_event(event_id)
    if not ev or not lay:
        raise ValueError("Missing event or layout")
    guests = store.list_guests(ev.weddingId)
    egs = store.list_event_guests(event_id)
    req = OptimizationRequest(**event.get("options", {}))
    result = run_optimization(ev, lay, guests, egs, req)
    store.save_optimization_result(result)
    return {"eventId": event_id, "resultId": result.resultId, "status": result.status}
