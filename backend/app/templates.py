from __future__ import annotations

import math
import uuid
from typing import List, Optional

from .models import ComfortZoneType, LayoutObject, SeatNode, TemplateType


def _uid(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


def make_round_table(
    label: str,
    x: float,
    y: float,
    seat_count: int = 8,
    radius: float = 42,
    accessible_indices: Optional[List[int]] = None,
    comfort_type: ComfortZoneType = "indoor",
    zone_id: Optional[str] = None,
) -> LayoutObject:
    obj_id = _uid("tbl")
    accessible_set = set(accessible_indices or [])
    seats: List[SeatNode] = []
    seat_orbit = radius + 16
    cx = radius + 24
    cy = radius + 24
    for i in range(seat_count):
        angle = (2 * math.pi * i) / max(1, seat_count) - math.pi / 2
        seats.append(
            SeatNode(
                seatId=f"{obj_id}_s{i + 1}",
                label=f"{label}-S{i + 1}",
                relX=round(cx + seat_orbit * math.cos(angle), 1),
                relY=round(cy + seat_orbit * math.sin(angle), 1),
                isAccessible=(i in accessible_set),
            )
        )
    size = round((radius + 24) * 2, 1)
    return LayoutObject(
        objectId=obj_id,
        type="round_table",
        label=label,
        x=x,
        y=y,
        width=size,
        height=size,
        rotation=0,
        zoneId=zone_id,
        comfortType=comfort_type,
        capacity=seat_count,
        seats=seats,
        metadata={"tableRadius": radius},
    )


def make_rect_table(
    label: str,
    x: float,
    y: float,
    seats_per_side: int = 4,
    both_sides: bool = True,
    comfort_type: ComfortZoneType = "indoor",
    accessible_first: bool = False,
    zone_id: Optional[str] = None,
) -> LayoutObject:
    obj_id = _uid("rect")
    width = max(120.0, seats_per_side * 34.0 + 24.0)
    height = 96.0 if both_sides else 70.0
    seats: List[SeatNode] = []
    idx = 1
    spacing = (width - 28.0) / max(1, seats_per_side)
    for i in range(seats_per_side):
        sx = 14.0 + spacing * (i + 0.5)
        seats.append(
            SeatNode(
                seatId=f"{obj_id}_s{idx}",
                label=f"{label}-S{idx}",
                relX=round(sx, 1),
                relY=14.0,
                isAccessible=(accessible_first and idx == 1),
            )
        )
        idx += 1
        if both_sides:
            seats.append(
                SeatNode(
                    seatId=f"{obj_id}_s{idx}",
                    label=f"{label}-S{idx}",
                    relX=round(sx, 1),
                    relY=round(height - 14.0, 1),
                    isAccessible=False,
                )
            )
            idx += 1
    return LayoutObject(
        objectId=obj_id,
        type="rect_table",
        label=label,
        x=x,
        y=y,
        width=width,
        height=height,
        rotation=0,
        zoneId=zone_id,
        comfortType=comfort_type,
        capacity=len(seats),
        seats=seats,
        metadata={"bothSides": both_sides},
    )


def make_chair_row(
    label: str,
    x: float,
    y: float,
    seat_count: int = 6,
    comfort_type: ComfortZoneType = "indoor",
    accessible_edges: bool = False,
    rotation: float = 0,
    zone_id: Optional[str] = None,
) -> LayoutObject:
    obj_id = _uid("row")
    width = max(80.0, seat_count * 34.0 + 16.0)
    height = 42.0
    seats: List[SeatNode] = []
    for i in range(seat_count):
        is_acc = accessible_edges and (i == 0 or i == seat_count - 1)
        seats.append(
            SeatNode(
                seatId=f"{obj_id}_s{i + 1}",
                label=f"{label}-{i + 1}",
                relX=round(25.0 + i * 34.0, 1),
                relY=21.0,
                isAccessible=is_acc,
            )
        )
    return LayoutObject(
        objectId=obj_id,
        type="chair",
        label=label,
        x=x,
        y=y,
        width=width,
        height=height,
        rotation=rotation,
        zoneId=zone_id,
        comfortType=comfort_type,
        capacity=seat_count,
        seats=seats,
        metadata={"rowMode": True},
    )


def make_lounge_sofa(
    label: str,
    x: float,
    y: float,
    seat_count: int = 3,
    rotation: float = 0,
    comfort_type: ComfortZoneType = "covered",
    accessible_first: bool = False,
) -> LayoutObject:
    obj_id = _uid("sofa")
    width = max(96.0, seat_count * 38.0 + 18.0)
    height = 56.0
    seats = [
        SeatNode(
            seatId=f"{obj_id}_s{i + 1}",
            label=f"{label}-S{i + 1}",
            relX=round(28.0 + i * 38.0, 1),
            relY=28.0,
            isAccessible=(accessible_first and i == 0),
        )
        for i in range(seat_count)
    ]
    return LayoutObject(
        objectId=obj_id,
        type="sofa",
        label=label,
        x=x,
        y=y,
        width=width,
        height=height,
        rotation=rotation,
        comfortType=comfort_type,
        capacity=seat_count,
        seats=seats,
    )


def make_fixture(
    obj_type: str,
    label: str,
    x: float,
    y: float,
    width: float,
    height: float,
    comfort_type: ComfortZoneType = "indoor",
    rotation: float = 0,
) -> LayoutObject:
    return LayoutObject(
        objectId=_uid(obj_type[:4]),
        type=obj_type,  # type: ignore[arg-type]
        label=label,
        x=x,
        y=y,
        width=width,
        height=height,
        rotation=rotation,
        comfortType=comfort_type,
        capacity=0,
        seats=[],
    )


def generate_template_objects(
    template: TemplateType, guest_count_hint: Optional[int] = None
) -> List[LayoutObject]:
    """Generate editable venue objects for any of the 7 core seating templates."""
    target = max(16, min(guest_count_hint or 48, 240))
    objs: List[LayoutObject] = [
        make_fixture("entrance", "Main Entrance & Accessible Ramp", 420, 616, 160, 44, "protected_route"),
        make_fixture("exit", "Side Exit", 916, 290, 64, 90, "protected_route"),
    ]

    if template == "two_block":
        objs.append(make_fixture("stage", "Ceremony / Focal Area", 310, 32, 380, 92, "covered"))
        objs.append(make_fixture("aisle", "Central Processional Aisle", 470, 134, 60, 466, "protected_route"))
        seats_per_row = 6
        rows = max(3, min(7, math.ceil(target / (seats_per_row * 2))))
        for r in range(rows):
            ry = 160 + r * 62
            objs.append(
                make_chair_row(
                    f"Side A Row {r + 1}",
                    210,
                    ry,
                    seats_per_row,
                    comfort_type="indoor",
                    accessible_edges=(r >= rows - 2),
                )
            )
            objs.append(
                make_chair_row(
                    f"Side B Row {r + 1}",
                    565,
                    ry,
                    seats_per_row,
                    comfort_type="indoor",
                    accessible_edges=(r >= rows - 2),
                )
            )
        return objs

    if template == "round_table":
        objs.append(make_fixture("stage", "Focal Stage", 335, 30, 330, 80, "indoor"))
        objs.append(make_fixture("buffet", "Dining & Buffet Counter", 48, 175, 70, 260, "indoor"))
        table_cap = 8
        count = max(4, min(12, math.ceil(target / table_cap)))
        cols = 3
        for idx in range(count):
            col = idx % cols
            row = idx // cols
            tx = 185 + col * 240
            ty = 155 + row * 155
            objs.append(
                make_round_table(
                    f"Table {idx + 1}",
                    tx,
                    ty,
                    seat_count=table_cap,
                    radius=40,
                    accessible_indices=[0, 4] if idx < 3 or row == (count - 1) // cols else [],
                    comfort_type="indoor" if col < 2 else "covered",
                )
            )
        return objs

    if template == "long_table":
        objs.append(make_fixture("stage", "Head Stage / Podium", 330, 34, 340, 74, "indoor"))
        objs.append(make_fixture("buffet", "Serving & Refreshments", 865, 160, 76, 300, "indoor"))
        rows = max(3, min(5, math.ceil(target / 16)))
        for r in range(rows):
            ry = 148 + r * 112
            objs.append(
                make_rect_table(
                    f"Banquet Wing A-{r + 1}",
                    160,
                    ry,
                    seats_per_side=4,
                    both_sides=True,
                    comfort_type="indoor",
                    accessible_first=(r == rows - 1),
                )
            )
            objs.append(
                make_rect_table(
                    f"Banquet Wing B-{r + 1}",
                    520,
                    ry,
                    seats_per_side=4,
                    both_sides=True,
                    comfort_type="indoor",
                    accessible_first=(r == rows - 1),
                )
            )
        return objs

    if template == "u_shape":
        objs.append(make_fixture("stage", "Central Focal / Performance Area", 360, 210, 280, 140, "covered"))
        objs.append(make_rect_table("Top Wing", 325, 56, seats_per_side=5, both_sides=True, accessible_first=True))
        objs.append(make_rect_table("Left Wing 1", 110, 180, seats_per_side=4, both_sides=True))
        objs.append(make_rect_table("Left Wing 2", 110, 360, seats_per_side=4, both_sides=True, accessible_first=True))
        objs.append(make_rect_table("Right Wing 1", 670, 180, seats_per_side=4, both_sides=True))
        objs.append(make_rect_table("Right Wing 2", 670, 360, seats_per_side=4, both_sides=True, accessible_first=True))
        return objs

    if template == "semi_circular":
        objs.append(make_fixture("stage", "Central Focal Stage", 400, 56, 200, 88, "indoor"))
        # Generate curved seats across 3 semi-circular arc rows using chair clusters
        ring_specs = [
            ("Arc Row 1", 160, 7, True),
            ("Arc Row 2", 240, 10, False),
            ("Arc Row 3", 320, 13, True),
        ]
        cx, cy = 500.0, 120.0
        for row_name, radius, cnt, acc in ring_specs:
            obj_id = _uid("arc")
            seats: List[SeatNode] = []
            xs: List[float] = []
            ys: List[float] = []
            pts = []
            for i in range(cnt):
                theta = math.pi * (0.15 + 0.70 * (i / max(1, cnt - 1)))
                px = cx + radius * math.cos(theta)
                py = cy + radius * math.sin(theta)
                pts.append((px, py))
                xs.append(px)
                ys.append(py)
            min_x = min(xs) - 22
            min_y = min(ys) - 22
            max_x = max(xs) + 22
            max_y = max(ys) + 22
            for i, (px, py) in enumerate(pts):
                seats.append(
                    SeatNode(
                        seatId=f"{obj_id}_s{i + 1}",
                        label=f"{row_name}-{i + 1}",
                        relX=round(px - min_x, 1),
                        relY=round(py - min_y, 1),
                        isAccessible=(acc and (i == 0 or i == cnt - 1)),
                    )
                )
            objs.append(
                LayoutObject(
                    objectId=obj_id,
                    type="chair",
                    label=row_name,
                    x=round(min_x, 1),
                    y=round(min_y, 1),
                    width=round(max_x - min_x, 1),
                    height=round(max_y - min_y, 1),
                    rotation=0,
                    comfortType="indoor",
                    capacity=cnt,
                    seats=seats,
                    metadata={"arcMode": True},
                )
            )
        return objs

    if template == "lounge":
        objs.append(make_fixture("stage", "Acoustic / Welcome Stage", 355, 36, 290, 76, "covered"))
        objs.append(make_fixture("comfort_zone", "Heated Canopy Courtyard", 90, 130, 820, 440, "heated"))
        cluster_positions = [(140, 170), (540, 170), (140, 360), (540, 360)]
        for idx, (cx, cy) in enumerate(cluster_positions, 1):
            objs.append(make_lounge_sofa(f"Lounge Sofa {idx}", cx, cy, seat_count=4, comfort_type="heated", accessible_first=True))
            objs.append(make_lounge_sofa(f"Loveseat {idx}", cx + 185, cy + 52, seat_count=3, comfort_type="heated"))
            objs.append(make_fixture("rect_table", f"Coffee Table {idx}", cx + 45, cy + 78, 92, 42, "heated"))
        return objs

    # Mixed / custom seating
    objs.append(make_fixture("stage", "Ceremony & Celebration Stage", 330, 30, 340, 84, "covered"))
    objs.append(make_fixture("comfort_zone", "Covered Pavilion Zone", 80, 135, 530, 430, "covered"))
    objs.append(make_fixture("comfort_zone", "Outdoor Lawn Lounge", 635, 135, 305, 430, "outdoor_exposed"))
    objs.append(make_chair_row("VIP Front Row A", 125, 162, 6, comfort_type="covered", accessible_edges=True))
    objs.append(make_chair_row("VIP Front Row B", 365, 162, 6, comfort_type="covered", accessible_edges=True))
    objs.append(make_round_table("Family Table 1", 125, 255, seat_count=8, accessible_indices=[0, 4], comfort_type="covered"))
    objs.append(make_round_table("Family Table 2", 365, 255, seat_count=8, accessible_indices=[0], comfort_type="covered"))
    objs.append(make_round_table("Relatives Table 3", 245, 415, seat_count=8, accessible_indices=[0, 4], comfort_type="covered"))
    objs.append(make_lounge_sofa("Lawn Sofa A", 675, 185, seat_count=4, comfort_type="outdoor_exposed"))
    objs.append(make_lounge_sofa("Lawn Sofa B", 675, 315, seat_count=4, comfort_type="outdoor_exposed"))
    objs.append(make_fixture("buffet", "Chaat & Dinner Counter", 42, 230, 56, 260, "covered"))
    return objs
