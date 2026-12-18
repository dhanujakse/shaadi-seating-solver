from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from mangum import Mangum

from .models import (
    ApplyTemplateRequest,
    AttendanceBulkUpdate,
    Event,
    EventCreate,
    EventDuplicateRequest,
    EventGuest,
    EventUpdate,
    Guest,
    GuestBulkCreate,
    GuestCreate,
    GuestUpdate,
    Layout,
    LayoutUpdate,
    LayoutVersion,
    OptimizationRequest,
    OptimizationResult,
    ParkingAnalysis,
    ParkingConfig,
    ParkingConfigUpdate,
    RsvpSubmit,
    ValidateMoveRequest,
    ValidateMoveResponse,
    Venue,
    VenueCreate,
    VenueUpdate,
    Wedding,
    WeddingCreate,
    WeddingUpdate,
)
from .optimizer import run_optimization, validate_manual_assignments
from .parking import analyze_parking
from .sample_seed import create_sample_celebration
from .storage import store
from .templates import generate_template_objects


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


app = FastAPI(title="VivahSthan API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
def health() -> Dict[str, Any]:
    import ortools

    return {
        "status": "ok",
        "service": "VivahSthan API",
        "storageBackend": store.backend,
        "ortoolsVersion": ortools.__version__,
        "awsRegion": os.getenv("AWS_REGION", "local-dev"),
        "stepFunctionsArnConfigured": bool(os.getenv("OPTIMIZATION_STATE_MACHINE_ARN")),
    }


# ── Weddings ──────────────────────────────────────────────────────────────────
@app.get("/api/weddings", response_model=List[Wedding])
def list_weddings() -> List[Wedding]:
    return store.list_weddings()


@app.post("/api/weddings", response_model=Wedding)
def create_wedding(payload: WeddingCreate) -> Wedding:
    now = _now()
    w = Wedding(
        weddingId=_uid("wed"),
        createdAt=now,
        updatedAt=now,
        **payload.model_dump(),
    )
    return store.save_wedding(w)


@app.post("/api/weddings/sample", response_model=Wedding)
def seed_sample_wedding() -> Wedding:
    return create_sample_celebration(store)


@app.get("/api/weddings/{wedding_id}", response_model=Wedding)
def get_wedding(wedding_id: str) -> Wedding:
    w = store.get_wedding(wedding_id)
    if not w:
        raise HTTPException(status_code=404, detail="Celebration not found")
    return w


@app.patch("/api/weddings/{wedding_id}", response_model=Wedding)
def update_wedding(wedding_id: str, payload: WeddingUpdate) -> Wedding:
    w = store.get_wedding(wedding_id)
    if not w:
        raise HTTPException(status_code=404, detail="Celebration not found")
    updated = w.model_copy(
        update={**payload.model_dump(exclude_none=True), "updatedAt": _now()}
    )
    return store.save_wedding(updated)


@app.get("/api/weddings/{wedding_id}/overview")
def get_wedding_overview(wedding_id: str) -> Dict[str, Any]:
    w = store.get_wedding(wedding_id)
    if not w:
        raise HTTPException(status_code=404, detail="Celebration not found")
    events = store.list_events(wedding_id)
    guests = store.list_guests(wedding_id)
    venues = store.list_venues(wedding_id)

    event_summaries = []
    pending_items: List[str] = []
    if not events:
        pending_items.append("Add your first celebration event (e.g., Mehendi, Ceremony, Reception).")
    if not venues:
        pending_items.append("Configure at least one physical venue with dimensions and parking capacity.")
    if not guests:
        pending_items.append("Add guests to the shared celebration directory.")

    for ev in events:
        lay = store.get_layout_by_event(ev.eventId)
        opt = store.get_latest_optimization(ev.eventId)
        egs = store.list_event_guests(ev.eventId)
        total_seats = sum(len(o.seats) for o in lay.objects) if lay else 0
        assigned = len(lay.assignments) if lay else 0
        if not ev.venueId:
            pending_items.append(f"Assign a venue to '{ev.name}'.")
        if total_seats == 0:
            pending_items.append(f"Design seating layout for '{ev.name}'.")
        event_summaries.append(
            {
                "event": ev.model_dump(),
                "totalSeats": total_seats,
                "assignedSeats": assigned,
                "attendingCount": sum(
                    1
                    for eg in egs
                    if eg.attendingStatus in ("expected", "confirmed", "manually_estimated")
                ),
                "hasOptimization": opt is not None,
                "optimizationStatus": opt.status if opt else None,
            }
        )

    return {
        "wedding": w.model_dump(),
        "totalEvents": len(events),
        "totalGuests": len(guests),
        "totalVenues": len(venues),
        "events": event_summaries,
        "venues": [v.model_dump() for v in venues],
        "pendingSetup": pending_items[:6],
    }


# ── Events ────────────────────────────────────────────────────────────────────
@app.get("/api/weddings/{wedding_id}/events", response_model=List[Event])
def list_events(wedding_id: str) -> List[Event]:
    return store.list_events(wedding_id)


@app.post("/api/weddings/{wedding_id}/events", response_model=Event)
def create_event(wedding_id: str, payload: EventCreate) -> Event:
    if not store.get_wedding(wedding_id):
        raise HTTPException(status_code=404, detail="Celebration not found")
    now = _now()
    ev_id = _uid("evt")
    lay = Layout(
        layoutId=_uid("lay"),
        eventId=ev_id,
        weddingId=wedding_id,
        venueId=payload.venueId,
        objects=[],
        assignments={},
        version=1,
        updatedAt=now,
    )
    store.save_layout(lay)
    ev = Event(
        eventId=ev_id,
        weddingId=wedding_id,
        activeLayoutId=lay.layoutId,
        createdAt=now,
        updatedAt=now,
        **payload.model_dump(),
    )
    store.save_event(ev)

    # Link existing wedding guests as expected by default
    for g in store.list_guests(wedding_id):
        store.save_event_guest(
            EventGuest(
                eventId=ev_id,
                guestId=g.guestId,
                attendingStatus="expected",
                rsvpToken=_uid("rsvp"),
                updatedAt=now,
            )
        )
    return ev


@app.patch("/api/events/{event_id}", response_model=Event)
def update_event(event_id: str, payload: EventUpdate) -> Event:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    updated = ev.model_copy(
        update={**payload.model_dump(exclude_none=True), "updatedAt": _now()}
    )
    store.save_event(updated)
    if payload.venueId is not None:
        lay = store.get_layout_by_event(event_id)
        if lay:
            lay.venueId = payload.venueId
            store.save_layout(lay)
    return updated


@app.post("/api/events/{event_id}/duplicate", response_model=Event)
def duplicate_event(event_id: str, payload: EventDuplicateRequest) -> Event:
    src = store.get_event(event_id)
    if not src:
        raise HTTPException(status_code=404, detail="Source event not found")
    now = _now()
    new_ev_id = _uid("evt")
    src_lay = store.get_layout_by_event(event_id)
    new_lay_id = _uid("lay")

    if src_lay and payload.copyLayout:
        cloned = src_lay.model_copy(
            update={
                "layoutId": new_lay_id,
                "eventId": new_ev_id,
                "assignments": {},
                "version": 1,
                "updatedAt": now,
            }
        )
    else:
        cloned = Layout(
            layoutId=new_lay_id,
            eventId=new_ev_id,
            weddingId=src.weddingId,
            venueId=src.venueId,
            objects=[],
            assignments={},
            version=1,
            updatedAt=now,
        )
    store.save_layout(cloned)

    dup = src.model_copy(
        update={
            "eventId": new_ev_id,
            "name": payload.newName or f"{src.name} (Copy)",
            "date": payload.date or src.date,
            "startTime": payload.startTime or src.startTime,
            "endTime": payload.endTime or src.endTime,
            "activeLayoutId": new_lay_id,
            "status": "draft",
            "createdAt": now,
            "updatedAt": now,
        }
    )
    store.save_event(dup)

    if payload.copyGuestList:
        for eg in store.list_event_guests(event_id):
            store.save_event_guest(
                eg.model_copy(
                    update={"eventId": new_ev_id, "rsvpToken": _uid("rsvp"), "updatedAt": now}
                )
            )
    return dup


@app.delete("/api/events/{event_id}")
def delete_event(event_id: str) -> Dict[str, bool]:
    if not store.get_event(event_id):
        raise HTTPException(status_code=404, detail="Event not found")
    store.delete_event(event_id)
    return {"deleted": True}


# ── Guests & Attendance ───────────────────────────────────────────────────────
@app.get("/api/weddings/{wedding_id}/guests", response_model=List[Guest])
def list_guests(wedding_id: str) -> List[Guest]:
    return store.list_guests(wedding_id)


@app.post("/api/weddings/{wedding_id}/guests", response_model=Guest)
def create_guest(wedding_id: str, payload: GuestCreate) -> Guest:
    if not store.get_wedding(wedding_id):
        raise HTTPException(status_code=404, detail="Celebration not found")
    now = _now()
    g = Guest(guestId=_uid("gst"), weddingId=wedding_id, createdAt=now, **payload.model_dump())
    store.save_guest(g)
    for ev in store.list_events(wedding_id):
        store.save_event_guest(
            EventGuest(
                eventId=ev.eventId,
                guestId=g.guestId,
                attendingStatus="expected",
                rsvpToken=_uid("rsvp"),
                updatedAt=now,
            )
        )
    return g


@app.post("/api/weddings/{wedding_id}/guests/bulk", response_model=List[Guest])
def bulk_create_guests(wedding_id: str, payload: GuestBulkCreate) -> List[Guest]:
    if not store.get_wedding(wedding_id):
        raise HTTPException(status_code=404, detail="Celebration not found")
    now = _now()
    events = store.list_events(wedding_id)
    created: List[Guest] = []
    for item in payload.guests:
        g = Guest(guestId=_uid("gst"), weddingId=wedding_id, createdAt=now, **item.model_dump())
        store.save_guest(g)
        created.append(g)
        for ev in events:
            store.save_event_guest(
                EventGuest(
                    eventId=ev.eventId,
                    guestId=g.guestId,
                    attendingStatus="expected",
                    rsvpToken=_uid("rsvp"),
                    updatedAt=now,
                )
            )
    return created


@app.patch("/api/guests/{guest_id}", response_model=Guest)
def update_guest(guest_id: str, payload: GuestUpdate) -> Guest:
    g = store.get_guest(guest_id)
    if not g:
        raise HTTPException(status_code=404, detail="Guest not found")
    updated = g.model_copy(update=payload.model_dump(exclude_none=True))
    return store.save_guest(updated)


@app.delete("/api/guests/{guest_id}")
def delete_guest(guest_id: str) -> Dict[str, bool]:
    g = store.get_guest(guest_id)
    if not g:
        raise HTTPException(status_code=404, detail="Guest not found")
    store.delete_guest(guest_id)
    return {"deleted": True}


@app.get("/api/events/{event_id}/attendance", response_model=List[EventGuest])
def list_event_attendance(event_id: str) -> List[EventGuest]:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    existing = {eg.guestId: eg for eg in store.list_event_guests(event_id)}
    now = _now()
    result: List[EventGuest] = []
    for g in store.list_guests(ev.weddingId):
        if g.guestId in existing:
            result.append(existing[g.guestId])
        else:
            eg = EventGuest(
                eventId=event_id,
                guestId=g.guestId,
                attendingStatus="expected",
                rsvpToken=_uid("rsvp"),
                updatedAt=now,
            )
            store.save_event_guest(eg)
            result.append(eg)
    return result


@app.put("/api/events/{event_id}/attendance", response_model=List[EventGuest])
def update_event_attendance(event_id: str, payload: AttendanceBulkUpdate) -> List[EventGuest]:
    if not store.get_event(event_id):
        raise HTTPException(status_code=404, detail="Event not found")
    existing = {eg.guestId: eg for eg in store.list_event_guests(event_id)}
    now = _now()
    out: List[EventGuest] = []
    for upd in payload.updates:
        cur = existing.get(upd.guestId)
        eg = EventGuest(
            eventId=event_id,
            guestId=upd.guestId,
            attendingStatus=upd.attendingStatus,
            vehicleMode=upd.vehicleMode,
            seatingNotes=upd.seatingNotes,
            rsvpToken=cur.rsvpToken if cur else _uid("rsvp"),
            updatedAt=now,
        )
        store.save_event_guest(eg)
        out.append(eg)
    return out


# ── Optional Shareable RSVP ───────────────────────────────────────────────────
@app.get("/api/rsvp/{token}")
def get_rsvp_details(token: str) -> Dict[str, Any]:
    eg = store.get_event_guest_by_token(token)
    if not eg:
        raise HTTPException(status_code=404, detail="RSVP link not found")
    ev = store.get_event(eg.eventId)
    g = store.get_guest(eg.guestId)
    w = store.get_wedding(ev.weddingId) if ev else None
    v = store.get_venue(ev.venueId) if (ev and ev.venueId) else None
    return {
        "eventGuest": eg.model_dump(),
        "guest": g.model_dump() if g else None,
        "event": ev.model_dump() if ev else None,
        "wedding": w.model_dump() if w else None,
        "venue": v.model_dump() if v else None,
    }


@app.post("/api/rsvp/{token}", response_model=EventGuest)
def submit_rsvp(token: str, payload: RsvpSubmit) -> EventGuest:
    eg = store.get_event_guest_by_token(token)
    if not eg:
        raise HTTPException(status_code=404, detail="RSVP link not found")
    updated = eg.model_copy(
        update={
            "attendingStatus": payload.attendingStatus,
            "vehicleMode": payload.vehicleMode,
            "seatingNotes": payload.seatingNotes,
            "updatedAt": _now(),
        }
    )
    return store.save_event_guest(updated)


# ── Venues ────────────────────────────────────────────────────────────────────
@app.get("/api/weddings/{wedding_id}/venues", response_model=List[Venue])
def list_venues(wedding_id: str) -> List[Venue]:
    return store.list_venues(wedding_id)


@app.post("/api/weddings/{wedding_id}/venues", response_model=Venue)
def create_venue(wedding_id: str, payload: VenueCreate) -> Venue:
    if not store.get_wedding(wedding_id):
        raise HTTPException(status_code=404, detail="Celebration not found")
    now = _now()
    v = Venue(
        venueId=_uid("ven"),
        weddingId=wedding_id,
        createdAt=now,
        updatedAt=now,
        **payload.model_dump(),
    )
    return store.save_venue(v)


@app.patch("/api/venues/{venue_id}", response_model=Venue)
def update_venue(venue_id: str, payload: VenueUpdate) -> Venue:
    v = store.get_venue(venue_id)
    if not v:
        raise HTTPException(status_code=404, detail="Venue not found")
    updated = v.model_copy(
        update={**payload.model_dump(exclude_none=True), "updatedAt": _now()}
    )
    return store.save_venue(updated)


@app.delete("/api/venues/{venue_id}")
def delete_venue(venue_id: str) -> Dict[str, bool]:
    if not store.get_venue(venue_id):
        raise HTTPException(status_code=404, detail="Venue not found")
    store.delete_venue(venue_id)
    return {"deleted": True}


# ── Layouts & Templates ───────────────────────────────────────────────────────
@app.get("/api/events/{event_id}/layout", response_model=Layout)
def get_event_layout(event_id: str) -> Layout:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    lay = store.get_layout_by_event(event_id)
    if lay:
        return lay
    now = _now()
    lay = Layout(
        layoutId=_uid("lay"),
        eventId=event_id,
        weddingId=ev.weddingId,
        venueId=ev.venueId,
        objects=[],
        assignments={},
        version=1,
        updatedAt=now,
    )
    return store.save_layout(lay)


@app.put("/api/events/{event_id}/layout", response_model=Layout)
def update_event_layout(event_id: str, payload: LayoutUpdate) -> Layout:
    lay = get_event_layout(event_id)
    now = _now()
    next_version = lay.version + 1
    updated = lay.model_copy(
        update={
            "venueId": payload.venueId if payload.venueId is not None else lay.venueId,
            "canvasWidth": payload.canvasWidth or lay.canvasWidth,
            "canvasHeight": payload.canvasHeight or lay.canvasHeight,
            "templateUsed": payload.templateUsed if payload.templateUsed is not None else lay.templateUsed,
            "objects": payload.objects if payload.objects is not None else lay.objects,
            "assignments": payload.assignments if payload.assignments is not None else lay.assignments,
            "version": next_version,
            "updatedAt": now,
        }
    )
    store.save_layout(updated)
    if payload.saveVersionNote:
        store.save_layout_version(
            LayoutVersion(
                versionId=_uid("ver"),
                layoutId=updated.layoutId,
                eventId=event_id,
                versionNumber=next_version,
                note=payload.saveVersionNote,
                snapshot=updated,
                createdAt=now,
            )
        )
    return updated


@app.post("/api/events/{event_id}/layout/apply-template", response_model=Layout)
def apply_layout_template(event_id: str, payload: ApplyTemplateRequest) -> Layout:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    lay = get_event_layout(event_id)
    now = _now()
    objs = generate_template_objects(payload.template, payload.guestCountHint or ev.expectedAttendance)
    updated = lay.model_copy(
        update={
            "templateUsed": payload.template,
            "objects": objs,
            "assignments": lay.assignments if payload.preserveAssignments else {},
            "version": lay.version + 1,
            "updatedAt": now,
        }
    )
    store.save_layout(updated)
    store.save_layout_version(
        LayoutVersion(
            versionId=_uid("ver"),
            layoutId=updated.layoutId,
            eventId=event_id,
            versionNumber=updated.version,
            note=f"Applied '{payload.template}' template",
            snapshot=updated,
            createdAt=now,
        )
    )
    return updated


@app.get("/api/events/{event_id}/layout/versions", response_model=List[LayoutVersion])
def list_layout_versions(event_id: str) -> List[LayoutVersion]:
    return store.list_layout_versions(event_id)


@app.post("/api/events/{event_id}/layout/versions/{version_id}/restore", response_model=Layout)
def restore_layout_version(event_id: str, version_id: str) -> Layout:
    versions = store.list_layout_versions(event_id)
    match = next((v for v in versions if v.versionId == version_id), None)
    if not match:
        raise HTTPException(status_code=404, detail="Version not found")
    cur = get_event_layout(event_id)
    restored = match.snapshot.model_copy(
        update={"version": cur.version + 1, "updatedAt": _now()}
    )
    return store.save_layout(restored)


@app.post("/api/events/{event_id}/layout/validate-move", response_model=ValidateMoveResponse)
def validate_move(event_id: str, payload: ValidateMoveRequest) -> ValidateMoveResponse:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    lay = get_event_layout(event_id)
    guests = store.list_guests(ev.weddingId)
    egs = list_event_attendance(event_id)
    return validate_manual_assignments(lay, guests, egs, payload.assignments)


# ── Optimization Engine ───────────────────────────────────────────────────────
@app.post("/api/events/{event_id}/optimize", response_model=OptimizationResult)
def optimize_event_seating(event_id: str, payload: OptimizationRequest) -> OptimizationResult:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    lay = get_event_layout(event_id)
    guests = store.list_guests(ev.weddingId)
    egs = list_event_attendance(event_id)

    result = run_optimization(ev, lay, guests, egs, payload)
    store.save_optimization_result(result)

    if result.status in ("OPTIMAL", "FEASIBLE") and result.assignments:
        new_map = {a.seatId: a.guestId for a in result.assignments}
        now = _now()
        updated_lay = lay.model_copy(
            update={"assignments": new_map, "version": lay.version + 1, "updatedAt": now}
        )
        store.save_layout(updated_lay)
        store.save_layout_version(
            LayoutVersion(
                versionId=_uid("ver"),
                layoutId=updated_lay.layoutId,
                eventId=event_id,
                versionNumber=updated_lay.version,
                note=f"OR-Tools CP-SAT ({result.status}, {result.assignedCount} seated)",
                snapshot=updated_lay,
                createdAt=now,
            )
        )
        store.save_event(ev.model_copy(update={"status": "optimized", "updatedAt": now}))
    return result


@app.get("/api/events/{event_id}/optimization/latest", response_model=OptimizationResult)
def get_latest_optimization(event_id: str) -> OptimizationResult:
    res = store.get_latest_optimization(event_id)
    if not res:
        raise HTTPException(status_code=404, detail="No optimization result yet")
    return res


# ── Parking Management ────────────────────────────────────────────────────────
@app.get("/api/events/{event_id}/parking", response_model=ParkingConfig)
def get_event_parking(event_id: str) -> ParkingConfig:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    cfg = store.get_parking_config(event_id)
    if cfg:
        return cfg
    cfg = ParkingConfig(
        parkingId=_uid("prk"),
        eventId=event_id,
        venueId=ev.venueId,
        expectedGuests=ev.expectedAttendance,
        updatedAt=_now(),
    )
    return store.save_parking_config(cfg)


@app.put("/api/events/{event_id}/parking", response_model=ParkingConfig)
def update_event_parking(event_id: str, payload: ParkingConfigUpdate) -> ParkingConfig:
    cur = get_event_parking(event_id)
    ev = store.get_event(event_id)
    updated = cur.model_copy(
        update={
            "expectedGuests": payload.expectedGuests,
            "vehicleEstimates": payload.vehicleEstimates,
            "useRsvpVehicleData": payload.useRsvpVehicleData,
            "notes": payload.notes,
            "venueId": ev.venueId if ev else cur.venueId,
            "updatedAt": _now(),
        }
    )
    return store.save_parking_config(updated)


@app.get("/api/events/{event_id}/parking/analysis", response_model=ParkingAnalysis)
def get_parking_analysis(event_id: str) -> ParkingAnalysis:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    venue = store.get_venue(ev.venueId) if ev.venueId else None
    cfg = store.get_parking_config(event_id)
    egs = store.list_event_guests(event_id)
    lay = store.get_layout_by_event(event_id)
    siblings = [
        (other, store.get_parking_config(other.eventId), store.list_event_guests(other.eventId))
        for other in store.list_events(ev.weddingId)
        if other.eventId != event_id
    ]
    return analyze_parking(ev, venue, cfg, egs, siblings, lay)


# ── Final Event Plan & Export ─────────────────────────────────────────────────
@app.get("/api/events/{event_id}/final-plan")
def get_final_plan(event_id: str) -> Dict[str, Any]:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    wedding = store.get_wedding(ev.weddingId)
    venue = store.get_venue(ev.venueId) if ev.venueId else None
    layout = get_event_layout(event_id)
    guests = store.list_guests(ev.weddingId)
    guest_map = {g.guestId: g for g in guests}
    egs = list_event_attendance(event_id)
    parking = get_parking_analysis(event_id)
    opt = store.get_latest_optimization(event_id)
    validation = validate_manual_assignments(layout, guests, egs, layout.assignments)

    table_assignments = []
    for obj in layout.objects:
        if not obj.seats:
            continue
        seated_guests = []
        for s in obj.seats:
            gid = layout.assignments.get(s.seatId)
            g = guest_map.get(gid) if gid else None
            seated_guests.append(
                {
                    "seatId": s.seatId,
                    "seatLabel": s.label,
                    "isAccessible": s.isAccessible,
                    "guestId": gid,
                    "guestName": g.name if g else None,
                    "familyGroupName": g.familyGroupName if g else None,
                    "category": g.category if g else None,
                }
            )
        table_assignments.append(
            {
                "objectId": obj.objectId,
                "label": obj.label,
                "type": obj.type,
                "comfortType": obj.comfortType,
                "capacity": obj.capacity,
                "occupied": sum(1 for x in seated_guests if x["guestId"]),
                "seats": seated_guests,
            }
        )

    # Winter comfort warnings
    comfort_warnings = []
    exposed_objs = [o for o in layout.objects if o.seats and o.comfortType in ("outdoor_exposed", "wind_exposed")]
    if exposed_objs:
        comfort_warnings.append(
            f"{len(exposed_objs)} seating zone(s) are marked outdoor/wind-exposed. Verify blankets/heaters or winter shelter."
        )
    for c in validation.conflicts:
        comfort_warnings.append(c.message)

    return {
        "wedding": wedding.model_dump() if wedding else None,
        "event": ev.model_dump(),
        "venue": venue.model_dump() if venue else None,
        "layout": layout.model_dump(),
        "tableAssignments": table_assignments,
        "parking": parking.model_dump(),
        "optimization": opt.model_dump() if opt else None,
        "warnings": comfort_warnings,
        "generatedAt": _now(),
    }


handler = Mangum(app)
