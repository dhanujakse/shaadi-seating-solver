"""The guest list, the wedding invitation, and replies that guests send themselves."""
from __future__ import annotations

import hashlib
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, Response

from .. import ids
from ..access import current_user, event_or_404, found, merged, my_wedding, our_wedding, stop
from ..models import (
    Attendance, AttendanceBulkUpdate, ComfortPreferences, Event, EventGuest, FamilyRegistration, FamilyReply, Guest, GuestBulkCreate,
    GuestNew, GuestUpdate, Party, RsvpSubmit, User, Wedding,
)
from ..repo import repo
from ..security import link_is_valid, link_target, make_link

router = APIRouter(prefix="/api", tags=["guests"])


# ── Guest list (organizer) ────────────────────────────────────────────────────
def _new_guest(body: Any, wid: str, status: str, events: List[Event]) -> Guest:
    now = ids.now_iso()
    data = body.model_dump(exclude={"attendingStatus"})
    replies = {} if status == "expected" else {ev.eventId: Attendance(attendingStatus=status, updatedAt=now) for ev in events}  # type: ignore[arg-type]
    return Guest(**data, guestId=ids.new_id(wid, "g"), weddingId=wid, attendance=replies, createdAt=now)


def _check_guest_ids(wid: str, *lists: Optional[List[str]]) -> None:
    wanted = {i for group in lists for i in group or []}
    if wanted and not wanted <= {g.guestId for g in repo.list_guests(wid)}:
        raise stop(422, "One of the chosen guests is no longer on the list.", "INVALID")


@router.get("/weddings/{wedding_id}/guests")
def list_guests(wedding: Wedding = Depends(my_wedding)) -> List[Guest]:
    return repo.list_guests(wedding.weddingId)


@router.post("/weddings/{wedding_id}/guests", status_code=201)
def create_guest(body: GuestNew, wedding: Wedding = Depends(my_wedding)) -> Guest:
    _check_guest_ids(wedding.weddingId, body.incompatibleGuestIds, body.preferredCompanionIds)
    guest = _new_guest(body, wedding.weddingId, body.attendingStatus, repo.list_events(wedding.weddingId))
    repo.save_guests([guest])
    return guest


@router.post("/weddings/{wedding_id}/guests/bulk", status_code=201)
def create_guests(body: GuestBulkCreate, wedding: Wedding = Depends(my_wedding)) -> List[Guest]:
    events = repo.list_events(wedding.weddingId)
    _check_guest_ids(wedding.weddingId, *[g.incompatibleGuestIds for g in body.guests])
    guests = [_new_guest(g, wedding.weddingId, body.attendingStatus, events) for g in body.guests]
    repo.save_guests(guests)
    return guests


@router.patch("/guests/{guest_id}")
def update_guest(guest_id: str, body: GuestUpdate, wedding: Wedding = Depends(my_wedding)) -> Guest:
    _check_guest_ids(wedding.weddingId, body.incompatibleGuestIds, body.preferredCompanionIds)
    return found(repo.update_guest(guest_id, lambda g: merged(Guest, g, body)), "guest")


@router.delete("/guests/{guest_id}")
def delete_guest(guest_id: str, _: Wedding = Depends(my_wedding)) -> Dict[str, bool]:
    repo.delete_guest(found(repo.get_guest(guest_id), "guest"))
    return {"deleted": True}


def _answer(g: Guest, event_id: str) -> EventGuest:
    a = g.attendance.get(event_id) or Attendance()
    return EventGuest(
        eventId=event_id, guestId=g.guestId, rsvpToken=make_link("rsvp", f"{event_id}~{g.guestId}"), **{**a.model_dump(), "updatedAt": a.updatedAt or g.createdAt},
    )


@router.get("/events/{event_id}/attendance")
def list_attendance(event_id: str, wedding: Wedding = Depends(my_wedding)) -> List[EventGuest]:
    event_or_404(event_id)
    return [_answer(g, event_id) for g in repo.list_guests(wedding.weddingId)]


@router.put("/events/{event_id}/attendance")
def update_attendance(event_id: str, body: AttendanceBulkUpdate, wedding: Wedding = Depends(my_wedding)) -> List[EventGuest]:
    event_or_404(event_id)
    out = []
    for u in body.updates:
        if ids.wedding_of(u.guestId) != wedding.weddingId:
            raise stop(404, "That guest no longer exists.", "NOT_FOUND")
        sent = u.model_dump(exclude_unset=True, exclude={"guestId"})
        out.append(_answer(_set_answer(u.guestId, event_id, sent), event_id))
    return out


