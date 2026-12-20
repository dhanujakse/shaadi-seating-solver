"""Measures the hall: how near each table is to the entrance, the stage and a restroom, and which chairs are in a busy spot.

Everything that judges a place (the planner, the rule check, the reasons shown to the organizer and the
choice of wheelchair-friendly chairs) asks this one class, so they can never disagree.
"""
from __future__ import annotations

import math
from typing import Dict, List, Optional, Tuple

from ..models import Layout, LayoutObject, SeatNode

WARM = {"indoor", "covered", "sheltered", "heated"}
STAGE = ("stage", "mandap_or_focal")
BUSY_REACH = 120.0   # about one table's width; people push past here
CLOSE_BY = 250.0     # a table this near always counts as near, however small the room
Point = Tuple[float, float]


def seat_position(obj: LayoutObject, seat: SeatNode) -> Point:
    """Where a chair really is on the floor, including the table's rotation."""
    a = math.radians(obj.rotation or 0)
    return (
        obj.x + seat.relX * math.cos(a) - seat.relY * math.sin(a),
        obj.y + seat.relX * math.sin(a) + seat.relY * math.cos(a),
    )


def distance_to(obj: LayoutObject, at: Point) -> float:
    """From a point to the nearest edge of a piece, 0 if the point is inside it."""
    a = math.radians(obj.rotation or 0)
    dx, dy = at[0] - obj.x, at[1] - obj.y
    x, y = dx * math.cos(a) + dy * math.sin(a), dy * math.cos(a) - dx * math.sin(a)
    return math.hypot(max(0.0, -x, x - obj.width), max(0.0, -y, y - obj.height))


class Places:
    def __init__(self, layout: Layout):
        self.tables: List[LayoutObject] = [o for o in layout.objects if o.seats]
        self.index = {o.objectId: t for t, o in enumerate(self.tables)}
        self.at: Dict[str, Point] = {s.seatId: seat_position(o, s) for o in self.tables for s in o.seats}
        of = lambda *kinds: [o for o in layout.objects if o.type in kinds]  # noqa: E731
        doors, rush, hot = of("entrance"), of("entrance", "exit", "buffet", "restroom"), of("heater")
        self.has_door, self.has_stage = bool(doors), bool(of(*STAGE))
        self.has_rush = bool(rush)

        middle = []
        for o in self.tables:
            pts = [self.at[s.seatId] for s in o.seats]
            middle.append((sum(p[0] for p in pts) / len(pts), sum(p[1] for p in pts) / len(pts)))
        exit_point = (layout.canvasWidth / 2, layout.canvasHeight)  # rooms without a marked entrance: the front wall
        to_door = [min(distance_to(d, m) for d in doors) if doors else math.dist(m, exit_point) for m in middle]
        to_stage = [min(distance_to(s, m) for s in of(*STAGE)) if self.has_stage else 0.0 for m in middle]

        self.walk, self.door_rank, self.near_door = self._measure(to_door)        # 0 = next to the door, 10 = furthest
        self.front, self.stage_rank, self.near_stage = self._measure(to_stage)    # 0 = next to the stage
        if not self.has_stage:
            self.near_stage = [False] * len(self.tables)
        # Wheelchair users need a restroom they can get into, so only those count for them
        self._restroom: Dict[bool, Tuple[List[int], List[int], List[bool]]] = {}
        for wheelchair in (False, True):
            usable = [o for o in of("restroom") if o.wheelchairFriendly or not wheelchair]
            if usable:
                self._restroom[wheelchair] = self._measure([min(distance_to(r, m) for r in usable) for m in middle])
        self.warm = [o.comfortType in WARM for o in self.tables]
        # Quiet: the half of the tables furthest from the stage, the doors and the food, and never one next to the stage
        noise = [*of(*STAGE), *rush]
        self.has_noise = bool(noise)
        calm = [min(distance_to(o, m) for o in noise) for m in middle] if noise else []
        line = sorted(calm, reverse=True)
        self.quiet = [line.index(d) < math.ceil(len(calm) / 2) and not self.near_stage[t] for t, d in enumerate(calm)] if noise else [True] * len(self.tables)
        self.busy = {s for s, p in self.at.items() if any(distance_to(o, p) < BUSY_REACH for o in rush)}
        self.unsafe = self.busy | {s for s, p in self.at.items() if any(distance_to(o, p) < BUSY_REACH * 0.75 for o in hot)}
        share = lambda bad: [sum(s.seatId in bad for s in o.seats) / len(o.seats) for o in self.tables]  # noqa: E731
        self.busy_share, self.unsafe_share = share(self.busy), share(self.unsafe)

    @staticmethod
    def _measure(far: List[float]) -> Tuple[List[int], List[int], List[bool]]:
        """A 0 to 10 score, the place in line (1 = closest), and whether it counts as near."""
        if not far:
            return [], [], []
        low, high = min(far), max(far)
        line = sorted(far)
        score = [round(10 * (d - low) / ((high - low) or 1)) for d in far]
        rank = [line.index(d) + 1 for d in far]
        third = math.ceil(len(far) / 3)
        return score, rank, [r <= third or d <= CLOSE_BY for r, d in zip(rank, far)]

    def restroom(self, t: int, wheelchair: bool) -> Optional[Tuple[int, int, bool]]:
        """How far the closest restroom this guest can use is: score, place in line, near. None when none is marked."""
        found = self._restroom.get(wheelchair)
        return (found[0][t], found[1][t], found[2][t]) if found else None

    def near(self, place: str, t: int, wheelchair: bool) -> Optional[Tuple[int, int, bool]]:
        """The same three facts for any place the organizer can ask for. None when the room does not show it."""
        if place == "restroom":
            return self.restroom(t, wheelchair)
        if place == "stage":
            return (self.front[t], self.stage_rank[t], self.near_stage[t]) if self.has_stage else None
        return self.walk[t], self.door_rank[t], self.near_door[t]

    def ease(self, t: int) -> int:
        """How far a senior is from the nearer of the entrance and the stage, 0 to 10."""
        return min(self.walk[t], self.front[t]) if self.has_stage else self.walk[t]

    def easy(self, t: int) -> bool:
        return self.near_door[t] or self.near_stage[t]

    def beside(self, seat_id: str) -> List[str]:
        """The chairs right next to this one at the same table."""
        return self.neighbours().get(seat_id, [])

    def neighbours(self) -> Dict[str, List[str]]:
        if not hasattr(self, "_next"):
            self._next: Dict[str, List[str]] = {}
            for o in self.tables:
                ids = [s.seatId for s in o.seats]
                for a in ids:
                    gaps = {b: math.dist(self.at[a], self.at[b]) for b in ids if b != a}
                    nearest: Optional[float] = min(gaps.values(), default=None)
                    self._next[a] = [b for b, d in gaps.items() if nearest is not None and d <= nearest * 1.3 + 1]
        return self._next
