"""Every read and write the app makes, in terms of weddings, guests and rooms.

Row keys (one table):
    W#{wedding}  META | EVENT#.. | VENUE#.. | GUEST#.. | PARTY#.. | INVITE | COUPLE | AUDIT#..
    E#{event}    LAYOUT | SNAP#{version} | PARKING | RESULT | LOCK | JOB#.. | CANDIDATE#.. | PLAN#{version} | RULE#{requirement}
    USER#{name}  META          (an organizer's name is their email)
    CODE#{email} META          (a code for a forgotten password)
"""
from __future__ import annotations

import os
import time
from typing import Any, Callable, Dict, List, Optional, TypeVar

from pydantic import BaseModel

from . import ids
from .db import ABSENT, Conflict, DynamoTable, LocalTable, Row, Write, change
from .models import (
    Constraint, Event, Guest, Job, Layout, LayoutVersion, OptimizationResult, ParkingConfig, Party, User, Venue, Wedding,
)
from .security import DATA_DIR

M = TypeVar("M", bound=BaseModel)
KEEP_SNAPSHOTS = 15
DAY = 86400


def _w(any_id: str) -> str:
    return f"W#{ids.wedding_of(any_id)}"


def _e(event_id: str) -> str:
    return f"E#{event_id}"


class Repo:
    def __init__(self, table: Any) -> None:
        self.table = table

    # ── helpers ───────────────────────────────────────────────────────────────
    def _get(self, model: Callable[..., M], pk: str, sk: str) -> Optional[M]:
        row = self.table.get(pk, sk)
        return model(**row.data) if row else None

    def _list(self, model: Callable[..., M], pk: str, prefix: str) -> List[M]:
        return [model(**r.data) for r in self.table.query(pk, prefix)]

    def _put(self, pk: str, sk: str, item: BaseModel, **kw: Any) -> None:
        self.table.write([Write(Row(pk, sk, item.model_dump(), **kw))])

    def _wipe(self, pk: str) -> None:
        self.table.delete_many([(r.pk, r.sk) for r in self.table.query(pk)])

    # ── people who log in ─────────────────────────────────────────────────────
    def get_user(self, username: str) -> Optional[User]:
        return self._get(User, f"USER#{username.lower()}", "META")

    def create_user(self, user: User) -> bool:
        try:
            self.table.write([Write(Row(f"USER#{user.username.lower()}", "META", user.model_dump()), expect=ABSENT)])
            return True
        except Conflict:
            return False

    def update_user(self, username: str, **fields: Any) -> None:
        change(self.table, f"USER#{username.lower()}", "META", lambda d: {**d, **fields})

    def edit_email_code(self, email: str, edit: Callable[[Dict[str, Any]], Optional[Dict[str, Any]]]) -> None:
        """The code for a forgotten password. The row removes itself after an hour."""
        key = f"CODE#{email}"
        if self.table.get(key, "META") is None:
            try:
                self.table.write([Write(Row(key, "META", {}, ttl=int(time.time()) + 3600), expect=ABSENT)])
            except Conflict:
                pass  # two requests at once: the other one made the row
        change(self.table, key, "META", edit)

    def couple_username(self, wedding_id: str) -> Optional[str]:
        row = self.table.get(_w(wedding_id), "COUPLE")
        return row.data["username"] if row else None

    def set_couple(self, wedding_id: str, user: User) -> bool:
        """Create or reset the couple's login. False if that username belongs to someone else."""
        key = f"USER#{user.username.lower()}"
        existing = self.table.get(key, "META")
        if existing and existing.data.get("weddingId") != wedding_id:
            return False
        old = self.couple_username(wedding_id)
        writes = [
            Write(Row(key, "META", user.model_dump()), expect=existing.rev if existing else ABSENT),
            Write(Row(_w(wedding_id), "COUPLE", {"username": user.username})),
        ]
        if old and old.lower() != user.username.lower():
            writes.append(Write(Row(f"USER#{old.lower()}", "META", {}), delete=True))
        try:
            self.table.write(writes)
            return True
        except Conflict:
            return False

    # ── weddings ──────────────────────────────────────────────────────────────
    def list_weddings(self, owner: str) -> List[Wedding]:
        return [Wedding(**r.data) for r in self.table.query_index(f"OWNER#{owner.lower()}")]

    def get_wedding(self, wedding_id: str) -> Optional[Wedding]:
        return self._get(Wedding, _w(wedding_id), "META")

    def save_wedding(self, w: Wedding) -> Wedding:
        self._put(_w(w.weddingId), "META", w, index=f"OWNER#{w.ownerId.lower()}", index_sort=f"{w.startDate}#{w.weddingId}")
        return w

    def delete_wedding(self, wedding_id: str) -> None:
        couple = self.couple_username(wedding_id)
        for ev in self.list_events(wedding_id):
            self._wipe(_e(ev.eventId))
        if couple:
            self.table.delete_many([(f"USER#{couple.lower()}", "META")])
        self._wipe(_w(wedding_id))

    # ── events ────────────────────────────────────────────────────────────────
    def list_events(self, wedding_id: str) -> List[Event]:
        return sorted(self._list(Event, _w(wedding_id), "EVENT#"), key=lambda e: (e.date, e.startTime, e.name))

    def get_event(self, event_id: str) -> Optional[Event]:
        return self._get(Event, _w(event_id), f"EVENT#{event_id}")

    def save_event(self, ev: Event) -> Event:
        self._put(_w(ev.eventId), f"EVENT#{ev.eventId}", ev)
        return ev

    def update_event(self, event_id: str, **fields: Any) -> Optional[Event]:
        def edit(d: Dict[str, Any]) -> Dict[str, Any]:
            return Event(**{**d, **fields, "updatedAt": ids.now_iso()}).model_dump()

        data = change(self.table, _w(event_id), f"EVENT#{event_id}", edit)
        return Event(**data) if data else None

    def delete_event(self, event_id: str) -> None:
        self.table.delete_many([(_w(event_id), f"EVENT#{event_id}")])
        self._wipe(_e(event_id))

    # ── venues ────────────────────────────────────────────────────────────────
    def list_venues(self, wedding_id: str) -> List[Venue]:
        return sorted(self._list(Venue, _w(wedding_id), "VENUE#"), key=lambda v: v.createdAt)

    def get_venue(self, venue_id: Optional[str]) -> Optional[Venue]:
        return self._get(Venue, _w(venue_id), f"VENUE#{venue_id}") if venue_id else None

    def save_venue(self, v: Venue) -> Venue:
        self._put(_w(v.venueId), f"VENUE#{v.venueId}", v)
        return v

    def delete_venue(self, venue_id: str) -> None:
        for ev in self.list_events(ids.wedding_of(venue_id)):
            if ev.venueId == venue_id:
                self.update_event(ev.eventId, venueId=None)
        self.table.delete_many([(_w(venue_id), f"VENUE#{venue_id}")])

    # ── guests and families ───────────────────────────────────────────────────
    def list_guests(self, wedding_id: str) -> List[Guest]:
        guests = self._list(Guest, _w(wedding_id), "GUEST#")
        return sorted(guests, key=lambda g: ((g.familyGroupName or g.name).lower(), g.familyGroupId or "", g.createdAt, g.name.lower()))

    def get_guest(self, guest_id: str) -> Optional[Guest]:
        return self._get(Guest, _w(guest_id), f"GUEST#{guest_id}")

    @staticmethod
    def _guest_row(g: Guest) -> Row:
        return Row(_w(g.guestId), f"GUEST#{g.guestId}", g.model_dump())

    def save_guests(self, guests: List[Guest]) -> None:
        self.table.put_many([self._guest_row(g) for g in guests])

    def update_guest(self, guest_id: str, edit: Callable[[Guest], Guest]) -> Optional[Guest]:
        data = change(self.table, _w(guest_id), f"GUEST#{guest_id}", lambda d: edit(Guest(**d)).model_dump())
        return Guest(**data) if data else None

    def delete_guest(self, guest: Guest) -> None:
        self.table.delete_many([(_w(guest.guestId), f"GUEST#{guest.guestId}")])
        if guest.partyId:
            party = change(
                self.table, _w(guest.guestId), f"PARTY#{guest.partyId}",
                lambda d: {**d, "guestIds": [i for i in d["guestIds"] if i != guest.guestId]},
            )
            if party is not None and not party["guestIds"]:
                self.table.delete_many([(_w(guest.guestId), f"PARTY#{guest.partyId}")])
        self.unseat(guest.weddingId, {guest.guestId})

    def delete_guests(self, wedding_id: str, guest_ids: List[str]) -> None:
        """Removes people who are not part of a reply. Their chairs must have been given away already."""
        self.table.delete_many([(_w(i), f"GUEST#{i}") for i in guest_ids])
        self.unseat(wedding_id, set(guest_ids))

    def unseat(self, wedding_id: str, guest_ids: set) -> None:
        """Free the chairs of people who were removed."""
        def edit(d: Dict[str, Any]) -> Optional[Dict[str, Any]]:
            kept = {s: g for s, g in d["assignments"].items() if g not in guest_ids}
            return {**d, "assignments": kept, "version": d["version"] + 1} if len(kept) != len(d["assignments"]) else None

        for ev in self.list_events(wedding_id):
            change(self.table, _e(ev.eventId), "LAYOUT", edit)

    def list_parties(self, wedding_id: str) -> List[Party]:
        return sorted(self._list(Party, _w(wedding_id), "PARTY#"), key=lambda p: p.createdAt, reverse=True)

    def get_party(self, party_id: str) -> Optional[Party]:
        return self._get(Party, _w(party_id), f"PARTY#{party_id}")

    def save_parties(self, parties: List[Party]) -> None:
        self.table.put_many([Row(_w(p.partyId), f"PARTY#{p.partyId}", p.model_dump()) for p in parties])

    def create_family(self, party: Party, guests: List[Guest]) -> bool:
        """The family and its members are saved together. False if this reply was already received."""
        try:
            self.table.write(
                [Write(Row(_w(party.partyId), f"PARTY#{party.partyId}", party.model_dump()), expect=ABSENT)]
                + [Write(self._guest_row(g)) for g in guests]
            )
            return True
        except Conflict:
            return False

    def update_family(self, party: Party, guests: List[Guest], removed: List[str]) -> None:
        self.table.write(
            [Write(Row(_w(party.partyId), f"PARTY#{party.partyId}", party.model_dump()))]
            + [Write(self._guest_row(g)) for g in guests]
            + [Write(Row(_w(g), f"GUEST#{g}", {}), delete=True) for g in removed]
        )
        if removed:
            self.unseat(party.weddingId, set(removed))

    # ── invitation ────────────────────────────────────────────────────────────
    def get_invite(self, wedding_id: str) -> Dict[str, Any]:
        row = self.table.get(_w(wedding_id), "INVITE")
        return row.data if row else {"round": 1, "open": True}

    def save_invite(self, wedding_id: str, invite: Dict[str, Any]) -> None:
        self.table.write([Write(Row(_w(wedding_id), "INVITE", invite))])

    # ── room, working plan and history ────────────────────────────────────────
    def get_layout(self, event_id: str) -> Optional[Layout]:
        return self._get(Layout, _e(event_id), "LAYOUT")

    def create_layout(self, layout: Layout) -> Layout:
        self._put(_e(layout.eventId), "LAYOUT", layout)
        return layout

    def update_layout(self, event_id: str, edit: Callable[[Layout], Layout], base_version: Optional[int] = None, note: str = "") -> Layout:
        """Raises Conflict when the caller was working from an older version."""
        def apply(d: Dict[str, Any]) -> Dict[str, Any]:
            cur = Layout(**d)
            if base_version is not None and cur.version != base_version:
                raise Conflict("stale")
            return edit(cur).model_copy(update={"version": cur.version + 1, "updatedAt": ids.now_iso()}).model_dump()

        data = change(self.table, _e(event_id), "LAYOUT", apply)
        if data is None:
            raise KeyError(event_id)
        layout = Layout(**data)
        if note:
            self._snapshot(layout, note)
        return layout

    @staticmethod
    def _snapshot_row(layout: Layout, note: str) -> Row:
        snap = LayoutVersion(
            versionId=ids.new_id(layout.eventId, "s"), layoutId=layout.layoutId, eventId=layout.eventId,
            versionNumber=layout.version, note=note, snapshot=layout, createdAt=ids.now_iso(),
        )
        return Row(_e(layout.eventId), f"SNAP#{layout.version:08d}", snap.model_dump())

    def _snapshot(self, layout: Layout, note: str) -> None:
        self.table.write([Write(self._snapshot_row(layout, note))])
        self._drop_old_snapshots(layout)

    def apply_plan(self, event_id: str, result: OptimizationResult, note: str) -> Layout:
        """The new seats, the event, both versions of the room and the result are saved together, or nothing is.
        Raises Conflict when the room was changed since the plan was made."""
        for attempt in range(5):
            room_row, event_row = self.table.get(_e(event_id), "LAYOUT"), self.table.get(_w(event_id), f"EVENT#{event_id}")
            if room_row is None or event_row is None:
                raise KeyError(event_id)
            before, event, now = Layout(**room_row.data), Event(**event_row.data), ids.now_iso()
            if before.version != result.layoutVersion:
                raise Conflict("stale")
            after = before.model_copy(update={"assignments": {a.seatId: a.guestId for a in result.assignments}, "version": before.version + 1, "updatedAt": now})
            # A guest who was changed while the plan was being made is newer than it, so they stay on the list of changes
            event = event.model_copy(update={"arrangedAt": result.startedAt or now, "updatedAt": now, **({"status": "optimized"} if event.status == "draft" else {})})
            room_row.data, event_row.data = after.model_dump(), event.model_dump()
            writes = [
                Write(room_row, expect=room_row.rev), Write(event_row, expect=event_row.rev), Write(self._snapshot_row(after, note)),
                Write(Row(_e(event_id), "RESULT", result.model_copy(update={"applied": True}).model_dump())),
            ]
            if before.assignments and self.table.get(_e(event_id), f"SNAP#{before.version:08d}") is None:
                writes.append(Write(self._snapshot_row(before, "The seats before the new plan")))
            try:
                self.table.write(writes)
            except Conflict:
                time.sleep(0.02 * (attempt + 1))  # the event may have been edited; a changed room is noticed above
                continue
            self._drop_old_snapshots(after)
            return after
        raise Conflict(f"{event_id} is being changed by too many people at once")

    def _drop_old_snapshots(self, layout: Layout) -> None:
        old = self.table.query(_e(layout.eventId), "SNAP#", newest_first=True)[KEEP_SNAPSHOTS:]
        if old:
            self.table.delete_many([(r.pk, r.sk) for r in old])

    def list_snapshots(self, event_id: str) -> List[LayoutVersion]:
        rows = self.table.query(_e(event_id), "SNAP#", newest_first=True, limit=KEEP_SNAPSHOTS)
        return [LayoutVersion(**r.data) for r in rows]

    # ── everything that decides where people sit ──────────────────────────────
    def list_constraints(self, event_id: str) -> List[Constraint]:
        return self._list(Constraint, _e(event_id), "RULE#")

    def save_constraints(self, event_id: str, changed: List[Constraint], removed: List[str]) -> None:
        if changed:
            self.table.put_many([Row(_e(event_id), f"RULE#{c.constraintId}", c.model_dump()) for c in changed])
        if removed:
            self.table.delete_many([(_e(event_id), f"RULE#{i}") for i in removed])

    # ── planning jobs ─────────────────────────────────────────────────────────
    def take_lock(self, event_id: str, job_id: str, seconds: int) -> bool:
        row = self.table.get(_e(event_id), "LOCK")
        if row and row.data["until"] > time.time():
            return False
        new = Row(_e(event_id), "LOCK", {"jobId": job_id, "until": int(time.time()) + seconds})
        try:
            self.table.write([Write(new, expect=row.rev if row else ABSENT)])
            return True
        except Conflict:
            return False

    def release_lock(self, event_id: str, job_id: str) -> None:
        row = self.table.get(_e(event_id), "LOCK")
        if row and row.data["jobId"] == job_id:
            try:
                self.table.write([Write(row, expect=row.rev, delete=True)])
            except Conflict:
                pass

    def save_job(self, job: Job) -> Job:
        self._put(_e(job.eventId), f"JOB#{job.jobId}", job, ttl=int(time.time()) + DAY)
        return job

    def get_job(self, job_id: str) -> Optional[Job]:
        return self._get(Job, _e(ids.event_of(job_id)), f"JOB#{job_id}")

    def save_candidate(self, job_id: str, result: OptimizationResult) -> None:
        self._put(_e(ids.event_of(job_id)), f"CANDIDATE#{job_id}", result, ttl=int(time.time()) + DAY)

    def get_candidate(self, job_id: str) -> Optional[OptimizationResult]:
        return self._get(OptimizationResult, _e(ids.event_of(job_id)), f"CANDIDATE#{job_id}")

    def save_result(self, job_id: str, result: OptimizationResult) -> None:
        event_id = ids.event_of(job_id)
        self._put(_e(event_id), "RESULT", result)
        self.drop_candidate(job_id)

    def drop_candidate(self, job_id: str) -> None:
        self.table.delete_many([(_e(ids.event_of(job_id)), f"CANDIDATE#{job_id}")])

    def dismiss_result(self, event_id: str, result_id: str) -> Optional[OptimizationResult]:
        data = change(self.table, _e(event_id), "RESULT", lambda d: {**d, "dismissed": True} if d["resultId"] == result_id and not d.get("applied") else None)
        return OptimizationResult(**data) if data else None

    def latest_result(self, event_id: str) -> Optional[OptimizationResult]:
        return self._get(OptimizationResult, _e(event_id), "RESULT")

    # ── published plans ───────────────────────────────────────────────────────
    def save_published(self, event_id: str, version: int, sheet: Dict[str, Any]) -> bool:
        try:
            self.table.write([Write(Row(_e(event_id), f"PLAN#{version:06d}", sheet), expect=ABSENT)])
            return True
        except Conflict:
            return False

    def latest_published(self, event_id: str) -> Optional[Dict[str, Any]]:
        rows = self.table.query(_e(event_id), "PLAN#", newest_first=True, limit=1)
        return rows[0].data if rows else None

    # ── parking and audit ─────────────────────────────────────────────────────
    def get_parking(self, event_id: str) -> Optional[ParkingConfig]:
        return self._get(ParkingConfig, _e(event_id), "PARKING")

    def save_parking(self, cfg: ParkingConfig) -> ParkingConfig:
        self._put(_e(cfg.eventId), "PARKING", cfg)
        return cfg

    def audit(self, wedding_id: str, who: str, action: str) -> None:
        now = ids.now_iso()
        self.table.write([Write(Row(_w(wedding_id), f"AUDIT#{now}", {"at": now, "who": who, "action": action}))])


def _open_table() -> Any:
    if os.getenv("STORAGE_BACKEND", "local").lower() == "dynamodb":
        return DynamoTable(os.environ["DYNAMODB_TABLE"])
    return LocalTable(DATA_DIR / "wedding.db")


repo = Repo(_open_table())
