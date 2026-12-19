from __future__ import annotations

import json
import os
import threading
from pathlib import Path
from typing import Any, Dict, List, Optional

from .models import (
    Event,
    EventGuest,
    Guest,
    Layout,
    LayoutVersion,
    OptimizationResult,
    ParkingConfig,
    Venue,
    Wedding,
)


DEFAULT_STATE: Dict[str, Any] = {
    "users": {},
    "sessions": {},
    "otps": {},
    "oauth_states": {},
    "weddings": {},
    "events": {},
    "guests": {},
    "event_guests": {},
    "venues": {},
    "layouts": {},
    "layout_versions": {},
    "parking_configs": {},
    "optimization_results": {},
}


class Store:
    """Thread-safe repository with local JSON persistence and DynamoDB backend support."""

    def __init__(self) -> None:
        self.backend = os.getenv("STORAGE_BACKEND", "local").lower()
        self._lock = threading.RLock()
        self._data_path = Path(
            os.getenv(
                "LOCAL_STORE_PATH",
                str(Path(__file__).resolve().parent.parent / "data" / "store.json"),
            )
        )
        if self.backend == "dynamodb":
            import boto3  # type: ignore

            self._ddb = boto3.resource("dynamodb")
            self._table = self._ddb.Table(os.getenv("DYNAMODB_TABLE", "VivahSthanData"))
        else:
            self._data_path.parent.mkdir(parents=True, exist_ok=True)
            if not self._data_path.exists():
                self._write_local(DEFAULT_STATE)

    def _read_local(self) -> Dict[str, Any]:
        with self._lock:
            if not self._data_path.exists():
                return json.loads(json.dumps(DEFAULT_STATE))
            with self._data_path.open("r", encoding="utf-8") as f:
                data = json.load(f)
            for k in DEFAULT_STATE:
                data.setdefault(k, {})
            return data

    def _write_local(self, data: Dict[str, Any]) -> None:
        with self._lock:
            tmp = self._data_path.with_suffix(".tmp")
            with tmp.open("w", encoding="utf-8") as f:
                json.dump(data, f, indent=2)
            tmp.replace(self._data_path)

    def _ddb_get_all(self, entity: str) -> Dict[str, Any]:
        from boto3.dynamodb.conditions import Key  # type: ignore

        resp = self._table.query(KeyConditionExpression=Key("pk").eq(entity))
        return {item["sk"]: json.loads(item["payload"]) for item in resp.get("Items", [])}

    def _ddb_put(self, entity: str, item_id: str, payload: Dict[str, Any]) -> None:
        self._table.put_item(
            Item={"pk": entity, "sk": item_id, "payload": json.dumps(payload)}
        )

    def _ddb_delete(self, entity: str, item_id: str) -> None:
        self._table.delete_item(Key={"pk": entity, "sk": item_id})

    # ── Generic CRUD helpers ──────────────────────────────────────────────────
    def list_collection(self, key: str) -> List[Dict[str, Any]]:
        if self.backend == "dynamodb":
            return list(self._ddb_get_all(key).values())
        return list(self._read_local()[key].values())

    def get_item(self, key: str, item_id: str) -> Optional[Dict[str, Any]]:
        if self.backend == "dynamodb":
            resp = self._table.get_item(Key={"pk": key, "sk": item_id})
            item = resp.get("Item")
            return json.loads(item["payload"]) if item else None
        return self._read_local()[key].get(item_id)

    def put_item(self, key: str, item_id: str, payload: Dict[str, Any]) -> None:
        if self.backend == "dynamodb":
            self._ddb_put(key, item_id, payload)
            return
        with self._lock:
            data = self._read_local()
            data[key][item_id] = payload
            self._write_local(data)

    def delete_item(self, key: str, item_id: str) -> None:
        if self.backend == "dynamodb":
            self._ddb_delete(key, item_id)
            return
        with self._lock:
            data = self._read_local()
            data[key].pop(item_id, None)
            self._write_local(data)

    # ── Typed Accessors ───────────────────────────────────────────────────────
    def list_weddings(self) -> List[Wedding]:
        return [Wedding(**w) for w in self.list_collection("weddings")]

    def get_wedding(self, wedding_id: str) -> Optional[Wedding]:
        raw = self.get_item("weddings", wedding_id)
        return Wedding(**raw) if raw else None

    def save_wedding(self, w: Wedding) -> Wedding:
        self.put_item("weddings", w.weddingId, w.model_dump())
        return w

    def list_events(self, wedding_id: str) -> List[Event]:
        return sorted(
            [Event(**e) for e in self.list_collection("events") if e["weddingId"] == wedding_id],
            key=lambda ev: (ev.date, ev.startTime),
        )

    def get_event(self, event_id: str) -> Optional[Event]:
        raw = self.get_item("events", event_id)
        return Event(**raw) if raw else None

    def save_event(self, ev: Event) -> Event:
        self.put_item("events", ev.eventId, ev.model_dump())
        return ev

    def delete_event(self, event_id: str) -> None:
        self.delete_item("events", event_id)

    def list_guests(self, wedding_id: str) -> List[Guest]:
        return [Guest(**g) for g in self.list_collection("guests") if g["weddingId"] == wedding_id]

    def get_guest(self, guest_id: str) -> Optional[Guest]:
        raw = self.get_item("guests", guest_id)
        return Guest(**raw) if raw else None

    def save_guest(self, g: Guest) -> Guest:
        self.put_item("guests", g.guestId, g.model_dump())
        return g

    def delete_guest(self, guest_id: str) -> None:
        self.delete_item("guests", guest_id)

    def list_event_guests(self, event_id: str) -> List[EventGuest]:
        return [
            EventGuest(**eg)
            for eg in self.list_collection("event_guests")
            if eg["eventId"] == event_id
        ]

    def get_event_guest_by_token(self, token: str) -> Optional[EventGuest]:
        for raw in self.list_collection("event_guests"):
            if raw.get("rsvpToken") == token:
                return EventGuest(**raw)
        return None

    def save_event_guest(self, eg: EventGuest) -> EventGuest:
        key = f"{eg.eventId}::{eg.guestId}"
        self.put_item("event_guests", key, eg.model_dump())
        return eg

    def list_venues(self, wedding_id: str) -> List[Venue]:
        return [Venue(**v) for v in self.list_collection("venues") if v["weddingId"] == wedding_id]

    def get_venue(self, venue_id: str) -> Optional[Venue]:
        raw = self.get_item("venues", venue_id)
        return Venue(**raw) if raw else None

    def save_venue(self, v: Venue) -> Venue:
        self.put_item("venues", v.venueId, v.model_dump())
        return v

    def delete_venue(self, venue_id: str) -> None:
        self.delete_item("venues", venue_id)

    def get_layout_by_event(self, event_id: str) -> Optional[Layout]:
        for raw in self.list_collection("layouts"):
            if raw["eventId"] == event_id:
                return Layout(**raw)
        return None

    def save_layout(self, layout: Layout) -> Layout:
        self.put_item("layouts", layout.layoutId, layout.model_dump())
        return layout

    def list_layout_versions(self, event_id: str) -> List[LayoutVersion]:
        return sorted(
            [
                LayoutVersion(**lv)
                for lv in self.list_collection("layout_versions")
                if lv["eventId"] == event_id
            ],
            key=lambda x: x.versionNumber,
            reverse=True,
        )

    def save_layout_version(self, lv: LayoutVersion) -> LayoutVersion:
        self.put_item("layout_versions", lv.versionId, lv.model_dump())
        return lv

    def get_parking_config(self, event_id: str) -> Optional[ParkingConfig]:
        for raw in self.list_collection("parking_configs"):
            if raw["eventId"] == event_id:
                return ParkingConfig(**raw)
        return None

    def save_parking_config(self, cfg: ParkingConfig) -> ParkingConfig:
        self.put_item("parking_configs", cfg.parkingId, cfg.model_dump())
        return cfg

    def get_latest_optimization(self, event_id: str) -> Optional[OptimizationResult]:
        matches = [
            OptimizationResult(**r)
            for r in self.list_collection("optimization_results")
            if r["eventId"] == event_id
        ]
        if not matches:
            return None
        matches.sort(key=lambda r: r.createdAt, reverse=True)
        return matches[0]

    def save_optimization_result(self, res: OptimizationResult) -> OptimizationResult:
        self.put_item("optimization_results", res.resultId, res.model_dump())
        return res


store = Store()