def _set_answer(guest_id: str, event_id: str, sent: Dict[str, Any]) -> Guest:
    def edit(g: Guest) -> Guest:
        old = g.attendance.get(event_id) or Attendance()
        g.attendance[event_id] = Attendance(**{**old.model_dump(), **sent, "updatedAt": ids.now_iso()})
        return g

    return found(repo.update_guest(guest_id, edit), "guest")


# ── Families who replied ──────────────────────────────────────────────────────
def _key(text: Optional[str]) -> str:
    return "".join(ch for ch in (text or "").lower() if ch.isalnum())


@router.get("/weddings/{wedding_id}/parties")
def list_parties(wedding: Wedding = Depends(our_wedding), user: User = Depends(current_user)) -> List[Dict[str, Any]]:
    """Families, newest first. Phone numbers and 'keep us apart' notes are for the organizer only."""
    private = user.role == "organizer"
    parties, guests = repo.list_parties(wedding.weddingId), {g.guestId: g for g in repo.list_guests(wedding.weddingId)}
    phones: Dict[str, int] = {}
    names: Dict[str, int] = {}
    for p in parties:
        phones[_key(p.contactPhone)] = phones.get(_key(p.contactPhone), 0) + 1
    for g in guests.values():
        names[_key(g.name)] = names.get(_key(g.name), 0) + 1
    return [
        {
            "partyId": p.partyId, "reference": p.reference, "primaryGuest": p.primaryGuest, "attending": p.attending,
            "eventIds": p.eventIds, "vehicle": p.vehicle, "createdAt": p.createdAt, "updatedAt": p.updatedAt,
            "members": [{"guestId": i, "name": guests[i].name, "ageCategory": guests[i].ageCategory, "requiresAccessibleSeat": guests[i].requiresAccessibleSeat} for i in p.guestIds if i in guests],
            "contactPhone": p.contactPhone if private else None, "separationRequest": p.separationRequest if private else None,
            "possibleDuplicate": (bool(_key(p.contactPhone)) and phones[_key(p.contactPhone)] > 1) or (bool(p.submissionHash) and names.get(_key(p.primaryGuest), 0) > 1),
        }
        for p in parties
    ]


@router.delete("/parties/{party_id}")
def delete_party(party_id: str, wedding: Wedding = Depends(my_wedding)) -> Dict[str, bool]:
    """Removes a family and everyone in it, for example a double reply."""
    party = found(repo.get_party(party_id), "family")
    for gid in party.guestIds:
        guest = repo.get_guest(gid)
        if guest:
            repo.delete_guest(guest)
    repo.audit(wedding.weddingId, wedding.ownerId, f"family deleted {party_id}")
    return {"deleted": True}


# ── The invitation link behind the QR code ────────────────────────────────────
def _invite_view(wedding: Wedding) -> Dict[str, Any]:
    invite = repo.get_invite(wedding.weddingId)
    return {"token": make_link("invite", wedding.weddingId, str(invite["round"])), "open": invite["open"]}


@router.get("/weddings/{wedding_id}/invitation")
def get_invitation(wedding: Wedding = Depends(our_wedding)) -> Dict[str, Any]:
    return _invite_view(wedding)


@router.post("/weddings/{wedding_id}/invitation/{action}")
def change_invitation(action: str, wedding: Wedding = Depends(my_wedding)) -> Dict[str, Any]:
    """open / close replies, or replace the link so the old QR code stops working."""
    invite = repo.get_invite(wedding.weddingId)
    changes = {"open": {"open": True}, "close": {"open": False}, "replace": {"round": invite["round"] + 1, "open": True}}
    if action not in changes:
        raise stop(404, "We could not find that.", "NOT_FOUND")
    repo.save_invite(wedding.weddingId, {**invite, **changes[action]})
    repo.audit(wedding.weddingId, wedding.ownerId, f"invitation {action}")
    return _invite_view(wedding)


# ── Public: no login, only the secret link ────────────────────────────────────
def _invited_wedding(token: str, must_be_open: bool) -> Wedding:
    wid = link_target(token)
    wedding = repo.get_wedding(wid) if wid and ids.is_valid(wid, "w") else None
    if not wedding:
        raise stop(404, "This invitation link is not complete. Please scan the QR code again.", "NOT_FOUND")
    invite = repo.get_invite(wid)  # type: ignore[arg-type]
    if not link_is_valid("invite", token, str(invite["round"])):
        raise stop(410, "This invitation link has been replaced. Please ask the family for the new one.", "LINK_REPLACED")
    if must_be_open and not invite["open"]:
        raise stop(410, "Replies are closed now. Please contact the family directly.", "CLOSED")
    return wedding


