"""Ready-made rooms. Every style grows until there are enough chairs for the guest count."""
from __future__ import annotations

import math
import secrets
from typing import List, Tuple

from .models import Layout, LayoutObject, SeatNode
from .solver.places import Places
from .solver.rules import capacity_of, tables_of

Room = Tuple[List[LayoutObject], float, float]  # objects, width, height
EDGE = 60.0


def _uid(prefix: str) -> str:
    return f"{prefix}_{secrets.token_hex(4)}"


def _object(kind: str, label: str, x: float, y: float, w: float, h: float, comfort: str = "indoor", points: List[Tuple[float, float]] = []) -> LayoutObject:
    oid = _uid(kind[:4])
    return LayoutObject(
        objectId=oid, type=kind, label=label, x=round(x, 1), y=round(y, 1), width=round(w, 1), height=round(h, 1),  # type: ignore[arg-type]
        comfortType=comfort, capacity=len(points),  # type: ignore[arg-type]
        seats=[SeatNode(seatId=f"{oid}_s{i}", label=f"{label} · {i}", relX=round(px, 1), relY=round(py, 1)) for i, (px, py) in enumerate(points, 1)],
    )


def round_table(label: str, x: float, y: float, seats: int, comfort: str) -> LayoutObject:
    orbit = max(56.0, seats * 25 / (2 * math.pi))  # 25 units between neighbouring chairs
    size = (orbit + 12) * 2
    pts = [(size / 2 + orbit * math.cos(a), size / 2 + orbit * math.sin(a)) for a in (2 * math.pi * i / seats - math.pi / 2 for i in range(seats))]
    return _object("round_table", label, x, y, size, size, comfort, pts)


