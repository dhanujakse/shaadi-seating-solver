"""The room, the seating plan, publishing, and parking."""
from __future__ import annotations

import csv
import io
import logging
import os
from typing import Any, Dict, List, Optional

from fastapi import APIRouter, Depends, Response

from .. import ids, registry, workflow
from ..access import current_user, event_or_404, found, my_wedding, our_wedding, stop
from ..db import Conflict
from ..models import (
    ApplyTemplateRequest, Event, EventRules, Guest, Layout, LayoutObject, LayoutUpdate, OptimizationRequest, OptimizationResult, ParkingAnalysis, ParkingConfig,
    ParkingConfigUpdate, PlanStatus, ReminderActionRequest, RuleResult, User, ValidateMoveRequest, ValidateMoveResponse,
    Wedding, WhyHere,
)
from ..parking import analyze_parking
from ..repo import repo
from ..solver import reasons, rules
from ..templates import add_what_is_missing, build_room
from .weddings import empty_room, plan_sheet, status_of

router = APIRouter(prefix="/api", tags=["seating"])
log = logging.getLogger("seating")
BUSY = "A seating plan is being made right now. Please wait a moment."


def room_of(event: Event) -> Layout:
    return repo.get_layout(event.eventId) or repo.create_layout(empty_room(event))


def _venue_kind(event: Event) -> str:
    venue = repo.get_venue(event.venueId)
    return venue.classification if venue else "indoor"


# ── The room ──────────────────────────────────────────────────────────────────
@router.get("/events/{event_id}/layout")
def get_room(event_id: str, _: Wedding = Depends(my_wedding)) -> Layout:
    return room_of(event_or_404(event_id))


@router.put("/events/{event_id}/layout")
def save_room(event_id: str, body: LayoutUpdate, wedding: Wedding = Depends(my_wedding)) -> Layout:
    room_of(event_or_404(event_id))
    people = {g.guestId for g in repo.list_guests(wedding.weddingId)}

    def restrooms(objects: List[LayoutObject]) -> List[tuple]:
        return sorted((o.objectId, o.x, o.y, o.width, o.height, o.rotation, o.wheelchairFriendly) for o in objects if o.type == "restroom")

    def edit(cur: Layout) -> Layout:
        objects = body.objects if body.objects is not None else cur.objects
        chairs = {s.seatId for o in objects for s in o.seats}
        wanted = body.assignments if body.assignments is not None else cur.assignments
        clean: Dict[str, str] = {}
        for seat, guest in wanted.items():  # drop removed chairs, removed guests and double bookings
            if seat in chairs and guest in people and guest not in clean.values():
                clean[seat] = guest
        width = max([cur.canvasWidth] + [o.x + o.width + 20 for o in objects])
        height = max([cur.canvasHeight] + [o.y + o.height + 20 for o in objects])
        changed = ids.now_iso() if restrooms(objects) != restrooms(cur.objects) else cur.restroomsAt
        return cur.model_copy(update={"objects": objects, "assignments": clean, "canvasWidth": width, "canvasHeight": height, "restroomsAt": changed})

    try:
        return repo.update_layout(event_id, edit, base_version=body.baseVersion)
    except Conflict:
        raise stop(409, "This room was changed somewhere else. We have loaded the latest version.", "STALE") from None


@router.post("/events/{event_id}/layout/apply-template")
def use_template(event_id: str, body: ApplyTemplateRequest, _: Wedding = Depends(my_wedding)) -> Layout:
    event = event_or_404(event_id)
    room_of(event)
    objects, w, h = build_room(body.template, body.guestCountHint or event.expectedAttendance or 50, body.seatsPerTable, _venue_kind(event), auto_accessible=False)
    return repo.update_layout(
        event_id,
        lambda cur: cur.model_copy(update={"objects": objects, "assignments": {}, "canvasWidth": w, "canvasHeight": h, "templateUsed": body.template}),
        note=f"New room with {sum(len(o.seats) for o in objects)} chairs",
    )


