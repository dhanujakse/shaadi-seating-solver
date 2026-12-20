"""Controlled wedding tools for the AI assistant (zero direct DB access by LLM)."""
from __future__ import annotations

import secrets
import time
from typing import Any, Dict, List, Optional, Tuple

from pydantic import ValidationError

from .. import ids, registry, same, workflow
from ..access import friendly, merged, stop
from ..models import (
    CLOSE_FAMILY,
    AssistantPendingAction,
    ComfortPreferences,
    Event,
    EventCreate,
    Guest,
    GuestNew,
    GuestUpdate,
    OptimizationRequest,
    Priorities,
    RuleSide,
    SeatRule,
    User,
    Venue,
    VenueCreate,
    Wedding,
    WeddingCreate,
)
from ..parking import analyze_parking
from ..repo import repo
from ..routes import guests as guest_routes
from ..routes import weddings as wedding_routes
from ..sample import create_sample_wedding
from ..solver import changes, reasons, rules
from . import answers
from .memory import new_pending_action, save_pending_action


_norm = same.plain  # keeps the vowel signs of Tamil and Hindi, so that two different names never look the same


AGES = {"elderly": "senior citizen"}
STATUS = {"confirmed": "coming", "declined": "not coming", "not_responded": "no reply yet"}


def _nice(value: str) -> str:
    """ "27 December 2027" or "6:00 PM". Something that is neither stays, and is refused when it is approved."""
    try:
        return answers._time(value) if ":" in value else answers._day(value)
    except (ValueError, IndexError):
        return value


def _compact(value: Optional[str]) -> str:
    return same.plain(value).replace(" ", "")


def _resolve_event(
    events: List[Event],
    event_query: Optional[str],
    context: Dict[str, Any],
) -> Optional[Event]:
    if not events:
        return None
    if event_query:
        q = _norm(event_query)
        qc = _compact(event_query)
        for ev in events:
            if ev.eventId == event_query or _compact(ev.name) == qc:
                return ev
        for ev in events:
            if q and (q in _norm(ev.name) or q in _norm(ev.eventType)):
                return ev
    ctx_id = context.get("lastEventId")
    if ctx_id:
        for ev in events:
            if ev.eventId == ctx_id:
                return ev
    return events[0] if len(events) == 1 else None


def _matches_group(guest: Guest, group_filter: str) -> bool:
    qf = _compact(group_filter)
    if not qf:
        return True
    if qf in ("close", "closefamily", "hosts", "host") and guest.isCloseFamily:
        return True
    category = _compact(guest.category)  # "Family" only means that nobody has said yet who they are
    if category != "family" and (qf in category or category in qf):
        return True
    if guest.familyGroupName and (qf.removesuffix("family") or qf) in _compact(guest.familyGroupName):
        return True
    # Common synonyms for side A / side B
    if "bride" in qf and ("bride" in _compact(guest.category) or "sidea" in _compact(guest.category)):
        return True
    if "groom" in qf and ("groom" in _compact(guest.category) or "sideb" in _compact(guest.category)):
        return True
    return False


def _guest_brief(
    g: Guest,
    events: List[Event],
    is_couple: bool,
    event_filter: Optional[Event] = None,
) -> Dict[str, Any]:
    target_events = [event_filter] if event_filter else events
    att = {
        ev.name: rules.status_for(g, ev.eventId)
        for ev in target_events
    }
    # Phone numbers are never given to an AI service. The couple gets what they also see under Invitation.
    row: Dict[str, Any] = {"name": g.name, "family": g.familyGroupName or "", "ageCategory": g.ageCategory or "adult", "requiresAccessibleSeat": g.requiresAccessibleSeat, "attendance": att}
    if not is_couple:
        row.update(guestId=g.guestId, category=g.category, relationship=g.relationship or "", isCloseFamily=g.isCloseFamily)
    return row


def _family_id(guests: List[Guest], family: Optional[str]) -> Optional[str]:
    """Families who answered a form together have an ID. Somebody added to that family by name must get it too."""
    return next((g.familyGroupId for g in guests if family and g.familyGroupName == family and g.familyGroupId), None)


def _group_name(wedding: Wedding, said: Optional[str]) -> str:
    """The group as it is written in Settings."""
    return next((label for label in wedding.customGroupLabels if _compact(label) == _compact(said)), (said or "").strip() or "Family")


def _rule_side(wedding: Wedding, guests: List[Guest], kind: str, value: str) -> Optional[RuleSide]:
    if kind == "group":
        if _compact(value) in ("close", "closefamily", "hosts"):
            return RuleSide(kind="group", value=CLOSE_FAMILY)
        label = _group_name(wedding, value)
        return RuleSide(kind="group", value=label) if label in wedding.customGroupLabels else None
    wanted = _compact(value).removesuffix("family") or _compact(value)
    keys = {rules.family_key(g) for g in guests if _compact(g.familyGroupName).removesuffix("family") == wanted}
    return RuleSide(kind="family", value=keys.pop()) if len(keys) == 1 else None


def _resolve_guests(guests: List[Guest], query: str) -> List[Guest]:
    qn = _norm(query)
    qc = _compact(query)
    if not qc:
        return []
    exact = [g for g in guests if g.guestId == query or _compact(g.name) == qc]
    if exact:
        return exact
    return [
        g
        for g in guests
        if qn in _norm(g.name)
        or (g.familyGroupName and qn in _norm(g.familyGroupName))
        or (g.relationship and qn in _norm(g.relationship))
        or qc in _compact(f"{g.name} {g.familyGroupName or ''}")
    ]


