"""The guest list, the wedding invitation, and replies that guests send themselves."""
from __future__ import annotations

import hashlib
import secrets
from typing import Any, Dict, List, Optional, Tuple

from fastapi import APIRouter, Depends, Request, Response

from .. import guest_file, ids, registry, same
from ..access import current_user, event_or_404, found, merged, my_wedding, our_wedding, stop
from ..models import (
    Attendance, AttendanceBulkUpdate, ComfortPreferences, Event, EventGuest, FamilyRegistration, FamilyReply, Guest, GuestBulkCreate,
    GuestDetails, GuestDetailsUpdate, GuestNew, GuestUpdate, GuestWishes, Layout, Party, RsvpSubmit, SamePairs, User, Wedding, WISH_FIELDS,
)
from ..repo import repo
from ..security import link_is_valid, link_target, make_link
from ..solver.constraints import told_by
from ..solver.rules import family_key, seat_facts

router = APIRouter(prefix="/api", tags=["guests"])


# ── Guest list (organizer) ────────────────────────────────────────────────────
def _new_guest(body: Any, wid: str, status: str, answers: Dict[str, str], events: List[Event], told_by: str = "organizer") -> Guest:
    now = ids.now_iso()
    data = body.model_dump(exclude={"attendingStatus", "answers", "allowDuplicate"})
    if not answers.keys() <= {ev.eventId for ev in events}:
        raise stop(422, "One of those events no longer exists. Please reload the page.", "INVALID")
    each = {ev.eventId: answers.get(ev.eventId, status) for ev in events}
    replies = {eid: Attendance(attendingStatus=s, updatedAt=now) for eid, s in each.items() if s != "expected"}  # type: ignore[arg-type]
    return registry.noted_by(told_by, Guest(**data, guestId=ids.new_id(wid, "g"), weddingId=wid, attendance=replies, createdAt=now))


def _noted(new: Guest, old: Guest, told_by: str = "organizer") -> Guest:
    """Remembers when something changed that decides where this guest should sit, and who told us."""
    new = registry.noted_by(told_by, new, old)
    return new if seat_facts(new) == seat_facts(old) else new.model_copy(update={"changedAt": ids.now_iso()})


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
    twins = same.Known(repo.list_guests(wedding.weddingId)).all(body.name, body.familyGroupName)
    if twins and not body.allowDuplicate:
        raise stop(409, f"{twins[0].name}{f' ({twins[0].familyGroupName})' if twins[0].familyGroupName else ''} is already on your list.", "DUPLICATE")
    guest = _new_guest(body, wedding.weddingId, body.attendingStatus, body.answers, repo.list_events(wedding.weddingId))
    guest.notSameAs = [g.guestId for g in twins]
    repo.save_guests([guest])
    registry.refresh(wedding.weddingId)
    return guest


@router.post("/weddings/{wedding_id}/guests/bulk", status_code=201)
def create_guests(body: GuestBulkCreate, wedding: Wedding = Depends(my_wedding)) -> Dict[str, Any]:
    """Adds a whole list. Whoever is on the list already is kept as one person and only brought up to date."""
    events, guests = repo.list_events(wedding.weddingId), repo.list_guests(wedding.weddingId)
    _check_guest_ids(wedding.weddingId, *[g.incompatibleGuestIds for g in body.guests])
    known = same.Known(guests)
    together = _families_in_list(body, guests) if body.keepFamilies else {}
    added: List[Guest] = []
    already = changed = 0
    for row in body.guests:
        twins = known.all(row.name, row.familyGroupName)
        if twins and not row.allowDuplicate:
            already += 1
            changed += _bring_up_to_date(twins[0], row, together.get(_family_name(row))) if twins[0] not in added else 0
            continue
        row.familyGroupId = row.familyGroupId or together.get(_family_name(row))
        new = _new_guest(row, wedding.weddingId, body.attendingStatus, body.answers, events, "list")
        new.notSameAs = [g.guestId for g in twins]
        added.append(new)
        known.add(new)
    repo.save_guests(added)
    registry.refresh(wedding.weddingId)
    return {"added": len(added), "already": already, "changed": changed}


