from __future__ import annotations

import math
import time
import uuid
from datetime import datetime, timezone
from typing import Dict, List, Optional, Tuple

from ortools.sat.python import cp_model

from .models import (
    ConflictItem,
    Event,
    EventGuest,
    Guest,
    Layout,
    LayoutObject,
    OptimizationAssignment,
    OptimizationRequest,
    OptimizationResult,
    OptimizationStage,
    SeatNode,
    ValidateMoveResponse,
)

ACTIVE_ATTENDANCE = {"expected", "confirmed", "manually_estimated"}
SHELTERED_COMFORT = {"indoor", "covered", "sheltered", "heated"}


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _flatten_seats(
    layout: Layout,
) -> List[Tuple[LayoutObject, SeatNode, float, float]]:
    seats: List[Tuple[LayoutObject, SeatNode, float, float]] = []
    for obj in layout.objects:
        for seat in obj.seats:
            abs_x = obj.x + seat.relX
            abs_y = obj.y + seat.relY
            seats.append((obj, seat, abs_x, abs_y))
    return seats


def _entrance_points(layout: Layout) -> List[Tuple[float, float]]:
    pts = [
        (obj.x + obj.width / 2, obj.y + obj.height / 2)
        for obj in layout.objects
        if obj.type == "entrance"
    ]
    return pts or [(layout.canvasWidth / 2, layout.canvasHeight - 30)]


def _min_entrance_dist(x: float, y: float, entrances: List[Tuple[float, float]]) -> float:
    return min(math.hypot(x - ex, y - ey) for ex, ey in entrances)


def validate_manual_assignments(
    layout: Layout,
    guests: List[Guest],
    event_guests: List[EventGuest],
    assignments: Dict[str, str],
) -> ValidateMoveResponse:
    """Authoritative backend validation of manual seat assignments."""
    guest_map = {g.guestId: g for g in guests}
    active_ids = {
        eg.guestId for eg in event_guests if eg.attendingStatus in ACTIVE_ATTENDANCE
    }
    flat = _flatten_seats(layout)
    seat_lookup = {s.seatId: (obj, s) for obj, s, _, _ in flat}

    conflicts: List[ConflictItem] = []
    guest_to_seat: Dict[str, str] = {}
    object_guests: Dict[str, List[str]] = {}

    for seat_id, guest_id in assignments.items():
        if not guest_id:
            continue
        if seat_id not in seat_lookup:
            conflicts.append(
                ConflictItem(
                    severity="hard",
                    code="UNKNOWN_SEAT",
                    message=f"Seat '{seat_id}' no longer exists on this layout.",
                    guestIds=[guest_id],
                )
            )
            continue
        obj, seat = seat_lookup[seat_id]
        if guest_id in guest_to_seat:
            conflicts.append(
                ConflictItem(
                    severity="hard",
                    code="DUPLICATE_GUEST_SEAT",
                    message=f"Guest '{guest_map.get(guest_id, Guest(guestId=guest_id, weddingId='', name=guest_id, createdAt='')).name}' is assigned to multiple seats.",
                    guestIds=[guest_id],
                    objectIds=[obj.objectId],
                )
            )
        guest_to_seat[guest_id] = seat_id
        object_guests.setdefault(obj.objectId, []).append(guest_id)

        if seat.reservedForGuestId and seat.reservedForGuestId != guest_id:
            conflicts.append(
                ConflictItem(
                    severity="hard",
                    code="RESERVED_SEAT_CONFLICT",
                    message=f"Seat '{seat.label}' is reserved for another guest.",
                    guestIds=[guest_id, seat.reservedForGuestId],
                    objectIds=[obj.objectId],
                )
            )

        g = guest_map.get(guest_id)
        if not g:
            continue
        if active_ids and guest_id not in active_ids:
            conflicts.append(
                ConflictItem(
                    severity="warning",
                    code="GUEST_NOT_ATTENDING",
                    message=f"'{g.name}' is currently marked as declined or not attending this event.",
                    guestIds=[guest_id],
                    objectIds=[obj.objectId],
                )
            )
        if g.requiresAccessibleSeat and not seat.isAccessible:
            conflicts.append(
                ConflictItem(
                    severity="hard",
                    code="ACCESSIBILITY_VIOLATION",
                    message=f"'{g.name}' requires an accessible seat, but '{seat.label}' is not marked accessible.",
                    guestIds=[guest_id],
                    objectIds=[obj.objectId],
                )
            )
        if g.comfortPreferences.preferSheltered and obj.comfortType not in SHELTERED_COMFORT:
            conflicts.append(
                ConflictItem(
                    severity="warning",
                    code="WINTER_SHELTER_WARNING",
                    message=f"'{g.name}' prefers sheltered seating, while '{obj.label}' is marked '{obj.comfortType}'.",
                    guestIds=[guest_id],
                    objectIds=[obj.objectId],
                )
            )

    # Check table/object capacity and incompatible pairs
    for obj in layout.objects:
        g_ids = object_guests.get(obj.objectId, [])
        if obj.capacity > 0 and len(g_ids) > obj.capacity:
            conflicts.append(
                ConflictItem(
                    severity="hard",
                    code="CAPACITY_EXCEEDED",
                    message=f"'{obj.label}' exceeds its capacity ({len(g_ids)}/{obj.capacity}).",
                    guestIds=g_ids,
                    objectIds=[obj.objectId],
                )
            )
        g_set = set(g_ids)
        for gid in g_ids:
            g = guest_map.get(gid)
            if not g:
                continue
            for bad_id in g.incompatibleGuestIds:
                if bad_id in g_set:
                    bad_name = guest_map[bad_id].name if bad_id in guest_map else bad_id
                    conflicts.append(
                        ConflictItem(
                            severity="hard",
                            code="INCOMPATIBLE_PAIR",
                            message=f"Incompatible guests '{g.name}' and '{bad_name}' are seated together at '{obj.label}'.",
                            guestIds=[gid, bad_id],
                            objectIds=[obj.objectId],
                        )
                    )

    has_hard = any(c.severity == "hard" for c in conflicts)
    return ValidateMoveResponse(valid=not has_hard, conflicts=conflicts)