# ── Tool Definitions ──────────────────────────────────────────────────────────
def tool_schemas(role: str) -> List[Dict[str, Any]]:
    read_tools: List[Dict[str, Any]] = [
        {
            "type": "function",
            "function": {
                "name": "get_events",
                "description": "List all events in the current wedding with dates, times, venue, and status.",
                "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
            },
        },
        {
            "type": "function",
            "function": {
                "name": "get_event_guest_summary",
                "description": (
                    "Get confirmed, declined, and awaiting guest counts, age breakdown (adult/elderly/child), "
                    "accessible seat needs, and group breakdown for an event. Can filter by a group such as "
                    "\"Bride's side\", \"Groom's side\", \"Friends\", \"VIP\", or a family name."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "event_name_or_id": {"type": "string", "description": "Event name or ID (optional if obvious from context)."},
                        "group_filter": {"type": "string", "description": "Optional group, side, or family filter (e.g. \"Bride's side\", \"Friends\", \"Sharma\")."},
                    },
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "search_guests",
                "description": "Search guests in this wedding by name, family name, category/side, or relationship.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {"type": "string", "description": "Name, family, relationship, or empty for list."},
                        "event_name_or_id": {"type": "string"},
                        "status_filter": {"type": "string", "enum": ["confirmed", "declined", "expected", "not_responded", "manually_estimated"]},
                        "group_filter": {"type": "string"},
                    },
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "get_family_relationships",
                "description": "List family members, relationships, close-family status, and seating companions for a guest or family name.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "query": {"type": "string", "description": "Guest name or family name."},
                    },
                    "required": ["query"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "get_seating_summary",
                "description": "Get seating status, table capacities, seated count, unassigned guests, rule warnings, and changes needed for an event.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "event_name_or_id": {"type": "string"},
                    },
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "get_parking_summary",
                "description": "Get estimated vehicles, available parking spaces, and parking warnings for an event.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "event_name_or_id": {"type": "string"},
                    },
                },
            },
        },
    ]

    steps_tool: Dict[str, Any] = {
        "type": "function",
        "function": {
            "name": "get_steps",
            "description": "The exact steps on this website for something the user wants to do by themselves. Use it for every 'how do I' question.",
            "parameters": {"type": "object", "properties": {"topic": {"type": "string", "enum": sorted(answers.GUIDES)}}, "required": ["topic"]},
        },
    }
    if role != "organizer":
        return [t for t in read_tools if t["function"]["name"] != "get_family_relationships"]
    read_tools.append(steps_tool)

    organizer_tools: List[Dict[str, Any]] = [
        {
            "type": "function",
            "function": {
                "name": "find_duplicate_guests",
                "description": "Detect possible duplicate entries in the wedding guest list.",
                "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
            },
        },
        {
            "type": "function",
            "function": {
                "name": "explain_guest_seat",
                "description": "Explain why a guest sits at their assigned table/seat in an event.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "guest_name_or_id": {"type": "string"},
                        "event_name_or_id": {"type": "string"},
                    },
                    "required": ["guest_name_or_id"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "propose_create_event",
                "description": "Prepare a preview to create a new event inside this wedding (e.g. Mehendi, Sangeet, Wedding Ceremony, Reception).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "event_type": {"type": "string"},
                        "date": {"type": "string", "description": "YYYY-MM-DD"},
                        "start_time": {"type": "string", "description": "HH:MM (24h)"},
                        "end_time": {"type": "string", "description": "HH:MM (24h)"},
                        "expected_attendance": {"type": "integer"},
                    },
                    "required": ["name", "date"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "propose_create_venue",
                "description": "Prepare a preview to create a physical venue for this wedding.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "venue_type": {
                            "type": "string",
                            "enum": ["marriage_hall", "banquet_hall", "outdoor_lawn", "garden", "community_hall", "open_air", "multi_area", "custom"],
                        },
                        "classification": {"type": "string", "enum": ["indoor", "outdoor", "hybrid"]},
                        "seating_capacity": {"type": "integer"},
                        "address": {"type": "string"},
                    },
                    "required": ["name"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "propose_add_guest",
                "description": "Prepare a preview to add a new guest (requires organizer approval before saving).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "name": {"type": "string"},
                        "family_name": {"type": "string"},
                        "category": {"type": "string"},
                        "relationship": {"type": "string"},
                        "age_category": {"type": "string", "enum": ["adult", "elderly", "child"]},
                        "requires_accessible_seat": {"type": "boolean"},
                        "attending_status": {"type": "string", "enum": ["confirmed", "expected", "declined", "not_responded", "manually_estimated"]},
                    },
                    "required": ["name"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "propose_update_guest_attendance",
                "description": "Prepare a preview to update one or more guests' attendance status for an event (requires approval).",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "guest_names_or_ids": {"type": "array", "items": {"type": "string"}},
                        "event_name_or_id": {"type": "string"},
                        "attending_status": {"type": "string", "enum": ["confirmed", "declined", "expected", "not_responded", "manually_estimated"]},
                    },
                    "required": ["guest_names_or_ids", "attending_status"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "propose_update_guest_details",
                "description": "Prepare a preview to update guest details such as family, category, relationship, ageCategory, accessible seat, or seating location wishes.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "guest_name_or_id": {"type": "string"},
                        "family_name": {"type": "string"},
                        "category": {"type": "string"},
                        "relationship": {"type": "string"},
                        "age_category": {"type": "string", "enum": ["adult", "elderly", "child"]},
                        "requires_accessible_seat": {"type": "boolean"},
                        "prefer_near_entrance": {"type": "boolean"},
                        "prefer_near_stage": {"type": "boolean"},
                        "prefer_near_restroom": {"type": "boolean"},
                        "prefer_sheltered": {"type": "boolean"},
                    },
                    "required": ["guest_name_or_id"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "propose_seating_plan",
                "description": (
                    "Translate a natural-language seating instruction into structured constraints/priorities and "
                    "prepare a preview to run the deterministic OR-Tools seating solver (requires organizer approval)."
                ),
                "parameters": {
                    "type": "object",
                    "properties": {
                        "event_name_or_id": {"type": "string"},
                        "instruction_summary": {"type": "string"},
                        "preserve_existing": {"type": "boolean", "description": "True to minimize moving already-seated guests."},
                        "keep_elderly_near_entrance": {"type": "boolean"},
                        "prioritize_family_together": {"type": "boolean"},
                        "hosts_near_stage": {"type": "boolean"},
                        "seat_rule": {
                            "type": "object",
                            "description": "Optional explicit rule to add.",
                            "properties": {
                                "kind": {"type": "string", "enum": ["near", "together", "apart"]},
                                "subject_kind": {"type": "string", "enum": ["group", "family"]},
                                "subject_value": {"type": "string"},
                                "other_kind": {"type": "string", "enum": ["group", "family"]},
                                "other_value": {"type": "string"},
                                "place": {"type": "string", "enum": ["stage", "entrance", "restroom"]},
                            },
                        },
                    },
                    "required": ["instruction_summary"],
                },
            },
        },
        {
            "type": "function",
            "function": {
                "name": "propose_delete_guest",
                "description": "High-risk: prepare a confirmation card showing impact before deleting a guest.",
                "parameters": {
                    "type": "object",
                    "properties": {
                        "guest_name_or_id": {"type": "string"},
                    },
                    "required": ["guest_name_or_id"],
                },
            },
        },
    ]
    return [*read_tools, *organizer_tools]