def _public_events(wedding: Wedding) -> List[Dict[str, Any]]:
    venues = {v.venueId: v for v in repo.list_venues(wedding.weddingId)}
    out = []
    for e in repo.list_events(wedding.weddingId):
        if e.rsvpEnabled:
            v = venues.get(e.venueId or "")
            out.append({
                "eventId": e.eventId, "name": e.name, "date": e.date, "startTime": e.startTime, "endTime": e.endTime,
                "venue": {"name": v.name, "address": v.address} if v else None,
            })
    return out


def _public_wedding(wedding: Wedding) -> Dict[str, Any]:
    return {"coupleNames": wedding.coupleOrFamilyNames or wedding.name, "startDate": wedding.startDate, "endDate": wedding.endDate, "message": wedding.inviteMessage}


@router.get("/invite/{token}")
def open_invitation(token: str) -> Dict[str, Any]:
    wedding = _invited_wedding(token, must_be_open=True)
    return {"wedding": _public_wedding(wedding), "events": _public_events(wedding)}


def _apply_reply(party: Party, body: FamilyReply, existing: Dict[str, Guest]) -> Tuple[Party, List[Guest]]:
    """Turns the form into one family record and one guest record per person."""
    events = repo.list_events(party.weddingId)
    open_events = {e.eventId for e in events if e.rsvpEnabled}
    chosen = set(body.eventIds)
    if body.attending and not chosen:
        raise stop(422, "Please choose at least one event you will attend.", "INVALID")
    if not chosen <= open_events:
        raise stop(422, "One of those events is not taking replies. Please reload the page.", "INVALID")
    now = ids.now_iso()
    surname = body.attendees[0].name
    guests = []
    for i, a in enumerate(body.attendees):
        if a.guestId and a.guestId not in existing:
            raise stop(422, "One of those people is not part of this reply. Please reload the page.", "INVALID")
        old = existing.get(a.guestId or "")
        base: Dict[str, Any] = old.model_dump() if old else {"guestId": ids.new_id(party.weddingId, "g"), "weddingId": party.weddingId, "createdAt": now, "category": "Family"}
        replies = {k: v for k, v in (old.attendance.items() if old else [])}
        for eid in open_events:
            status = "confirmed" if body.attending and eid in chosen else "declined"
            replies[eid] = Attendance(attendingStatus=status, seatingNotes=replies[eid].seatingNotes if eid in replies else None, updatedAt=now)  # type: ignore[arg-type]
        senior = a.ageCategory == "elderly"
        guests.append(Guest(**{
            **base, "partyId": party.partyId, "name": a.name, "ageCategory": a.ageCategory,
            "relationship": "Main guest" if i == 0 else a.relationship, "phone": body.contactPhone if i == 0 else None,
            "requiresAccessibleSeat": a.requiresAccessibleSeat, "accessibilityNotes": a.accessibilityNotes,
            # Each family shares an ID so the planner keeps them together, unless they say it does not matter
            "familyGroupId": party.partyId if body.preferences.familyTogether else None,
            "familyGroupName": f"{surname} & family" if len(body.attendees) > 1 else None,
            "comfortPreferences": ComfortPreferences(preferSheltered=body.preferences.warmZone or senior, preferShortWalk=senior),
            "attendance": replies,
        }))
    updated = party.model_copy(update={
        "primaryGuest": surname, "attending": body.attending, "eventIds": [e.eventId for e in events if e.eventId in chosen] if body.attending else [],
        "contactPhone": body.contactPhone, "guestIds": [g.guestId for g in guests], "vehicle": body.vehicle, "preferences": body.preferences,
        "separationRequest": (body.separationRequest or "").strip() or None, "updatedAt": now,
    })
    return updated, guests


def _receipt(party: Party) -> Dict[str, Any]:
    return {
        "reference": party.reference, "primaryGuest": party.primaryGuest, "attending": party.attending,
        "attendeeCount": len(party.guestIds), "editToken": make_link("reply", party.partyId),
    }