def _family_name(g: Any) -> str:
    return same.plain(g.familyGroupName)


def _families_in_list(body: GuestBulkCreate, guests: List[Guest]) -> Dict[str, str]:
    """Family name in this list -> the family they become. Only when the organizer asked for it: the same surname alone
    never puts people together, and a family that is on the list already under one ID keeps that ID."""
    size: Dict[str, int] = {}
    for row in body.guests:
        size[_family_name(row)] = size.get(_family_name(row), 0) + 1
    there = {_family_name(g): g.familyGroupId for g in guests if g.familyGroupId and not g.partyId}
    return {name: there.get(name) or f"fg_{secrets.token_hex(6)}" for name, n in size.items() if name and (n > 1 or name in there)}


def _bring_up_to_date(old: Guest, row: Any, family: Optional[str] = None) -> bool:
    """A newer list may correct an age or a family. What a family told us themselves is left alone."""
    def edit(g: Guest) -> Guest:
        changes: Dict[str, Any] = {"phone": g.phone or row.phone}
        if not g.partyId:
            changes["ageCategory"] = row.ageCategory or g.ageCategory
            if not g.familyGroupId and row.familyGroupName:
                changes["familyGroupName"] = row.familyGroupName
            if not g.familyGroupId and family:
                changes["familyGroupId"] = family
        return _noted(g.model_copy(update=changes), g)

    if edit(old).model_copy(update={"origins": old.origins}) == old:
        return False
    repo.update_guest(old.guestId, edit)
    return True


# ── The guest list as a file ──────────────────────────────────────────────────
async def _file(request: Request) -> bytes:
    """The file as it is, without keeping more of it than a guest list can need."""
    raw = b""
    async for part in request.stream():
        raw += part
        if len(raw) > guest_file.MAX_BYTES:
            raise stop(413, "This file is too large. Please use our empty file and fill in only the guests.", "WRONG_FILE")
    return raw


@router.get("/weddings/{wedding_id}/guests/empty-file")
def empty_file(kind: str = "xlsx", _: Wedding = Depends(my_wedding)) -> Response:
    if kind == "csv":
        return Response(
            guest_file.blank_csv(),
            media_type="text/csv; charset=utf-8",
            headers={"Content-Disposition": 'attachment; filename="Guest list.csv"'},
        )
    return Response(
        guest_file.blank_xlsx(),
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="Guest list.xlsx"'},
    )


@router.post("/weddings/{wedding_id}/guests/check-file")
def check_file(wedding: Wedding = Depends(my_wedding), raw: bytes = Depends(_file)) -> Dict[str, Any]:
    """Reads an uploaded list and says what is in it, what is wrong, and who is on the list already. Saves nothing."""
    try:
        return guest_file.read(raw, repo.list_guests(wedding.weddingId))
    except guest_file.WrongFile as err:
        raise stop(422, str(err), "WRONG_FILE") from None


# ── Who the guests are, filled in after the list is there ─────────────────────
@router.patch("/weddings/{wedding_id}/guests")
def tell_about_guests(body: GuestDetailsUpdate, wedding: Wedding = Depends(my_wedding)) -> List[Guest]:
    out = []
    for u in body.updates:
        if ids.wedding_of(u.guestId) != wedding.weddingId:
            raise stop(404, "That guest no longer exists.", "NOT_FOUND")

        def edit(g: Guest, u: GuestDetails = u) -> Guest:
            sent = u.model_dump(exclude_none=True, exclude={"guestId"})
            wishes = {k: sent.pop(k) for k in [*sent] if k.startswith("prefer")}
            return _noted(g.model_copy(update={**sent, "comfortPreferences": g.comfortPreferences.model_copy(update=wishes)}), g)

        saved = repo.update_guest(u.guestId, edit)
        if saved:  # removed on another screen in the meantime: the others are still saved
            out.append(saved)
    registry.refresh(wedding.weddingId)
    return out