@router.post("/events/{event_id}/layout/auto-fix")
def fix_room(event_id: str, wedding: Wedding = Depends(my_wedding)) -> Layout:
    """Adds missing tables/chairs only. Wheelchair locations are never placed automatically without organiser choice."""
    event = event_or_404(event_id)
    room = room_of(event)
    people = rules.guests_to_seat(repo.list_guests(wedding.weddingId), event)
    spare = 0
    last = repo.latest_result(event_id)
    if last and last.unassignedGuests:  # enough chairs on paper, but the rules need more tables
        spare = sum(rules.capacity_of(t) for t in rules.tables_of(room)) - len(people) + len(last.unassignedGuests)
    need = max(len(people), event.expectedAttendance if not rules.tables_of(room) else 1) + max(0, spare)
    kept = rules.closed_out(room, repo.list_guests(wedding.weddingId), event)
    if kept.short:  # free chairs at a table that is kept for somebody are no use to the others
        need = max(need, sum(rules.capacity_of(t) for t in rules.tables_of(room)) + kept.short)
    if need > 1500:
        raise stop(422, "A room can have at most 1,500 chairs.", "INVALID")
    kind = _venue_kind(event)
    return repo.update_layout(event_id, lambda cur: add_what_is_missing(cur, need, 0, venue=kind), note="Added the missing chairs")


@router.get("/events/{event_id}/layout/versions")
def list_versions(event_id: str, _: Wedding = Depends(my_wedding)) -> List[Dict[str, Any]]:
    return [
        {
            "versionId": v.versionId, "versionNumber": v.versionNumber, "note": v.note, "createdAt": v.createdAt,
            "seats": sum(len(o.seats) for o in v.snapshot.objects), "seated": len(v.snapshot.assignments),
        }
        for v in repo.list_snapshots(event_id)
    ]


@router.post("/events/{event_id}/layout/versions/{version_id}/restore")
def restore_version(event_id: str, version_id: str, wedding: Wedding = Depends(my_wedding)) -> Layout:
    version = found(next((v for v in repo.list_snapshots(event_id) if v.versionId == version_id), None), "version")
    snap = version.snapshot
    if event_or_404(event_id).arrangedAt > version.createdAt:  # guests changed since that version count as changed again
        repo.update_event(event_id, arrangedAt=version.createdAt)
    people = {g.guestId for g in repo.list_guests(wedding.weddingId)}
    kept = {s: g for s, g in snap.assignments.items() if g in people}
    return repo.update_layout(event_id, lambda cur: snap.model_copy(update={"assignments": kept, "version": cur.version}), note=f"Went back to: {snap_note(event_id, version_id)}")


def snap_note(event_id: str, version_id: str) -> str:
    note = next((v.note for v in repo.list_snapshots(event_id) if v.versionId == version_id), "an earlier version")
    return note.removeprefix("Went back to: ")


@router.post("/events/{event_id}/layout/validate-move")
def check_move(event_id: str, body: ValidateMoveRequest, wedding: Wedding = Depends(my_wedding)) -> ValidateMoveResponse:
    """Can this guest sit here? Only problems that involve the moved guest are reported."""
    event = event_or_404(event_id)
    answer = rules.validate_move(room_of(event), repo.list_guests(wedding.weddingId), event, body.assignments)
    mine = [c for c in answer.conflicts if body.guestId in c.guestIds]
    return ValidateMoveResponse(valid=not any(c.severity == "hard" for c in mine), conflicts=mine)


# ── Why people sit where they do (organizer only: it can name who is kept apart) ──
@router.get("/events/{event_id}/why/{guest_id}")
def why_here(event_id: str, guest_id: str, wedding: Wedding = Depends(my_wedding)) -> WhyHere:
    event, guests = event_or_404(event_id), repo.list_guests(wedding.weddingId)
    guest = found(next((g for g in guests if g.guestId == guest_id), None), "guest")
    return reasons.why(room_of(event), guests, event, guest)


@router.get("/events/{event_id}/rule-check")
def check_the_rules(event_id: str, wedding: Wedding = Depends(my_wedding)) -> List[RuleResult]:
    event = event_or_404(event_id)
    return reasons.rule_check(room_of(event), repo.list_guests(wedding.weddingId), event)