# ── Tool Execution ────────────────────────────────────────────────────────────
def execute_tool(
    name: str,
    args: Dict[str, Any],
    wedding: Wedding,
    user: User,
    context: Dict[str, Any],
) -> Tuple[Dict[str, Any], Optional[AssistantPendingAction]]:
    wid = wedding.weddingId
    is_couple = user.role != "organizer"
    events = repo.list_events(wid)
    guests = repo.list_guests(wid)
    venues = {v.venueId: v for v in repo.list_venues(wid)}
    parties = repo.list_parties(wid)

    if name == "get_events":
        return {
            "weddingName": wedding.name,
            "events": [
                {
                    "eventId": ev.eventId,
                    "name": ev.name,
                    "eventType": ev.eventType,
                    "date": ev.date,
                    "startTime": ev.startTime,
                    "endTime": ev.endTime,
                    "venue": venues[ev.venueId].name if ev.venueId and ev.venueId in venues else None,
                    "status": ev.status,
                    "expectedAttendance": ev.expectedAttendance,
                }
                for ev in events
            ],
        }, None

    if name == "get_event_guest_summary":
        ev = _resolve_event(events, args.get("event_name_or_id"), context)
        if not ev:
            return {
                "needsClarification": True,
                "message": "Multiple events exist; please ask which event the user means.",
                "availableEvents": [e.name for e in events],
            }, None
        context["lastEventId"] = ev.eventId
        group_filter = args.get("group_filter") or ""
        if group_filter:
            context["lastGroupFilter"] = group_filter
        filtered = [g for g in guests if _matches_group(g, group_filter)] if group_filter else guests
        room = repo.get_layout(ev.eventId) or wedding_routes.empty_room(ev)
        summary = wedding_routes._numbers(ev, filtered, room, parties)
        by_group: Dict[str, int] = {}
        for g in filtered:
            if rules.status_for(g, ev.eventId) == "confirmed":
                by_group[g.category] = by_group.get(g.category, 0) + 1
        return {
            "event": {"eventId": ev.eventId, "name": ev.name, "date": ev.date},
            "groupFilter": group_filter or None,
            "matchingGuestsTotal": len(filtered),
            "confirmed": summary["people"]["confirmed"],
            "declined": summary["people"]["declined"],
            "awaitingReply": summary["people"]["waiting"],
            "confirmedAges": summary["ages"],
            "accessibleSeatsNeeded": summary["accessible"]["needed"],
            "accessibleSeatsAvailable": summary["accessible"]["available"],
            "totalChairsInRoom": summary["totalSeats"],
            "guestsNeedingSeats": summary["toSeat"],
            "confirmedByCategory": by_group,
        }, None

    if name == "search_guests":
        ev = _resolve_event(events, args.get("event_name_or_id"), context) if args.get("event_name_or_id") else None
        if ev:
            context["lastEventId"] = ev.eventId
        query = args.get("query", "")
        group_filter = args.get("group_filter") or ""
        status_filter = args.get("status_filter") or ""
        matched = _resolve_guests(guests, query) if query else list(guests)
        if group_filter:
            matched = [g for g in matched if _matches_group(g, group_filter)]
            context["lastGroupFilter"] = group_filter
        if status_filter:
            target_ev = ev or _resolve_event(events, None, context) or (events[0] if events else None)
            if target_ev:
                matched = [g for g in matched if rules.status_for(g, target_ev.eventId) == status_filter]
        context["lastGuestIds"] = [g.guestId for g in matched[:20]]
        return {
            "count": len(matched),
            "guests": [_guest_brief(g, events, is_couple, ev) for g in matched[:25]],
            "truncated": len(matched) > 25,
        }, None

    if name == "get_family_relationships" and not is_couple:
        query = args.get("query", "")
        matched = _resolve_guests(guests, query)
        if not matched:
            return {"found": False, "matches": []}, None
        fam_keys = {rules.family_key(g) for g in matched}
        members = [g for g in guests if rules.family_key(g) in fam_keys]
        by_id = {g.guestId: g.name for g in guests}
        out = []
        for g in members:
            item: Dict[str, Any] = {
                "guestId": g.guestId,
                "name": g.name,
                "family": g.familyGroupName or "",
                "category": g.category,
                "relationship": g.relationship or "",
                "ageCategory": g.ageCategory or "adult",
                "isCloseFamily": g.isCloseFamily,
                "preferredCompanions": [by_id[i] for i in g.preferredCompanionIds if i in by_id],
            }
            if not is_couple:
                item["keepApartFrom"] = [by_id[i] for i in g.incompatibleGuestIds if i in by_id]
            out.append(item)
        context["lastGuestIds"] = [m.guestId for m in members[:20]]
        return {"found": True, "familyMembers": out}, None

    if name == "get_seating_summary":
        ev = _resolve_event(events, args.get("event_name_or_id"), context)
        if not ev:
            return {
                "needsClarification": True,
                "availableEvents": [e.name for e in events],
            }, None
        context["lastEventId"] = ev.eventId
        if is_couple:
            sheet = repo.latest_published(ev.eventId)
            if not sheet:
                return {"event": ev.name, "published": False, "message": "The seating plan has not been published yet."}, None
            return {
                "event": ev.name,
                "published": True,
                "seated": sheet.get("seated", 0),
                "tables": [
                    {"label": t["label"], "capacity": t["capacity"], "guestCount": len(t["guests"])}
                    for t in sheet.get("tables", [])
                ],
            }, None
        room = repo.get_layout(ev.eventId) or wedding_routes.empty_room(ev)
        plan = wedding_routes.status_of(wedding, ev, room, guests, venues.get(ev.venueId or ""))
        need_seat = rules.guests_to_seat(guests, ev)
        seated_ids = set(room.assignments.values())
        unassigned = [g.name for g in need_seat if g.guestId not in seated_ids]
        by_table = []
        by_id = {g.guestId: g for g in guests}
        for t in rules.tables_of(room):
            names = [by_id[room.assignments[s.seatId]].name for s in t.seats if room.assignments.get(s.seatId) in by_id]
            by_table.append({"label": t.label, "capacity": rules.capacity_of(t), "seatedNames": names})
        return {
            "event": ev.name,
            "status": ev.status,
            "totalChairs": plan.totalSeats,
            "guestsToSeat": plan.toSeat,
            "seatedCount": plan.seated,
            "unassignedCount": len(unassigned),
            "unassignedNames": unassigned[:20],
            "canPublish": plan.canPublish,
            "changeCount": plan.changeCount,
            "warnings": plan.warnings,
            "problems": [p.message for p in plan.problems],
            "tables": by_table,
        }, None

    if name == "get_parking_summary":
        ev = _resolve_event(events, args.get("event_name_or_id"), context)
        if not ev:
            return {"needsClarification": True, "availableEvents": [e.name for e in events]}, None
        context["lastEventId"] = ev.eventId
        others = [e for e in events if e.eventId != ev.eventId and e.venueId and e.venueId == ev.venueId]
        analysis = analyze_parking(
            ev,
            venues.get(ev.venueId or ""),
            repo.get_parking(ev.eventId),
            [(o, repo.get_parking(o.eventId)) for o in others],
            guests,
            parties,
        )
        return analysis.model_dump(), None

    if is_couple:
        raise stop(403, "Only the wedding organizer can perform this action.", "ORGANIZER_ONLY")

    if name == "get_steps":
        return {"steps": answers.GUIDES[args["topic"]][1]} if args.get("topic") in answers.GUIDES else {"error": "Unknown topic."}, None

    if name == "find_duplicate_guests":
        dups = same.pairs(guests)
        return {
            "duplicateCount": len(dups),
            "pairs": [
                {
                    "keep": {"guestId": a.guestId, "name": a.name, "family": a.familyGroupName},
                    "duplicate": {"guestId": b.guestId, "name": b.name, "family": b.familyGroupName},
                    "highConfidence": sure,
                }
                for a, b, sure in dups[:15]
            ],
        }, None

    if name == "explain_guest_seat":
        ev = _resolve_event(events, args.get("event_name_or_id"), context)
        if not ev:
            return {"needsClarification": True, "availableEvents": [e.name for e in events]}, None
        matches = _resolve_guests(guests, args.get("guest_name_or_id", ""))
        if len(matches) != 1:
            return {
                "needsClarification": True,
                "matches": [f"{g.name} ({g.familyGroupName or g.category})" for g in matches[:8]],
            }, None
        room = repo.get_layout(ev.eventId) or wedding_routes.empty_room(ev)
        why = reasons.why(room, guests, ev, matches[0])
        return why.model_dump(), None

    if name == "propose_create_event":
        ev_name = (args.get("name") or "").strip()
        ev_date = (args.get("date") or wedding.startDate).strip()
        if not ev_name:
            return {"error": "Event name is required."}, None
        payload = {
            "name": ev_name,
            "eventType": args.get("event_type") or ev_name,
            "date": ev_date,
            "startTime": args.get("start_time") or "18:00",
            "endTime": args.get("end_time") or "22:00",
            "expectedAttendance": int(args.get("expected_attendance") or 120),
        }
        action = save_pending_action(
            wid,
            user.username,
            new_pending_action(
                kind="create_event",
                risk="medium",
                title=f"Add event: {ev_name}",
                summary=f"{_nice(ev_date)}, {_nice(payload['startTime'])} to {_nice(payload['endTime'])}.",
                payload=payload,
                impact=[f"Guests expected: {payload['expectedAttendance']}", "You can change the time and choose the venue later, in Events."],
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "summary": action.summary}, action

    if name == "propose_create_venue":
        v_name = (args.get("name") or "").strip()
        if not v_name:
            return {"error": "Venue name is required."}, None
        payload = {
            "name": v_name,
            "venueType": args.get("venue_type") or "banquet_hall",
            "classification": args.get("classification") or "indoor",
            "seatingCapacity": int(args.get("seating_capacity") or 200),
            "address": args.get("address"),
        }
        action = save_pending_action(
            wid,
            user.username,
            new_pending_action(
                kind="create_venue",
                risk="medium",
                title=f"Create venue: {v_name}",
                summary=f"Add venue '{v_name}' ({payload['classification']}, capacity {payload['seatingCapacity']}).",
                payload=payload,
                impact=[f"Type: {payload['venueType']}", f"Capacity: {payload['seatingCapacity']} guests"],
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "summary": action.summary}, action

    if name == "propose_add_guest":
        gname = (args.get("name") or "").strip()
        if not gname:
            return {"error": "Guest name is required."}, None
        fam = (args.get("family_name") or "").strip() or None
        twins = same.Known(guests).all(gname, fam)
        warnings = (
            [f"Possible duplicate already on list: {twins[0].name} ({twins[0].familyGroupName or twins[0].category})."]
            if twins
            else []
        )
        payload = {
            "name": gname,
            "familyGroupName": fam,
            "category": _group_name(wedding, args.get("category")),
            "relationship": args.get("relationship"),
            "ageCategory": args.get("age_category") or "adult",
            "requiresAccessibleSeat": bool(args.get("requires_accessible_seat", False)),
            "attendingStatus": args.get("attending_status") or "confirmed",
            "allowDuplicate": bool(twins),
        }
        action = save_pending_action(
            wid,
            user.username,
            new_pending_action(
                kind="add_guest",
                risk="medium",
                title=f"Add guest: {gname}",
                summary=f"{gname}{f', {fam} family' if fam else ''}, {AGES.get(payload['ageCategory'], payload['ageCategory'])}, {STATUS.get(payload['attendingStatus'], payload['attendingStatus'])}.",
                payload=payload,
                impact=[f"Group: {payload['category']}", "You can change everything later, in Guests."],
                warnings=warnings,
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "summary": action.summary, "warnings": warnings}, action

    if name == "propose_update_guest_attendance":
        ev = _resolve_event(events, args.get("event_name_or_id"), context)
        if not ev:
            return {"needsClarification": True, "availableEvents": [e.name for e in events]}, None
        queries = args.get("guest_names_or_ids") or []
        resolved: List[Guest] = []
        ambiguous: List[str] = []
        for q in queries:
            hits = _resolve_guests(guests, q)
            if len(hits) == 1:
                resolved.append(hits[0])
            elif len(hits) > 1:
                ambiguous.append(f"{q}: " + ", ".join(h.name for h in hits[:4]))
            else:
                ambiguous.append(f"{q}: not found")
        if ambiguous or not resolved:
            return {"needsClarification": True, "issues": ambiguous}, None
        new_status = args["attending_status"]
        impact = [
            f"{g.name}: {rules.status_for(g, ev.eventId)} -> {new_status}"
            for g in resolved
        ]
        action = save_pending_action(
            wid,
            user.username,
            new_pending_action(
                kind="update_attendance",
                risk="medium",
                title=f"Update {ev.name} attendance ({len(resolved)} guest{'s' if len(resolved) != 1 else ''})",
                summary=f"Set {len(resolved)} guest(s) to '{new_status}' for {ev.name}.",
                payload={
                    "eventId": ev.eventId,
                    "eventName": ev.name,
                    "guestIds": [g.guestId for g in resolved],
                    "attendingStatus": new_status,
                },
                impact=impact,
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "impact": impact}, action

    if name == "propose_update_guest_details":
        hits = _resolve_guests(guests, args.get("guest_name_or_id", ""))
        if len(hits) != 1:
            return {
                "needsClarification": True,
                "matches": [f"{g.name} ({g.familyGroupName or g.category})" for g in hits[:8]],
            }, None
        g = hits[0]
        updates: Dict[str, Any] = {}
        impact: List[str] = []
        for src, dst in (
            ("family_name", "familyGroupName"),
            ("category", "category"),
            ("relationship", "relationship"),
            ("age_category", "ageCategory"),
            ("requires_accessible_seat", "requiresAccessibleSeat"),
        ):
            if src in args and args[src] is not None:
                updates[dst] = _group_name(wedding, args[src]) if dst == "category" else args[src]
                impact.append(f"{src.replace('_', ' ').capitalize()}: {updates[dst]}")
        wishes: Dict[str, Any] = {}
        for src, dst in (
            ("prefer_near_entrance", "preferNearEntrance"),
            ("prefer_near_stage", "preferNearStage"),
            ("prefer_near_restroom", "preferNearRestroom"),
            ("prefer_sheltered", "preferSheltered"),
        ):
            if src in args and args[src] is not None:
                wishes[dst] = bool(args[src])
                impact.append(f"{src.replace('_', ' ').capitalize()}: {'yes' if args[src] else 'no'}")
        if not updates and not wishes:
            return {"error": "No fields to update were provided."}, None
        action = save_pending_action(
            wid,
            user.username,
            new_pending_action(
                kind="update_guest_details",
                risk="medium",
                title=f"Update details for {g.name}",
                summary=f"Apply {len(impact)} detail update(s) to {g.name}.",
                payload={"guestId": g.guestId, "updates": updates, "wishes": wishes},
                impact=impact,
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "impact": impact}, action

    if name == "propose_seating_plan":
        ev = _resolve_event(events, args.get("event_name_or_id"), context)
        if not ev:
            return {"needsClarification": True, "availableEvents": [e.name for e in events]}, None
        context["lastEventId"] = ev.eventId
        room = repo.get_layout(ev.eventId) or wedding_routes.empty_room(ev)
        priorities = ev.priorities.model_copy()
        if args.get("prioritize_family_together"):
            priorities.familyTogether = "high"
        if args.get("hosts_near_stage"):
            priorities.hostsNearStage = "high"
        if args.get("keep_elderly_near_entrance"):
            priorities.shortWalk = "high"

        new_rule_dict: Optional[Dict[str, Any]] = None
        sr = args.get("seat_rule")
        if isinstance(sr, dict) and sr.get("kind") and sr.get("subject_value"):
            who = _rule_side(wedding, guests, sr.get("subject_kind", "group"), sr["subject_value"])
            other = _rule_side(wedding, guests, sr.get("other_kind", "family"), sr["other_value"]) if sr.get("other_value") else None
            if who is None or sr.get("other_value") and other is None:
                return {"needsClarification": True, "message": "That group or family is not in this wedding.", "groups": [*wedding.customGroupLabels, "Close family"]}, None
            try:
                rule_obj = SeatRule(ruleId=f"rule_{secrets.token_hex(4)}", kind=sr["kind"], who=who, other=other, place=sr.get("place"))
            except ValidationError as err:
                return {"needsClarification": True, "message": friendly(err)}, None
            new_rule_dict = rule_obj.model_dump()

        problems = [p.message for p in rules.preflight(room, guests, ev)]
        need_count = len(rules.guests_to_seat(guests, ev))
        chair_count = sum(rules.capacity_of(t) for t in rules.tables_of(room))
        impact = [
            f"{need_count} guests to seat, {chair_count} chairs in the room",
            "People who already have a good seat keep it as far as possible" if args.get("preserve_existing", True) else "Everyone gets a new seat",
        ]
        if args.get("keep_elderly_near_entrance"):
            impact.append("Seniors sit near the entrance")
        if new_rule_dict:
            impact.append(f"Add a seating rule: {sr['subject_value']}, {sr['kind']} {sr.get('other_value') or sr.get('place') or ''}".strip())
        if wedding.guestSource == "list" and not ev.rulesCheckedAt and not new_rule_dict:
            problems = [*problems, "You have not looked through the seating rules for this event yet. You will find them under Seating."]

        action = save_pending_action(
            wid,
            user.username,
            new_pending_action(
                kind="seating_plan",
                risk="medium",
                title=f"Make the seating plan: {ev.name}",
                summary=args.get("instruction_summary") or f"Everyone who is coming to {ev.name} gets a seat.",
                payload={
                    "eventId": ev.eventId,
                    "preserveExisting": bool(args.get("preserve_existing", True)),
                    "priorities": priorities.model_dump(),
                    "keepElderlyNearEntrance": bool(args.get("keep_elderly_near_entrance", False)),
                    "newRule": new_rule_dict,
                },
                impact=impact,
                warnings=problems,
            ),
        )
        return {
            "previewCreated": True,
            "actionId": action.actionId,
            "impact": impact,
            "preflightWarnings": problems,
        }, action

    if name == "propose_delete_guest":
        hits = _resolve_guests(guests, args.get("guest_name_or_id", ""))
        if len(hits) != 1:
            return {
                "needsClarification": True,
                "matches": [f"{g.name} ({g.familyGroupName or g.category})" for g in hits[:8]],
            }, None
        g = hits[0]
        seated_in = []
        for ev in events:
            rm = repo.get_layout(ev.eventId)
            if rm and g.guestId in rm.assignments.values():
                seated_in.append(ev.name)
        impact = [
            f"Family or group: {g.familyGroupName or g.category}",
            f"Has a seat at: {', '.join(seated_in)}" if seated_in else "Has no seat yet",
        ]
        action = save_pending_action(
            wid,
            user.username,
            new_pending_action(
                kind="delete_guest",
                risk="high",
                title=f"Remove guest: {g.name}",
                summary=f"{g.name} leaves your guest list.",
                payload={"guestId": g.guestId, "guestName": g.name},
                impact=impact,
                warnings=["They leave every event, and their chair becomes free. This cannot be undone."],
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "impact": impact}, action

    return {"error": f"Unknown tool: {name}"}, None


def apply_pending_action(
    action: AssistantPendingAction,
    wedding: Wedding,
    user: User,
) -> Dict[str, Any]:
    if action.expiresAt < time.time():
        raise stop(410, "This approval preview has expired. Please ask the assistant again.", "EXPIRED")
    if user.role != "organizer":
        raise stop(403, "Only the wedding organizer can confirm changes.", "ORGANIZER_ONLY")

    try:
        return _do_action(action, wedding, user)
    finally:
        registry.refresh(wedding.weddingId)


def _do_action(action: AssistantPendingAction, wedding: Wedding, user: User) -> Dict[str, Any]:
    wid = wedding.weddingId
    p = action.payload

    if action.kind == "create_event":
        body = EventCreate(**p)
        now = ids.now_iso()
        event = Event(
            **body.model_dump(),
            eventId=ids.new_id(wid, "e"),
            weddingId=wid,
            createdAt=now,
            updatedAt=now,
        )
        repo.create_layout(wedding_routes.empty_room(event))
        repo.save_event(event)
        repo.audit(wid, user.username, f"assistant created event {event.name}")
        return {"summary": f"{event.name} was added.", "eventId": event.eventId}

    if action.kind == "create_venue":
        body = VenueCreate(**p)
        now = ids.now_iso()
        venue = Venue(
            **body.model_dump(),
            venueId=ids.new_id(wid, "v"),
            weddingId=wid,
            createdAt=now,
            updatedAt=now,
        )
        repo.save_venue(venue)
        repo.audit(wid, user.username, f"assistant created venue {venue.name}")
        return {"summary": f"Added venue '{venue.name}' (capacity {venue.seatingCapacity}).", "venueId": venue.venueId}

    if action.kind == "add_guest":
        body = GuestNew(
            name=p["name"],
            familyGroupName=p.get("familyGroupName"),
            category=p.get("category", "Family"),
            relationship=p.get("relationship"),
            ageCategory=p.get("ageCategory", "adult"),
            requiresAccessibleSeat=bool(p.get("requiresAccessibleSeat", False)),
            attendingStatus=p.get("attendingStatus", "confirmed"),
            allowDuplicate=bool(p.get("allowDuplicate", False)),
        )
        guests = repo.list_guests(wid)
        body.familyGroupId = _family_id(guests, body.familyGroupName)
        guest = guest_routes._new_guest(body, wid, body.attendingStatus, {}, repo.list_events(wid))
        guest.notSameAs = [g.guestId for g in same.Known(guests).all(body.name, body.familyGroupName)]
        repo.save_guests([guest])
        repo.audit(wid, user.username, f"assistant added guest {guest.name}")
        return {"summary": f"{guest.name} was added to the guest list.", "guestId": guest.guestId}

    if action.kind == "update_attendance":
        ev_id = p["eventId"]
        status = p["attendingStatus"]
        for gid in p["guestIds"]:
            guest_routes._set_answer(gid, ev_id, {"attendingStatus": status})
        repo.audit(wid, user.username, f"assistant updated attendance ({len(p['guestIds'])}) for {ev_id}")
        return {"summary": f"Updated attendance to '{status}' for {len(p['guestIds'])} guest(s)."}

    if action.kind == "update_guest_details":
        gid = p["guestId"]
        updates = p.get("updates", {})
        wishes = p.get("wishes", {})

        if "familyGroupName" in updates:
            updates = {**updates, "familyGroupId": _family_id(repo.list_guests(wid), updates["familyGroupName"])}

        def edit(g: Guest) -> Guest:
            comfort = {"comfortPreferences": {**g.comfortPreferences.model_dump(), **wishes}} if wishes else {}
            return guest_routes._noted(merged(Guest, g, GuestUpdate(**updates, **comfort)), g)

        updated = repo.update_guest(gid, edit)
        if not updated:
            raise stop(404, "That guest no longer exists.", "NOT_FOUND")
        repo.audit(wid, user.username, f"assistant updated guest {updated.name}")
        return {"summary": f"Updated details for {updated.name}."}

    if action.kind == "seating_plan":
        ev_id = p["eventId"]
        ev = repo.get_event(ev_id)
        if not ev:
            raise stop(404, "That event no longer exists.", "NOT_FOUND")
        if p.get("keepElderlyNearEntrance"):
            for g in repo.list_guests(wid):
                if g.ageCategory == "elderly" and not g.comfortPreferences.preferNearEntrance:
                    repo.update_guest(
                        g.guestId,
                        lambda cur: guest_routes._noted(
                            cur.model_copy(
                                update={
                                    "comfortPreferences": cur.comfortPreferences.model_copy(
                                        update={"preferNearEntrance": True, "preferShortWalk": True}
                                    )
                                }
                            ),
                            cur,
                        ),
                    )
        event_updates: Dict[str, Any] = {
            "priorities": Priorities(**p["priorities"]).model_dump()
        }
        if p.get("newRule"):
            cur_rules = [*ev.rules, SeatRule(**p["newRule"])]
            event_updates["rules"] = [r.model_dump() for r in cur_rules]
            event_updates["rulesAt"] = ids.now_iso()
            event_updates["rulesCheckedAt"] = ids.now_iso()
        ev = repo.update_event(ev_id, **event_updates) or ev
        req = OptimizationRequest(
            preserveExisting=bool(p.get("preserveExisting", True)),
            priorities=Priorities(**p["priorities"]),
        )
        job = workflow.start(ev, req)
        if not job:
            raise stop(409, "A seating plan is already being made right now.", "BUSY")
        repo.audit(wid, user.username, f"assistant started seating plan {ev_id}")
        return {"summary": f"Making the seating plan for {ev.name}.", "jobId": job.jobId}

    if action.kind == "delete_guest":
        g = repo.get_guest(p["guestId"])
        if not g:
            raise stop(404, "That guest no longer exists.", "NOT_FOUND")
        repo.delete_guest(g)
        repo.audit(wid, user.username, f"assistant deleted guest {g.name}")
        return {"summary": f"{g.name} was removed."}

    raise stop(400, "Unsupported pending action.", "INVALID")


# ── Workspace-level tools (used on /app before selecting a wedding) ──────────
WORKSPACE_SCOPE = "__workspace__"


def workspace_tool_schemas(role: str) -> List[Dict[str, Any]]:
    schemas: List[Dict[str, Any]] = [
        {
            "type": "function",
            "function": {
                "name": "list_my_weddings",
                "description": "List all wedding projects the signed-in user currently has in VivahSthan.",
                "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
            },
        },
    ]
    if role == "organizer":
        schemas.extend(
            [
                {
                    "type": "function",
                    "function": {
                        "name": "propose_create_wedding",
                        "description": "Prepare a preview to create a new wedding project when the organizer has no wedding yet or wants a new one.",
                        "parameters": {
                            "type": "object",
                            "properties": {
                                "couple_names": {"type": "string", "description": "e.g. 'Arjun & Meera'"},
                                "start_date": {"type": "string", "description": "YYYY-MM-DD"},
                                "end_date": {"type": "string", "description": "YYYY-MM-DD (optional for single-day wedding)"},
                                "guest_source": {"type": "string", "enum": ["ask", "list"]},
                            },
                            "required": ["couple_names", "start_date"],
                        },
                    },
                },
                {
                    "type": "function",
                    "function": {
                        "name": "propose_create_sample_wedding",
                        "description": "Prepare a preview to generate a ready-to-explore sample Indian wedding with events, venue, and 400 guests.",
                        "parameters": {"type": "object", "properties": {}, "additionalProperties": False},
                    },
                },
            ]
        )
    return schemas


def execute_workspace_tool(
    name: str,
    args: Dict[str, Any],
    user: User,
) -> Tuple[Dict[str, Any], Optional[AssistantPendingAction]]:
    if name == "list_my_weddings":
        weddings = (
            repo.list_weddings(user.username)
            if user.role == "organizer"
            else ([repo.get_wedding(user.weddingId)] if user.weddingId and repo.get_wedding(user.weddingId) else [])
        )
        return {
            "count": len(weddings),
            "weddings": [
                {
                    "weddingId": w.weddingId,
                    "name": w.name,
                    "coupleOrFamilyNames": w.coupleOrFamilyNames,
                    "startDate": w.startDate,
                    "endDate": w.endDate,
                }
                for w in weddings
                if w is not None
            ],
        }, None

    if user.role != "organizer":
        raise stop(403, "Only an organizer can create weddings.", "ORGANIZER_ONLY")

    if name == "propose_create_wedding":
        couple = (args.get("couple_names") or "").strip()
        start_date = (args.get("start_date") or "").strip()
        end_date = (args.get("end_date") or start_date).strip()
        if not couple or not start_date:
            return {"error": "Couple/family names and start date (YYYY-MM-DD) are required."}, None
        guest_source = args.get("guest_source") or "ask"
        payload = {
            "name": f"{couple} wedding",
            "coupleOrFamilyNames": couple,
            "startDate": start_date,
            "endDate": end_date,
            "organizerName": user.name,
            "guestSource": guest_source,
        }
        action = save_pending_action(
            WORKSPACE_SCOPE,
            user.username,
            new_pending_action(
                kind="create_wedding",
                risk="medium",
                title=f"Add wedding: {payload['name']}",
                summary=f"It starts on {_nice(start_date)}" + (f" and ends on {_nice(end_date)}." if end_date != start_date else "."),
                payload=payload,
                impact=["Guests reply with a QR code" if guest_source == "ask" else "You have your own guest list", "You can change this and the dates later, in Settings."],
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "summary": action.summary}, action

    if name == "propose_create_sample_wedding":
        action = save_pending_action(
            WORKSPACE_SCOPE,
            user.username,
            new_pending_action(
                kind="create_sample_wedding",
                risk="medium",
                title="Add a sample wedding",
                summary="A wedding with two events, a venue and 400 guests, to try things out.",
                payload={},
                impact=["You can delete it at any time, in Settings."],
            ),
        )
        return {"previewCreated": True, "actionId": action.actionId, "summary": action.summary}, action

    return {"error": f"Unknown tool: {name}"}, None


def apply_workspace_action(
    action: AssistantPendingAction,
    user: User,
) -> Dict[str, Any]:
    if action.expiresAt < time.time():
        raise stop(410, "This approval preview has expired. Please ask again.", "EXPIRED")
    if user.role != "organizer":
        raise stop(403, "Only an organizer can create weddings.", "ORGANIZER_ONLY")
    if action.kind == "create_wedding":
        body = WeddingCreate(**action.payload)
        now = ids.now_iso()
        w = repo.save_wedding(
            Wedding(
                **body.model_dump(),
                weddingId=ids.new_wedding_id(),
                ownerId=user.username,
                createdAt=now,
                updatedAt=now,
            )
        )
        return {"summary": f"{w.name} was added. Opening it now.", "createdWeddingId": w.weddingId}
    if action.kind == "create_sample_wedding":
        w = create_sample_wedding(repo, user.username, user.name)
        return {"summary": f"{w.name} was added. Opening it now.", "createdWeddingId": w.weddingId}
    raise stop(400, "Unsupported workspace action.", "INVALID")