# ── The same person twice ─────────────────────────────────────────────────────
@router.get("/weddings/{wedding_id}/duplicates")
def list_duplicates(wedding: Wedding = Depends(my_wedding)) -> List[Dict[str, Any]]:
    show = lambda g: {"guestId": g.guestId, "name": g.name, "familyGroupName": g.familyGroupName, "ageCategory": g.ageCategory, "replied": bool(g.partyId)}  # noqa: E731
    return [{"keep": show(a), "drop": show(b), "sure": sure} for a, b, sure in same.pairs(repo.list_guests(wedding.weddingId))]


@router.post("/weddings/{wedding_id}/duplicates/different")
def not_the_same(body: SamePairs, wedding: Wedding = Depends(my_wedding)) -> List[Dict[str, Any]]:
    for p in body.pairs:
        if ids.wedding_of(p.a) == wedding.weddingId:
            repo.update_guest(p.a, lambda g, other=p.b: g.model_copy(update={"notSameAs": [*dict.fromkeys([*g.notSameAs, other])][-50:]}))
    return list_duplicates(wedding)


@router.post("/weddings/{wedding_id}/duplicates/join")
def join_duplicates(body: SamePairs, wedding: Wedding = Depends(my_wedding)) -> List[Dict[str, Any]]:
    """Makes one person of two. The chair, the rules and the wishes of both are kept."""
    wid = wedding.weddingId
    people = {g.guestId: g for g in repo.list_guests(wid)}
    known = {(a.guestId, b.guestId): (a, b) for a, b, _ in same.pairs([*people.values()])}
    instead: Dict[str, str] = {}  # removed guest -> who they are now
    family_now: Dict[str, Tuple[str, Optional[str]]] = {}  # family of the removed guest -> family of the kept one
    changed: Dict[str, Guest] = {}
    for p in body.pairs:
        keep, drop = known.get((p.a, p.b)) or known.get((p.b, p.a)) or (None, None)
        if not keep or not drop or {keep.guestId, drop.guestId} & instead.keys():
            continue  # already joined, or somebody changed a name meanwhile
        if keep.partyId and drop.partyId:
            raise stop(409, f"{keep.name} was sent in two replies. Please remove one of them on the Invitation page.", "TWO_REPLIES")
        keep, drop = changed.get(keep.guestId, keep), changed.get(drop.guestId, drop)
        instead[drop.guestId] = keep.guestId
        changed[keep.guestId] = same.joined(keep, drop)
        if keep.familyGroupId:
            family_now[family_key(drop)] = (keep.familyGroupId, keep.familyGroupName)
    if not instead:
        return list_duplicates(wedding)

    swap = lambda names: [*dict.fromkeys(instead.get(i, i) for i in names)]  # noqa: E731
    for g in people.values():
        if g.guestId in instead:
            continue
        now = changed.get(g.guestId, g)
        # The rest of that family, for example children who were only on the uploaded list, stays with them
        if not now.partyId and family_key(now) in family_now and g.guestId not in changed:
            fid, name = family_now[family_key(now)]
            now = now.model_copy(update={"familyGroupId": fid, "familyGroupName": name, "changedAt": ids.now_iso()})
        lists: Dict[str, Any] = {f: [i for i in swap(getattr(now, f)) if i != g.guestId] for f in ("incompatibleGuestIds", "preferredCompanionIds")}
        lists |= {f: {_renamed(k, instead): v for k, v in getattr(now, f).items()} for f in ("importance", "origins")}
        lists["customConstraints"] = [c.model_copy(update={"targetId": instead.get(c.targetId or "", c.targetId)}) for c in now.customConstraints]
        if any(getattr(now, f) != v for f, v in lists.items()):
            now = now.model_copy(update=lists)
        if now != g:
            changed[g.guestId] = now
    _replace_in_rooms(wid, instead, {old: new for old, (new, _) in family_now.items()})
    for gid, now in changed.items():  # answers may have come in since we looked, so those are taken from the stored record
        repo.update_guest(gid, lambda cur, now=now, was=people[gid]: now.model_copy(update={"attendance": {**now.attendance, **{e: a for e, a in cur.attendance.items() if a != was.attendance.get(e)}}}))
    repo.delete_guests(wid, [*instead])
    repo.audit(wid, wedding.ownerId, f"joined {len(instead)} duplicate guests")
    registry.refresh(wid)
    return list_duplicates(wedding)