@router.put("/events/{event_id}/rules")
def save_rules(event_id: str, body: EventRules, _: Wedding = Depends(my_wedding)) -> Event:
    """The organizer has looked through the seating rules, and may have changed them or added some."""
    event, now = event_or_404(event_id), ids.now_iso()
    there = {t.objectId for t in rules.tables_of(room_of(event))}
    kept = {r.tableId for r in event.rules}  # a rule for a table that was removed later may stay, it just has no effect
    if any(r.tableId and r.tableId not in there | kept for r in body.rules):
        raise stop(422, "That table is no longer in the room. Please choose another.", "INVALID")
    if len({r.ruleId for r in body.rules}) != len(body.rules):
        raise stop(422, "Two rules have the same ID.", "INVALID")
    if len({r.ruleId for r in body.customRules}) != len(body.customRules):
        raise stop(422, "Two custom rules have the same ID.", "INVALID")
    rules_changed = (
        body.rules != event.rules
        or body.customRules != event.customRules
        or body.priorities != event.priorities
    )
    changed = {"rulesAt": now} if rules_changed else {}
    saved = found(repo.update_event(event_id, **body.model_dump(), **changed, rulesCheckedAt=now), "event")
    registry.refresh(event.weddingId)
    return saved


@router.post("/events/{event_id}/reminder")
def update_reminder(event_id: str, body: ReminderActionRequest, wedding: Wedding = Depends(my_wedding)) -> PlanStatus:
    """Persistently dismisses/ignores or deletes the seating update reminder for the current constraint state."""
    event_or_404(event_id)
    now = ids.now_iso()
    updates = {"reminderDismissedAt": now} if body.action == "dismiss" else {"reminderDeletedAt": now}
    return _status(found(repo.update_event(event_id, **updates), "event"), wedding)


# ── Making the plan ───────────────────────────────────────────────────────────
@router.post("/events/{event_id}/optimize", status_code=202)
def make_seating_plan(event_id: str, body: OptimizationRequest, _: Wedding = Depends(my_wedding)) -> Dict[str, Any]:
    event = event_or_404(event_id)
    room_of(event)
    if body.priorities is None:
        body.priorities = event.priorities
    elif body.priorities != event.priorities:
        repo.update_event(event_id, priorities=body.priorities.model_dump())
    job = workflow.start(event, body)
    if job is None:
        raise stop(409, BUSY, "BUSY")
    return _job_view(job.jobId)


def _job_view(job_id: str) -> Dict[str, Any]:
    job = found(workflow.current(job_id), "plan")
    result = repo.latest_result(job.eventId) if job.status == "SUCCEEDED" else None
    return {
        "jobId": job.jobId, "status": job.status, "step": job.step, "error": job.error,
        "result": result if result and result.resultId == job_id else None,
    }


@router.get("/jobs/{job_id}")
def get_job(job_id: str, _: Wedding = Depends(my_wedding)) -> Dict[str, Any]:
    if not ids.is_valid(job_id, "j"):
        raise stop(404, "We could not find that.", "NOT_FOUND")
    return _job_view(job_id)


@router.get("/events/{event_id}/optimization/latest")
def latest_plan_result(event_id: str, _: Wedding = Depends(my_wedding)) -> Optional[OptimizationResult]:
    return repo.latest_result(event_id)


@router.get("/events/{event_id}/plan-status")
def get_plan_status(event_id: str, wedding: Wedding = Depends(my_wedding)) -> PlanStatus:
    return _status(event_or_404(event_id), wedding)


def _status(event: Event, wedding: Wedding) -> PlanStatus:
    return status_of(wedding, event, room_of(event), repo.list_guests(wedding.weddingId), repo.get_venue(event.venueId))


@router.post("/events/{event_id}/keep-seats")
def keep_the_seats(event_id: str, wedding: Wedding = Depends(my_wedding)) -> PlanStatus:
    """The organizer has looked at the guests whose needs changed, and is happy with where they sit."""
    return _status(found(repo.update_event(event_id, arrangedAt=ids.now_iso()), "event"), wedding)


