"""Everything that decides where people sit, for one event, and the proposals the planner makes from it.

For the organizer only: the list can say who must be kept apart.
"""
from __future__ import annotations

from typing import List, Optional

from fastapi import APIRouter, Depends

from .. import ids, registry, workflow
from ..access import event_or_404, my_wedding, stop
from ..db import Conflict
from ..models import Constraint, ConstraintChange, ConstraintList, ConstraintReview, Event, Layout, OptimizationResult, ProposalAnswer, Wedding
from ..repo import repo
from ..solver.constraints import review
from ..solver.rules import guests_to_seat
from .seating import room_of

router = APIRouter(prefix="/api", tags=["requirements"])


def _review(event: Event, cons: List[Constraint]) -> ConstraintReview:
    return review(cons, room_of(event), guests_to_seat(repo.list_guests(event.weddingId), event))


@router.get("/events/{event_id}/constraints")
def list_constraints(event_id: str, _: Wedding = Depends(my_wedding)) -> ConstraintList:
    event = event_or_404(event_id)
    cons = registry.sync(event)
    return ConstraintList(constraints=cons, review=_review(event, cons))


@router.post("/events/{event_id}/constraints/validate")
def validate_constraints(event_id: str, _: Wedding = Depends(my_wedding)) -> ConstraintReview:
    """Can everything mandatory be kept together? Says what stands in the way. Changes nothing."""
    event = event_or_404(event_id)
    return _review(event, registry.sync(event))


@router.patch("/events/{event_id}/constraints/{constraint_id}")
def change_constraint(event_id: str, constraint_id: str, body: ConstraintChange, _: Wedding = Depends(my_wedding)) -> Constraint:
    """How important it is, whether it counts, or that the organizer has looked at it."""
    if ids.event_of(constraint_id) != event_id:
        raise stop(404, "That requirement no longer exists.", "NOT_FOUND")
    return registry.change(event_or_404(event_id), constraint_id, body)


# ── Proposals: nothing changes until the organizer says yes ───────────────────
@router.get("/events/{event_id}/proposal")
def get_proposal(event_id: str, _: Wedding = Depends(my_wedding)) -> Optional[OptimizationResult]:
    """The plan that waits for an answer, if there is one."""
    result = repo.latest_result(event_id)
    return result if result and result.preview and not result.applied and not result.dismissed else None


@router.post("/events/{event_id}/proposal/apply")
def apply_proposal(event_id: str, body: ProposalAnswer, wedding: Wedding = Depends(my_wedding)) -> Layout:
    """Uses the proposed seats. Asking twice gives the same answer and changes nothing the second time."""
    event, result = event_or_404(event_id), repo.latest_result(event_id)
    if not result or result.resultId != body.resultId or result.dismissed:
        raise stop(409, "This proposal has been replaced by a newer one. Please look at that one.", "STALE")
    room = room_of(event)
    if result.applied:
        return room
    if result.status not in ("OPTIMAL", "FEASIBLE"):
        raise stop(409, "This plan could not seat everyone, so it cannot be used. Your seats have not changed.", "NOT_READY")
    if workflow.breaks_a_rule(event, room, repo.list_guests(wedding.weddingId), result):
        raise stop(409, "The guest list or the rules changed since this proposal was made. Please make a new one. Your seats have not changed.", "STALE")
    try:
        room = repo.apply_plan(event_id, result, f"Seating plan for {result.assignedCount} guests")
    except Conflict:
        raise stop(409, "The room was changed since this proposal was made. Please make a new one. Your seats have not changed.", "STALE") from None
    repo.audit(wedding.weddingId, wedding.ownerId, f"seating proposal applied {event_id}")
    return room


@router.delete("/events/{event_id}/proposal")
def dismiss_proposal(event_id: str, _: Wedding = Depends(my_wedding)) -> dict:
    result = repo.latest_result(event_id)
    if result:
        repo.dismiss_result(event_id, result.resultId)
    return {"dismissed": True}