def _renamed(key: str, instead: Dict[str, str]) -> str:
    """ "with:<somebody who was joined>" now names the person who was kept."""
    what, colon, who = key.partition(":")
    return f"{what}:{instead[who]}" if colon and who in instead else key


def _replace_in_rooms(wid: str, instead: Dict[str, str], families: Dict[str, str]) -> None:
    """Chairs, reserved chairs and the organizer's own rules now name the person or family that was kept."""
    def edit(room: Layout) -> Layout:
        seated: Dict[str, str] = {}
        for seat, gid in sorted(room.assignments.items(), key=lambda x: x[1] in instead):  # their own chair first
            who = instead.get(gid, gid)
            if who not in seated.values():
                seated[seat] = who
        objects = [o.model_copy(update={"seats": [s.model_copy(update={"reservedForGuestId": instead.get(s.reservedForGuestId or "", s.reservedForGuestId)}) for s in o.seats]}) for o in room.objects]
        return room.model_copy(update={"assignments": seated, "objects": objects})

    for ev in repo.list_events(wid):
        room = repo.get_layout(ev.eventId)
        if room and (instead.keys() & room.assignments.values() or any(s.reservedForGuestId in instead for o in room.objects for s in o.seats)):
            repo.update_layout(ev.eventId, edit)
        if any(side and side.kind == "family" and side.value in families for r in ev.rules for side in (r.who, r.other)):
            new = [r.model_dump() for r in ev.rules]
            for r in new:
                for side in (r["who"], r["other"]):
                    if side and side["kind"] == "family":
                        side["value"] = families.get(side["value"], side["value"])
            repo.update_event(ev.eventId, rules=[r for r in new if r["who"] != r["other"]])
        if any(r.targetValue in (instead.keys() | families.keys()) or r.actionTargetId in instead for r in ev.customRules):
            both = {**families, **instead}
            repo.update_event(ev.eventId, customRules=[
                {**r.model_dump(), "targetValue": both.get(r.targetValue, r.targetValue), "actionTargetId": instead.get(r.actionTargetId or "", r.actionTargetId)} for r in ev.customRules
            ])


@router.patch("/guests/{guest_id}")
def update_guest(guest_id: str, body: GuestUpdate, wedding: Wedding = Depends(my_wedding)) -> Guest:
    _check_guest_ids(wedding.weddingId, body.incompatibleGuestIds, body.preferredCompanionIds)
    saved = found(repo.update_guest(guest_id, lambda g: _noted(merged(Guest, g, body), g)), "guest")
    registry.refresh(wedding.weddingId)
    return saved


@router.delete("/guests/{guest_id}")
def delete_guest(guest_id: str, wedding: Wedding = Depends(my_wedding)) -> Dict[str, bool]:
    repo.delete_guest(found(repo.get_guest(guest_id), "guest"))
    registry.refresh(wedding.weddingId)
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
    registry.refresh(wedding.weddingId)
    return out


def _set_answer(guest_id: str, event_id: str, sent: Dict[str, Any], wishes: Optional[GuestWishes] = None) -> Guest:
    def edit(g: Guest) -> Guest:
        if wishes:
            g = _noted(_with_wishes(g, wishes), g, "reply")
        old = g.attendance.get(event_id) or Attendance()
        g.attendance[event_id] = Attendance(**{**old.model_dump(), **sent, "updatedAt": ids.now_iso()})
        return g

    return found(repo.update_guest(guest_id, edit), "guest")