# ── Publishing and printing ───────────────────────────────────────────────────
@router.get("/events/{event_id}/plan")
def get_plan(event_id: str, published: bool = False, wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Dict[str, Any]:
    """The working plan for the organizer. The couple only ever sees what was published."""
    event = event_or_404(event_id)
    if published or user.role == "couple":
        sheet = repo.latest_published(event_id)
        if not sheet:
            raise stop(404, "The seating plan has not been published yet.", "NOT_PUBLISHED")
        return {**sheet, "published": True, "publishedAt": event.publishedAt}
    return {**plan_sheet(wedding, event, room_of(event), repo.list_guests(wedding.weddingId), repo.get_venue(event.venueId)), "published": False, "publishedAt": event.publishedAt}


@router.post("/events/{event_id}/publish")
def publish(event_id: str, wedding: Wedding = Depends(my_wedding)) -> Event:
    """The organizer's approval. Refused while any guest lacks a chair or any rule is broken."""
    event, guests = event_or_404(event_id), repo.list_guests(wedding.weddingId)
    room = room_of(event)
    status = rules.plan_status(room, guests, event)
    if not status.canPublish:
        raise stop(409, "Not ready to publish: " + " ".join(p.message for p in status.problems[:3]), "NOT_READY")
    sheet = plan_sheet(wedding, event, room, guests, repo.get_venue(event.venueId))
    if not repo.save_published(event_id, event.publishedVersion + 1, sheet):
        raise stop(409, "This plan was just published from another screen.", "STALE")
    saved = found(repo.update_event(event_id, status="published", publishedVersion=event.publishedVersion + 1, publishedAt=ids.now_iso()), "event")
    repo.audit(wedding.weddingId, wedding.ownerId, f"plan published {event_id} v{saved.publishedVersion}")
    _archive(saved, sheet)
    return saved


def _archive(event: Event, sheet: Dict[str, Any]) -> None:
    """On AWS, keeps a spreadsheet copy of each published plan in S3."""
    bucket = os.getenv("REPORT_BUCKET")
    if not bucket:
        return
    try:
        import boto3

        boto3.client("s3").put_object(
            Bucket=bucket, Key=f"plans/{event.weddingId}/{event.eventId}/v{event.publishedVersion}.csv",
            Body=_csv(sheet).encode("utf-8-sig"), ContentType="text/csv",
        )
    except Exception:
        log.exception("could not archive the plan for %s", event.eventId)  # publishing itself has already succeeded


def _cell(value: Optional[str]) -> str:
    """Guests type their own names, so make sure a spreadsheet never runs one as a formula."""
    text = value or ""
    return "'" + text if text[:1] in ("=", "+", "-", "@", "\t", "\r") else text


def _csv(sheet: Dict[str, Any]) -> str:
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Table", "Guest", "Family", "Seat", "Wheelchair-friendly seat"])
    for t in sheet["tables"]:
        for g in t["guests"]:
            writer.writerow([_cell(t["label"]), _cell(g["name"]), _cell(g["family"]), _cell(g["seat"]), "Yes" if g["accessible"] else ""])
    return out.getvalue()


@router.get("/events/{event_id}/plan.csv")
def download_plan(event_id: str, published: bool = False, wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> Response:
    return Response(("\ufeff" + _csv(get_plan(event_id, published, wedding, user))).encode(), media_type="text/csv; charset=utf-8")


# ── Parking (never mixed with seating) ────────────────────────────────────────
@router.get("/events/{event_id}/parking")
def get_parking(event_id: str, _: Wedding = Depends(our_wedding)) -> ParkingConfig:
    event_or_404(event_id)
    return repo.get_parking(event_id) or ParkingConfig(eventId=event_id, updatedAt=ids.now_iso())


@router.put("/events/{event_id}/parking")
def save_parking(event_id: str, body: ParkingConfigUpdate, _: Wedding = Depends(my_wedding)) -> ParkingConfig:
    event_or_404(event_id)
    return repo.save_parking(ParkingConfig(**body.model_dump(), eventId=event_id, updatedAt=ids.now_iso()))


@router.get("/events/{event_id}/parking/analysis")
def parking_analysis(event_id: str, wedding: Wedding = Depends(our_wedding)) -> ParkingAnalysis:
    event = event_or_404(event_id)
    others = [e for e in repo.list_events(wedding.weddingId) if e.eventId != event_id and e.venueId and e.venueId == event.venueId]
    return analyze_parking(
        event, repo.get_venue(event.venueId), repo.get_parking(event_id), [(e, repo.get_parking(e.eventId)) for e in others],
        repo.list_guests(wedding.weddingId), repo.list_parties(wedding.weddingId),
    )