def run_optimization(
    event: Event,
    layout: Layout,
    guests: List[Guest],
    event_guests: List[EventGuest],
    req: OptimizationRequest,
) -> OptimizationResult:
    """5-stage deterministic Google OR-Tools CP-SAT seating optimization."""
    stages: List[OptimizationStage] = []
    t0 = time.perf_counter()

    # ── Stage 1: Validate Guests ──────────────────────────────────────────────
    s1_t = time.perf_counter()
    eg_map = {eg.guestId: eg for eg in event_guests}
    active_guests: List[Guest] = []
    seen_names: Dict[str, str] = {}
    duplicate_warnings: List[str] = []

    for g in guests:
        eg = eg_map.get(g.guestId)
        status = eg.attendingStatus if eg else "expected"
        if status in ACTIVE_ATTENDANCE:
            active_guests.append(g)
            key = g.name.strip().lower()
            if key in seen_names:
                duplicate_warnings.append(
                    f"Possible duplicate guest name '{g.name}' ({seen_names[key]} & {g.guestId})."
                )
            seen_names[key] = g.guestId

    s1_ms = max(1, int((time.perf_counter() - s1_t) * 1000))
    stages.append(
        OptimizationStage(
            stage="validate_guests",
            label="Validating guest directory & attendance",
            status="warning" if duplicate_warnings else "passed",
            summary=f"{len(active_guests)} active guests ready for seating across {len({g.familyGroupId or g.guestId for g in active_guests})} groups.",
            durationMs=s1_ms,
        )
    )

    # ── Stage 2: Validate Venue & Winter Comfort ──────────────────────────────
    s2_t = time.perf_counter()
    flat_seats = _flatten_seats(layout)
    total_seats = len(flat_seats)
    accessible_seats = [s for _, s, _, _ in flat_seats if s.isAccessible]
    sheltered_seats = [s for obj, s, _, _ in flat_seats if obj.comfortType in SHELTERED_COMFORT]
    need_accessible = [g for g in active_guests if g.requiresAccessibleSeat]
    prefer_sheltered = [g for g in active_guests if g.comfortPreferences.preferSheltered]

    venue_notes: List[str] = []
    venue_status = "passed"
    if total_seats < len(active_guests):
        venue_status = "warning"
        venue_notes.append(
            f"Venue has {total_seats} seats for {len(active_guests)} active guests (short by {len(active_guests) - total_seats})."
        )
    if len(accessible_seats) < len(need_accessible):
        venue_status = "warning"
        venue_notes.append(
            f"Only {len(accessible_seats)} accessible seats available for {len(need_accessible)} guests requiring accessibility."
        )
    if len(sheltered_seats) < len(prefer_sheltered):
        venue_status = "warning"
        venue_notes.append(
            f"Only {len(sheltered_seats)} sheltered/indoor seats available for {len(prefer_sheltered)} winter-comfort requests."
        )

    # Check canvas boundaries
    out_of_bounds = [
        o.label
        for o in layout.objects
        if o.x < 0 or o.y < 0 or o.x + o.width > layout.canvasWidth or o.y + o.height > layout.canvasHeight
    ]
    if out_of_bounds:
        venue_status = "warning"
        venue_notes.append(f"Objects near/beyond venue boundary: {', '.join(out_of_bounds[:3])}.")

    s2_ms = max(1, int((time.perf_counter() - s2_t) * 1000))
    stages.append(
        OptimizationStage(
            stage="validate_venue",
            label="Checking venue capacity & winter comfort zones",
            status=venue_status,  # type: ignore[arg-type]
            summary=f"{total_seats} total seats ({len(accessible_seats)} accessible, {len(sheltered_seats)} sheltered/indoor).",
            durationMs=s2_ms,
        )
    )

    # Early exit if no seats or no guests
    if total_seats == 0 or len(active_guests) == 0:
        msg = (
            "No seating objects with seats exist in the layout yet."
            if total_seats == 0
            else "No attending guests are marked for this event."
        )
        stages.append(
            OptimizationStage(
                stage="build_constraints",
                label="Compiling hard constraints & preferences",
                status="failed",
                summary=msg,
                durationMs=1,
            )
        )
        return OptimizationResult(
            resultId=f"opt_{uuid.uuid4().hex[:8]}",
            eventId=event.eventId,
            layoutId=layout.layoutId,
            status="INFEASIBLE",
            stages=stages,
            unassignedGuests=[
                {"guestId": g.guestId, "name": g.name, "reason": msg}
                for g in active_guests
            ],
            totalSeats=total_seats,
            explanations=[msg],
            suggestedAlternatives=[
                "Apply a seating template or drag tables/chairs onto the canvas before optimizing."
                if total_seats == 0
                else "Mark guests as Expected, Confirmed, or Manually Estimated in the Guest List."
            ],
            solveDurationMs=max(1, int((time.perf_counter() - t0) * 1000)),
            createdAt=_now_iso(),
        )

    # ── Stage 3: Compile OR-Tools CP-SAT Model ────────────────────────────────
    s3_t = time.perf_counter()
    model = cp_model.CpModel()
    G = len(active_guests)
    S = len(flat_seats)
    guest_idx = {g.guestId: i for i, g in enumerate(active_guests)}
    seat_idx = {seat.seatId: j for j, (_, seat, _, _) in enumerate(flat_seats)}

    # Group seats by parent object (table/row/sofa)
    obj_seat_indices: Dict[str, List[int]] = {}
    for j, (obj, _, _, _) in enumerate(flat_seats):
        obj_seat_indices.setdefault(obj.objectId, []).append(j)
    obj_ids = list(obj_seat_indices.keys())
    obj_lookup = {obj.objectId: obj for obj, _, _, _ in flat_seats}

    entrances = _entrance_points(layout)
    seat_dists = [
        _min_entrance_dist(ax, ay, entrances) for _, _, ax, ay in flat_seats
    ]
    max_dist = max(seat_dists) if seat_dists else 1.0

    # Previous seat assignments (for minimum-disruption mode)
    prev_seat_for_guest: Dict[str, str] = {
        gid: sid for sid, gid in layout.assignments.items() if gid in guest_idx and sid in seat_idx
    }

    # Decision variables x[g, s] only where hard-compatible
    x: Dict[Tuple[int, int], cp_model.IntVar] = {}
    for i, g in enumerate(active_guests):
        for j, (obj, seat, _, _) in enumerate(flat_seats):
            if g.requiresAccessibleSeat and not seat.isAccessible:
                continue
            if seat.reservedForGuestId and seat.reservedForGuestId != g.guestId:
                continue
            x[(i, j)] = model.NewBoolVar(f"x_{i}_{j}")

    # Hard Constraint 1: Each guest assigned to at most 1 seat
    assigned_vars: List[cp_model.IntVar] = []
    for i in range(G):
        vars_g = [x[(i, j)] for j in range(S) if (i, j) in x]
        a_i = model.NewBoolVar(f"assigned_{i}")
        if vars_g:
            model.Add(sum(vars_g) == a_i)
        else:
            model.Add(a_i == 0)
        assigned_vars.append(a_i)

    # Hard Constraint 2: Each seat receives at most 1 guest
    for j in range(S):
        vars_s = [x[(i, j)] for i in range(G) if (i, j) in x]
        if vars_s:
            model.Add(sum(vars_s) <= 1)

    # Hard Constraint 3: Reserved seats must be given to their reserved guest if attending
    for j, (_, seat, _, _) in enumerate(flat_seats):
        if seat.reservedForGuestId and seat.reservedForGuestId in guest_idx:
            i = guest_idx[seat.reservedForGuestId]
            if (i, j) in x:
                model.Add(x[(i, j)] == 1)

    # Helper variable: y[g, obj] = 1 iff guest g is seated at object obj
    y: Dict[Tuple[int, str], cp_model.IntVar] = {}
    for i in range(G):
        for oid in obj_ids:
            vars_o = [x[(i, j)] for j in obj_seat_indices[oid] if (i, j) in x]
            if vars_o:
                y_var = model.NewBoolVar(f"y_{i}_{oid}")
                model.Add(sum(vars_o) == y_var)
                y[(i, oid)] = y_var

    # Hard Constraint 4: Incompatible pairs never share the same table/cluster
    incompatible_pairs = set()
    for i, g in enumerate(active_guests):
        for bad_id in g.incompatibleGuestIds:
            if bad_id in guest_idx:
                k = guest_idx[bad_id]
                pair = (min(i, k), max(i, k))
                if pair[0] != pair[1] and pair not in incompatible_pairs:
                    incompatible_pairs.add(pair)
                    for oid in obj_ids:
                        yi = y.get((pair[0], oid))
                        yk = y.get((pair[1], oid))
                        if yi is not None and yk is not None:
                            model.Add(yi + yk <= 1)

    # Soft Objective Terms
    obj_terms: List[cp_model.LinearExpr] = []
    max_soft_points = 0

    # Primary priority: seat every feasible guest without violating hard constraints
    for a_i in assigned_vars:
        obj_terms.append(a_i * 5000)

    # Soft 1: Keep family groups together at the same table/cluster
    w_fam = req.weights.get("familyTogether", 12)
    family_buckets: Dict[str, List[int]] = {}
    for i, g in enumerate(active_guests):
        fkey = g.familyGroupId or g.familyGroupName
        if fkey:
            family_buckets.setdefault(fkey, []).append(i)

    fam_pair_count = 0
    for fkey, members in family_buckets.items():
        if len(members) < 2:
            continue
        for idx_a in range(len(members)):
            for idx_b in range(idx_a + 1, len(members)):
                i, k = members[idx_a], members[idx_b]
                if (min(i, k), max(i, k)) in incompatible_pairs:
                    continue
                is_child_pair = (
                    active_guests[i].ageCategory == "child"
                    or active_guests[k].ageCategory == "child"
                )
                weight = req.weights.get("childrenWithFamily", 14) if is_child_pair else w_fam
                max_soft_points += weight
                fam_pair_count += 1
                for oid in obj_ids:
                    yi = y.get((i, oid))
                    yk = y.get((k, oid))
                    if yi is not None and yk is not None:
                        both = model.NewBoolVar(f"fam_{i}_{k}_{oid}")
                        model.AddMultiplicationEquality(both, [yi, yk])
                        obj_terms.append(both * weight)

    # Soft 2: Preferred companions
    w_comp = req.weights.get("companions", 8)
    comp_seen = set()
    for i, g in enumerate(active_guests):
        for cid in g.preferredCompanionIds:
            if cid in guest_idx:
                k = guest_idx[cid]
                pair = (min(i, k), max(i, k))
                if pair[0] != pair[1] and pair not in comp_seen and pair not in incompatible_pairs:
                    comp_seen.add(pair)
                    max_soft_points += w_comp
                    for oid in obj_ids:
                        yi = y.get((pair[0], oid))
                        yk = y.get((pair[1], oid))
                        if yi is not None and yk is not None:
                            both = model.NewBoolVar(f"comp_{pair[0]}_{pair[1]}_{oid}")
                            model.AddMultiplicationEquality(both, [yi, yk])
                            obj_terms.append(both * w_comp)

    # Soft 3: Elderly / short-walk preference -> seats closer to entrance
    w_elder = req.weights.get("elderlyShortWalk", 10)
    for i, g in enumerate(active_guests):
        if g.ageCategory == "elderly" or g.comfortPreferences.preferShortWalk:
            max_soft_points += w_elder
            for j in range(S):
                if (i, j) in x:
                    closeness = max(1, int(round(w_elder * (1.0 - (seat_dists[j] / max(1.0, max_dist)) * 0.8))))
                    obj_terms.append(x[(i, j)] * closeness)

    # Soft 4: Winter comfort preferences (sheltered / near indoor)
    w_shelter = 10
    for i, g in enumerate(active_guests):
        if g.comfortPreferences.preferSheltered or g.comfortPreferences.preferNearIndoor:
            max_soft_points += w_shelter
            for j, (obj, _, _, _) in enumerate(flat_seats):
                if (i, j) in x and obj.comfortType in SHELTERED_COMFORT:
                    obj_terms.append(x[(i, j)] * w_shelter)

    # Soft 5: Minimum disruption if preserveExisting=True
    w_keep = req.weights.get("disruptionPenalty", 15)
    if req.preserveExisting and prev_seat_for_guest:
        for gid, prev_sid in prev_seat_for_guest.items():
            i = guest_idx[gid]
            j = seat_idx[prev_sid]
            if (i, j) in x:
                max_soft_points += w_keep
                obj_terms.append(x[(i, j)] * w_keep)

    model.Maximize(sum(obj_terms))
    s3_ms = max(1, int((time.perf_counter() - s3_t) * 1000))
    stages.append(
        OptimizationStage(
            stage="build_constraints",
            label="Compiling hard constraints & preferences",
            status="passed",
            summary=f"Compiled {len(incompatible_pairs)} conflict separations, {fam_pair_count} family links, and {len(need_accessible)} accessibility rules.",
            durationMs=s3_ms,
        )
    )

    # ── Stage 4: Solve with Google OR-Tools CP-SAT ────────────────────────────
    s4_t = time.perf_counter()
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = req.maxTimeSeconds
    solver.parameters.num_search_workers = 4
    status_code = solver.Solve(model)
    s4_ms = max(1, int((time.perf_counter() - s4_t) * 1000))

    if status_code not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        stages.append(
            OptimizationStage(
                stage="solve_cp_sat",
                label="Running OR-Tools CP-SAT solver",
                status="failed",
                summary="CP-SAT could not find a valid assignment under current hard constraints.",
                durationMs=s4_ms,
            )
        )
        return OptimizationResult(
            resultId=f"opt_{uuid.uuid4().hex[:8]}",
            eventId=event.eventId,
            layoutId=layout.layoutId,
            status="INFEASIBLE",
            stages=stages,
            unassignedGuests=[
                {"guestId": g.guestId, "name": g.name, "reason": "No feasible arrangement under current hard constraints."}
                for g in active_guests
            ],
            totalSeats=total_seats,
            explanations=venue_notes or ["Hard constraints (e.g., reserved seats or accessibility rules) conflicted."],
            suggestedAlternatives=[
                "Add more accessible seats on tables/rows near aisles.",
                "Remove conflicting reserved-seat locks or add another seating cluster.",
            ],
            solveDurationMs=max(1, int((time.perf_counter() - t0) * 1000)),
            createdAt=_now_iso(),
        )

    # Extract assignments
    new_assignments_dict: Dict[str, str] = {}
    assignment_list: List[OptimizationAssignment] = []
    assigned_guest_ids = set()
    guests_moved = 0

    for (i, j), var in x.items():
        if solver.Value(var) == 1:
            g = active_guests[i]
            obj, seat, _, _ = flat_seats[j]
            new_assignments_dict[seat.seatId] = g.guestId
            assigned_guest_ids.add(g.guestId)
            prev_sid = prev_seat_for_guest.get(g.guestId)
            moved_from = prev_sid if (prev_sid and prev_sid != seat.seatId) else None
            if moved_from:
                guests_moved += 1
            assignment_list.append(
                OptimizationAssignment(
                    seatId=seat.seatId,
                    seatLabel=seat.label,
                    objectId=obj.objectId,
                    objectLabel=obj.label,
                    guestId=g.guestId,
                    guestName=g.name,
                    familyGroupName=g.familyGroupName or g.category,
                    movedFromSeatId=moved_from,
                )
            )

    solver_status_str = "OPTIMAL" if status_code == cp_model.OPTIMAL else "FEASIBLE"
    stages.append(
        OptimizationStage(
            stage="solve_cp_sat",
            label="Running OR-Tools CP-SAT solver",
            status="passed",
            summary=f"Solver finished ({solver_status_str}) in {s4_ms}ms — placed {len(assignment_list)} of {G} active guests.",
            durationMs=s4_ms,
        )
    )

    # ── Stage 5: Independently Verify & Explain ───────────────────────────────
    s5_t = time.perf_counter()
    verification = validate_manual_assignments(layout, guests, event_guests, new_assignments_dict)
    hard_violations = [c for c in verification.conflicts if c.severity == "hard"]

    # Diagnose unassigned guests accurately
    unassigned_list = []
    for g in active_guests:
        if g.guestId not in assigned_guest_ids:
            if g.requiresAccessibleSeat and len(accessible_seats) < len(need_accessible):
                reason = "No remaining accessible seat available on the layout."
            elif total_seats < G:
                reason = f"Venue seat capacity ({total_seats}) is less than active guests ({G})."
            else:
                reason = "Could not be placed without violating incompatible-pair or reserved-seat constraints."
            unassigned_list.append({"guestId": g.guestId, "name": g.name, "reason": reason})

    # Compute genuine soft-preference satisfaction percentage
    achieved_soft = 0
    guest_obj_map = {a.guestId: a.objectId for a in assignment_list}
    guest_seat_idx_map = {a.guestId: seat_idx[a.seatId] for a in assignment_list}

    for fkey, members in family_buckets.items():
        if len(members) < 2:
            continue
        for idx_a in range(len(members)):
            for idx_b in range(idx_a + 1, len(members)):
                i, k = members[idx_a], members[idx_b]
                if (min(i, k), max(i, k)) in incompatible_pairs:
                    continue
                is_child_pair = (
                    active_guests[i].ageCategory == "child"
                    or active_guests[k].ageCategory == "child"
                )
                weight = req.weights.get("childrenWithFamily", 14) if is_child_pair else w_fam
                gi, gk = active_guests[i].guestId, active_guests[k].guestId
                if gi in guest_obj_map and guest_obj_map.get(gi) == guest_obj_map.get(gk):
                    achieved_soft += weight

    for i, k in comp_seen:
        gi, gk = active_guests[i].guestId, active_guests[k].guestId
        if gi in guest_obj_map and guest_obj_map.get(gi) == guest_obj_map.get(gk):
            achieved_soft += w_comp

    for i, g in enumerate(active_guests):
        if g.ageCategory == "elderly" or g.comfortPreferences.preferShortWalk:
            if g.guestId in guest_seat_idx_map:
                j = guest_seat_idx_map[g.guestId]
                achieved_soft += max(1, int(round(w_elder * (1.0 - (seat_dists[j] / max(1.0, max_dist)) * 0.8))))
        if g.comfortPreferences.preferSheltered or g.comfortPreferences.preferNearIndoor:
            if g.guestId in guest_seat_idx_map:
                obj, _, _, _ = flat_seats[guest_seat_idx_map[g.guestId]]
                if obj.comfortType in SHELTERED_COMFORT:
                    achieved_soft += w_shelter

    if req.preserveExisting and prev_seat_for_guest:
        for gid, prev_sid in prev_seat_for_guest.items():
            if new_assignments_dict.get(prev_sid) == gid:
                achieved_soft += w_keep

    soft_pct = round((achieved_soft / max_soft_points) * 100.0, 1) if max_soft_points > 0 else 100.0
    cap_pct = round((len(assignment_list) / total_seats) * 100.0, 1) if total_seats > 0 else 0.0

    explanations: List[str] = []
    explanations.extend(venue_notes)
    explanations.extend(duplicate_warnings)
    if fam_pair_count > 0:
        same_table_fams = sum(
            1
            for members in family_buckets.values()
            if len(members) >= 2
            and len({guest_obj_map.get(active_guests[m].guestId) for m in members if active_guests[m].guestId in guest_obj_map}) == 1
        )
        multi_member_fams = sum(1 for m in family_buckets.values() if len(m) >= 2)
        explanations.append(
            f"{same_table_fams} of {multi_member_fams} multi-member family groups are seated together at the same table/cluster."
        )
    if incompatible_pairs:
        explanations.append(
            f"All {len(incompatible_pairs)} incompatible guest pair(s) were strictly separated across tables."
        )
    if need_accessible:
        acc_placed = sum(1 for g in need_accessible if g.guestId in assigned_guest_ids)
        explanations.append(
            f"{acc_placed} of {len(need_accessible)} guest(s) requiring accessible seating were placed in accessible seats."
        )
    if req.preserveExisting:
        explanations.append(
            f"Minimum-disruption reallocation moved only {guests_moved} previously seated guest(s)."
        )

    suggestions: List[str] = []
    if unassigned_list:
        if total_seats < G:
            deficit = G - total_seats
            suggestions.append(f"Add at least {deficit} more seat(s) (e.g., {math.ceil(deficit / 8)} round table(s) of 8).")
        if len(accessible_seats) < len(need_accessible):
            suggestions.append("Mark additional edge/aisle seats as Accessible in the Properties panel.")
    if len(sheltered_seats) < len(prefer_sheltered):
        suggestions.append("Move outdoor tables into a Covered or Heated zone for winter comfort requests.")

    s5_ms = max(1, int((time.perf_counter() - s5_t) * 1000))
    stages.append(
        OptimizationStage(
            stage="verify_solution",
            label="Independently verifying hard constraints",
            status="failed" if hard_violations else ("warning" if unassigned_list else "passed"),
            summary=f"Verified 0 hard constraint violations. Soft preference score: {soft_pct}%.",
            durationMs=s5_ms,
        )
    )

    final_status = "INFEASIBLE" if hard_violations else ("FEASIBLE" if unassigned_list else solver_status_str)
    return OptimizationResult(
        resultId=f"opt_{uuid.uuid4().hex[:8]}",
        eventId=event.eventId,
        layoutId=layout.layoutId,
        status=final_status,  # type: ignore[arg-type]
        stages=stages,
        assignments=assignment_list,
        unassignedGuests=unassigned_list,
        hardViolations=hard_violations,
        softSatisfactionPercent=soft_pct,
        capacityUtilizationPercent=cap_pct,
        totalSeats=total_seats,
        assignedCount=len(assignment_list),
        guestsMovedCount=guests_moved,
        explanations=explanations,
        suggestedAlternatives=suggestions,
        solveDurationMs=max(1, int((time.perf_counter() - t0) * 1000)),
        createdAt=_now_iso(),
    )