def _with_wishes(g: Guest, wishes: GuestWishes, **also: bool) -> Guest:
    """What a guest asks for, with how much it matters to them. A question that was not answered changes nothing, and a
    "no" only takes back what guests said themselves, never what the organizer wrote down."""
    comfort, matters = g.comfortPreferences.model_dump(), dict(g.importance)
    said = {k: getattr(wishes, k) for k in ("nearStage", "nearEntrance", "nearRestroom", "quiet")} | also
    for key, yes in said.items():
        if yes is None or (not yes and told_by(g, key) in ("organizer", "list")):
            continue
        comfort[WISH_FIELDS[key]] = yes
        if not yes:
            matters.pop(key, None)
        elif key in wishes.importance:
            matters[key] = wishes.importance[key]  # type: ignore[index]
    if "family" in wishes.importance and g.familyGroupId:
        matters["family"] = wishes.importance["family"]
    return g.model_copy(update={"comfortPreferences": ComfortPreferences(**comfort), "importance": matters})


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
    registry.refresh(wedding.weddingId)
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
    return {
        "coupleNames": wedding.coupleOrFamilyNames or wedding.name,
        "startDate": wedding.startDate,
        "endDate": wedding.endDate,
        "greeting": wedding.inviteGreeting,
        "message": wedding.inviteMessage,
    }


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
        guest = Guest(**{
            **base, "partyId": party.partyId, "name": a.name, "ageCategory": a.ageCategory, "gender": a.gender,
            "relationship": "Main guest" if i == 0 else a.relationship, "phone": body.contactPhone if i == 0 else None,
            "requiresAccessibleSeat": a.requiresAccessibleSeat, "accessibilityNotes": a.accessibilityNotes,
            # Each family shares an ID so the planner keeps them together, unless they say it does not matter
            "familyGroupId": party.partyId if body.preferences.familyTogether else None,
            "familyGroupName": f"{surname} & family" if len(body.attendees) > 1 else None,
            "attendance": replies,
        })
        guest = _with_wishes(guest, body.preferences, warm=body.preferences.warmZone)
        # A warm seat and a short walk come with being a senior. They are not something this guest had to ask for
        by_age = {"preferSheltered": True, "preferShortWalk": True} if senior else {"preferShortWalk": "shortWalk" in guest.origins}
        guest = guest.model_copy(update={
            "comfortPreferences": guest.comfortPreferences.model_copy(update=by_age),
            "origins": {**guest.origins, **({"warm": guest.origins.get("warm", "qr")} if body.preferences.warmZone else {})},
        })
        guests.append(_noted(guest, old, "qr") if old else registry.noted_by("qr", guest))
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
    else:
        registry.refresh(wedding.weddingId)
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
            attendees=[{k: getattr(g, k) for k in ("guestId", "name", "gender", "relationship", "requiresAccessibleSeat", "accessibilityNotes")} | {"ageCategory": g.ageCategory or "adult"} for g in members],  # type: ignore[misc]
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
    registry.refresh(party.weddingId)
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


def _own_wishes(g: Guest) -> Dict[str, Any]:
    """Only what guests said themselves. What the organizer wrote down about them is not shown on a public page."""
    own = [k for k in ("nearStage", "nearEntrance", "nearRestroom", "quiet") if getattr(g.comfortPreferences, WISH_FIELDS[k]) and g.origins.get(k) in ("qr", "reply")]
    return {**{k: True for k in own}, "importance": {k: g.importance[k] for k in own if k in g.importance}}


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
        "wishes": _own_wishes(guest),
    }


@router.post("/rsvp/{token}")
def answer_personal_link(token: str, body: RsvpSubmit) -> Dict[str, str]:
    event, guest = _personal(token)
    if not event.rsvpEnabled:
        raise stop(410, "Replies are closed for this event. Please contact the family directly.", "CLOSED")
    _set_answer(guest.guestId, event.eventId, body.model_dump(exclude={"wishes"}), body.wishes)
    registry.refresh(event.weddingId)
    return {"attendingStatus": body.attendingStatus}