@router.post("/invite/{token}/rsvp", status_code=201)
def send_reply(token: str, body: FamilyRegistration, response: Response) -> Dict[str, Any]:
    """One reply for a whole family. Sending the same reply twice gives the first receipt again."""
    wedding = _invited_wedding(token, must_be_open=True)
    digest = hashlib.sha256(f"{wedding.weddingId}|{body.submissionId}".encode()).hexdigest()
    pid, now = f"{wedding.weddingId}-p{digest[:32]}", ids.now_iso()
    blank = Party(
        partyId=pid, weddingId=wedding.weddingId, reference=f"{digest[32:35]}-{digest[35:40]}".upper(), primaryGuest="", attending=False,
        eventIds=[], guestIds=[], vehicle=body.vehicle, preferences=body.preferences, submissionHash=digest, createdAt=now, updatedAt=now,
    )
    party, guests = _apply_reply(blank, body, {})
    if not repo.create_family(party, guests):
        response.status_code = 200
        party = found(repo.get_party(pid), "reply")
    return _receipt(party)


def _replying_party(token: str) -> Party:
    pid = link_target(token)
    party = repo.get_party(pid) if pid and ids.is_valid(pid, "p") and link_is_valid("reply", token) else None
    if not party:
        raise stop(404, "This link is not complete, or the reply was removed.", "NOT_FOUND")
    return party


@router.get("/reply/{token}")
def read_reply(token: str) -> Dict[str, Any]:
    party = _replying_party(token)
    wedding = found(repo.get_wedding(party.weddingId), "wedding")
    members = [g for g in (repo.get_guest(i) for i in party.guestIds) if g]
    return {
        "wedding": _public_wedding(wedding), "events": _public_events(wedding), "open": repo.get_invite(wedding.weddingId)["open"], **_receipt(party),
        "reply": FamilyReply(
            attending=party.attending, eventIds=party.eventIds, contactPhone=party.contactPhone, vehicle=party.vehicle, preferences=party.preferences,
            separationRequest=party.separationRequest,
            attendees=[{k: getattr(g, k) for k in ("guestId", "name", "relationship", "requiresAccessibleSeat", "accessibilityNotes")} | {"ageCategory": g.ageCategory or "adult"} for g in members],  # type: ignore[misc]
        ) if members else None,
    }


@router.put("/reply/{token}")
def change_reply(token: str, body: FamilyReply) -> Dict[str, Any]:
    party = _replying_party(token)
    if not repo.get_invite(party.weddingId)["open"]:
        raise stop(410, "Replies are closed now. Please contact the family directly.", "CLOSED")
    existing = {g.guestId: g for g in (repo.get_guest(i) for i in party.guestIds) if g}
    updated, guests = _apply_reply(party, body, existing)
    repo.update_family(updated, guests, removed=[i for i in existing if i not in updated.guestIds])
    return _receipt(updated)


# ── Public: a personal link for one guest and one event ───────────────────────
def _personal(token: str) -> Tuple[Event, Guest]:
    target = link_target(token) or ""
    event_id, _, guest_id = target.partition("~")
    ok = ids.is_valid(event_id, "e") and ids.is_valid(guest_id, "g") and link_is_valid("rsvp", token)
    event, guest = (repo.get_event(event_id), repo.get_guest(guest_id)) if ok else (None, None)
    if not event or not guest:
        raise stop(404, "This link is not complete, or the invitation was removed.", "NOT_FOUND")
    return event, guest


@router.get("/rsvp/{token}")
def open_personal_link(token: str) -> Dict[str, Any]:
    event, guest = _personal(token)
    wedding = found(repo.get_wedding(event.weddingId), "wedding")
    venue = repo.get_venue(event.venueId)
    answer = guest.attendance.get(event.eventId) or Attendance()
    return {
        "open": event.rsvpEnabled, "guestName": guest.name, "wedding": _public_wedding(wedding),
        "event": {"name": event.name, "date": event.date, "startTime": event.startTime, "endTime": event.endTime, "venue": {"name": venue.name, "address": venue.address} if venue else None},
        "answer": {"attendingStatus": answer.attendingStatus, "vehicleMode": answer.vehicleMode, "seatingNotes": answer.seatingNotes},
    }


@router.post("/rsvp/{token}")
def answer_personal_link(token: str, body: RsvpSubmit) -> Dict[str, str]:
    event, guest = _personal(token)
    if not event.rsvpEnabled:
        raise stop(410, "Replies are closed for this event. Please contact the family directly.", "CLOSED")
    _set_answer(guest.guestId, event.eventId, body.model_dump())
    return {"attendingStatus": body.attendingStatus}