def long_table(label: str, x: float, y: float, seats: int, comfort: str) -> LayoutObject:
    side = math.ceil(seats / 2)
    w = side * 34 + 24
    pts = [(29 + 34 * (i // 2), 14.0 if i % 2 == 0 else 82.0) for i in range(seats)]
    return _object("rect_table", label, x, y, w, 96, comfort, pts)


def chair_row(label: str, x: float, y: float, seats: int, comfort: str) -> LayoutObject:
    return _object("chair", label, x, y, seats * 34 + 16, 42, comfort, [(25 + 34 * i, 21) for i in range(seats)])


def sofa(label: str, x: float, y: float, seats: int, comfort: str) -> LayoutObject:
    return _object("sofa", label, x, y, seats * 38 + 18, 56, comfort, [(28 + 38 * i, 28) for i in range(seats)])


def _comfort(venue: str, fraction: float) -> str:
    """Indoor halls are warm everywhere. Mixed venues are covered on the left and open on the right."""
    if venue == "outdoor":
        return "outdoor_exposed"
    return "indoor" if venue == "indoor" or fraction < 0.6 else "outdoor_exposed"


def _grid(count: int, cell_w: float, cell_h: float, make, venue: str, top: float = 170.0) -> Tuple[List[LayoutObject], float, float]:
    """Lays tables out in rows with walking space, in a shape that suits a wide screen."""
    cols = max(2, math.ceil(math.sqrt(count * 1.5 * cell_h / cell_w)))
    rows = math.ceil(count / cols)
    width = max(900.0, cols * cell_w + 2 * EDGE)
    left = (width - cols * cell_w) / 2
    items = [make(i, left + (i % cols) * cell_w, top + (i // cols) * cell_h, _comfort(venue, (i % cols) / max(1, cols - 1))) for i in range(count)]
    return items, width, top + rows * cell_h + 110


def _finish(tables: List[LayoutObject], width: float, height: float, stage: str = "Stage", extras: List[LayoutObject] = [], auto_accessible: bool = True) -> Room:
    room = [
        _object("stage", stage, width / 2 - 170, 30, 340, 84),
        _object("entrance", "Main entrance", width / 2 - 80, height - 60, 160, 44, "protected_route"),
        *extras, *tables,
    ]
    if auto_accessible:
        people = sum(len(t.seats) for t in tables)
        mark_accessible(Layout(layoutId="", eventId="", weddingId="", updatedAt="", canvasWidth=width, canvasHeight=height, objects=room), max(2, math.ceil(people * 0.05)))
    return room, round(width), round(height)


def mark_accessible(layout: Layout, wanted: int) -> None:
    """Makes sure at least `wanted` chairs are wheelchair-friendly: near the entrance, but not in the
    doorway itself, two per table so that each person can have family around them."""
    places = Places(layout)
    missing = wanted - sum(s.isAccessible for t in places.tables for s in t.seats)
    door = [o for o in layout.objects if o.type == "entrance"]

    def distance(s: SeatNode) -> float:
        x, y = places.at[s.seatId]
        return min((math.hypot(x - d.x - d.width / 2, y - d.y - d.height / 2) for d in door), default=math.hypot(x - layout.canvasWidth / 2, y - layout.canvasHeight))

    order = sorted(range(len(places.tables)), key=lambda t: places.door_rank[t] + len(places.tables) * 0.2 * places.busy_share[t] + (places.restroom(t, True) or (0, 0))[1])
    near = [t for t in order if places.near_door[t]]
    biggest = max((len(t.seats) for t in places.tables), default=0)
    rounds = [(near, 2), (near, 4), *((order, n) for n in range(2, biggest + 2, 2))]
    for tables, limit in rounds:  # only as many per table, and as far away, as it takes
        for t in tables:
            seats = places.tables[t].seats
            here = sum(s.isAccessible for s in seats)
            for s in sorted(seats, key=lambda s: (s.seatId in places.busy, distance(s))):
                if missing > 0 and here < limit and not s.isAccessible:
                    s.isAccessible, here, missing = True, here + 1, missing - 1


def build_room(template: str, guests: int, seats_per_table: int = 10, venue: str = "indoor", auto_accessible: bool = True) -> Room:
    guests = max(1, guests)
    if template in ("round_table", "mixed"):
        n = math.ceil(guests / seats_per_table)
        cell = round_table("x", 0, 0, seats_per_table, "indoor").width + 34

        def make(i: int, x: float, y: float, comfort: str) -> LayoutObject:
            if template == "mixed" and i % 3 == 2:
                size = min(seats_per_table, 2 * int((cell - 30 - 24) // 34))
                return long_table(f"Table {i + 1}", x, y + (cell - 34 - 96) / 2, size, comfort)
            return round_table(f"Table {i + 1}", x, y, seats_per_table, comfort)

        while True:
            items, w, h = _grid(n, cell, cell, make, venue)
            if sum(len(t.seats) for t in items) >= guests:
                return _finish(items, w, h, auto_accessible=auto_accessible)
            n += 1

    if template == "long_table":
        cell = math.ceil(seats_per_table / 2) * 34 + 24 + 44
        n = math.ceil(guests / seats_per_table)
        return _finish(*_grid(n, cell, 140, lambda i, x, y, c: long_table(f"Table {i + 1}", x, y, seats_per_table, c), venue), auto_accessible=auto_accessible)

    if template == "two_block":
        per_side = 6 if guests <= 100 else 8 if guests <= 240 else 12
        rows = math.ceil(guests / (per_side * 2))
        block = per_side * 34 + 16
        width = max(900.0, 2 * block + 80 + 2 * EDGE)
        top, mid = 165.0, width / 2
        items = []
        for r in range(rows):
            y = top + r * 56
            items.append(chair_row(f"Left row {r + 1}", mid - 40 - block, y, per_side, _comfort(venue, 0)))
            items.append(chair_row(f"Right row {r + 1}", mid + 40, y, per_side, _comfort(venue, 1)))
        height = top + rows * 56 + 110
        return _finish(items, width, height, "Mandap / Stage", [_object("aisle", "Aisle", mid - 28, 130, 56, rows * 56 + 30, "protected_route")], auto_accessible=auto_accessible)

    if template == "u_shape":
        sides = max(1, math.ceil(guests / (3 * seats_per_table)))
        length = math.ceil(seats_per_table / 2) * 34 + 24 + 30
        arms = math.ceil(sides / 1)
        width = max(900.0, 3 * length + 2 * EDGE + 60)
        x0, top = (width - 3 * length) / 2, 190.0
        items: List[LayoutObject] = []
        for i in range(arms):
            y = top + i * 130
            items.append(long_table(f"Left wing {i + 1}", x0, y, seats_per_table, _comfort(venue, 0)))
            items.append(long_table(f"Right wing {i + 1}", x0 + 2 * length, y, seats_per_table, _comfort(venue, 1)))
        for i in range(sides):  # the base of the U closes the far end
            items.append(long_table(f"Centre {i + 1}", x0 + length, top + arms * 130 + i * 130, seats_per_table, _comfort(venue, 0.5)))
        return _finish(items, width, top + (arms + sides) * 130 + 110, auto_accessible=auto_accessible)

    if template == "semi_circular":
        items, radius, total, row = [], 170.0, 0, 1
        arcs: List[Tuple[float, int]] = []
        while total < guests:
            k = max(5, int(radius * math.pi * 0.8 // 34))
            arcs.append((radius, k))
            total, radius = total + k, radius + 58
        width = max(900.0, 2 * (radius - 20) + 2 * EDGE)
        cx, cy = width / 2, 130.0
        for radius_, k in arcs:
            # Split each arc into blocks of up to 10 chairs so families can be kept within a block
            blocks = math.ceil(k / 10)
            angles = [math.pi * (0.9 - 0.8 * i / (k - 1)) for i in range(k)]
            for b in range(blocks):
                part = angles[b * k // blocks:(b + 1) * k // blocks]
                pts = [(cx + radius_ * math.cos(a), cy + radius_ * math.sin(a)) for a in part]
                x0, y0 = min(p[0] for p in pts) - 20, min(p[1] for p in pts) - 20
                w, h = max(p[0] for p in pts) + 20 - x0, max(p[1] for p in pts) + 20 - y0
                items.append(_object("chair", f"Row {row}{chr(65 + b)}", x0, y0, w, h, _comfort(venue, x0 / width), [(px - x0, py - y0) for px, py in pts]))
            row += 1
        return _finish(items, width, cy + arcs[-1][0] + 130, auto_accessible=auto_accessible)

    # lounge: a four-seat sofa facing two three-seat sofas around a low table
    n = math.ceil(guests / 10)
    extras: List[LayoutObject] = []

    def cluster(i: int, x: float, y: float, comfort: str) -> List[LayoutObject]:
        warm = "heated" if comfort == "outdoor_exposed" else comfort
        extras.append(_object("square_table", "", x + 95, y + 72, 80, 40, warm))
        return [sofa(f"Lounge {i + 1}A", x + 50, y, 4, warm), sofa(f"Lounge {i + 1}B", x, y + 128, 3, warm), sofa(f"Lounge {i + 1}C", x + 145, y + 128, 3, warm)]

    nested, w, h = _grid(n, 320, 230, cluster, venue)  # type: ignore[arg-type]
    return _finish([s for group in nested for s in group], w, h, "Stage", extras, auto_accessible=auto_accessible)  # type: ignore[attr-defined]


def add_what_is_missing(layout: Layout, guests: int, accessible: int, seats_per_table: int = 10, venue: str = "indoor") -> Layout:
    """The "Fix it for me" button: adds round tables below the room and marks enough accessible chairs."""
    tables = tables_of(layout)
    if not tables:
        objs, w, h = build_room("round_table", math.ceil(guests * 1.05), seats_per_table, venue)
        layout = layout.model_copy(update={"objects": objs, "canvasWidth": w, "canvasHeight": h, "templateUsed": "round_table"})
    short = guests - sum(capacity_of(t) for t in tables_of(layout))
    if short > 0:
        size = round_table("x", 0, 0, seats_per_table, "indoor").width + 34
        cols = max(1, int((layout.canvasWidth - 2 * EDGE) // size))
        n = math.ceil(short / seats_per_table)
        extra_h = math.ceil(n / cols) * size
        bottom = max([o.y + o.height for o in tables_of(layout)], default=150) + 24
        comfort = tables_of(layout)[0].comfortType if tables_of(layout) else _comfort(venue, 0)
        names = {o.label for o in layout.objects}
        new: List[LayoutObject] = []
        number = len(tables_of(layout))
        for i in range(n):
            number += 1
            while f"Table {number}" in names:
                number += 1
            new.append(round_table(f"Table {number}", EDGE + (i % cols) * size, bottom + (i // cols) * size, seats_per_table, comfort))
        # Doors and other fittings near the bottom wall move down to make space
        moved = [o.model_copy(update={"y": o.y + extra_h}) if not o.seats and o.type in ("entrance", "exit", "restroom") and o.y + o.height > bottom else o for o in layout.objects]
        layout = layout.model_copy(update={"objects": moved + new, "canvasHeight": max(layout.canvasHeight + extra_h, bottom + extra_h + 90)})
    layout = layout.model_copy(deep=True)
    if short > 0:  # the entrance has moved away, so wheelchair-friendly chairs that are now far from it do not count
        places = Places(layout)
        accessible += sum(s.isAccessible for t, o in enumerate(places.tables) if not places.near_door[t] for s in o.seats)
    mark_accessible(layout, accessible)
    return layout
