"""Making a seating plan, as four small steps: check, solve, verify, save.

On AWS each step is a state in Step Functions. On your own computer the same steps run in a
background thread. Only IDs travel between steps, never guest details.
"""
from __future__ import annotations

import json
import logging
import os
import threading
import time
from typing import Any, Dict, Optional

from . import ids
from .db import Conflict
from .models import Event, Job, OptimizationRequest
from .repo import repo
from .solver import rules
from .solver.engine import impossible, make_plan

log = logging.getLogger("planner")
LOCK_SECONDS = 180


class PlanStopped(Exception):
    """The plan cannot be finished, for a reason worth telling the organizer."""


def start(event: Event, req: OptimizationRequest) -> Optional[Job]:
    """None if a plan is already being made for this event."""
    job = Job(jobId=ids.new_id(event.eventId, "j"), eventId=event.eventId, request=req, createdAt=ids.now_iso(), startedAt=int(time.time()))
    if not repo.take_lock(event.eventId, job.jobId, LOCK_SECONDS):
        return None
    repo.save_job(job)
    arn = os.getenv("OPTIMIZATION_STATE_MACHINE_ARN")
    if arn:
        import boto3

        try:
            # The job ID is also the execution name, so a repeated request cannot start twice
            boto3.client("stepfunctions").start_execution(stateMachineArn=arn, name=job.jobId, input=json.dumps({"jobId": job.jobId}))
        except Exception:
            log.exception("could not start job %s", job.jobId)
            fail(job.jobId)
    elif os.getenv("RUN_JOBS_INLINE"):
        run(job.jobId)
    else:
        threading.Thread(target=run, args=(job.jobId,), daemon=True).start()
    return repo.get_job(job.jobId)


def run(job_id: str) -> None:
    """All steps in order, for local use."""
    try:
        if check(job_id)["ready"]:
            solve(job_id)
            finish(job_id)
    except Exception as err:
        log.exception("job %s failed", job_id)
        fail(job_id, str(err) if isinstance(err, PlanStopped) else None)


def _load(job_id: str) -> tuple:
    job = repo.get_job(job_id)
    event = repo.get_event(job.eventId) if job else None
    layout = repo.get_layout(job.eventId) if job else None
    if not job or not event or not layout:
        raise PlanStopped("This event was deleted while the plan was being made.")
    return job, event, layout, repo.list_guests(event.weddingId)


def check(job_id: str) -> Dict[str, Any]:
    job, event, layout, guests = _load(job_id)
    problems = rules.preflight(layout, guests, event)
    repo.save_job(job.model_copy(update={"status": "RUNNING", "step": "Checking guests and chairs", "layoutVersion": layout.version}))
    if problems:
        repo.save_result(job_id, impossible(event, layout, guests, job_id, problems))
        _done(job_id)
    return {"jobId": job_id, "ready": not problems}


def solve(job_id: str) -> Dict[str, Any]:
    job, event, layout, guests = _load(job_id)
    repo.save_job(job.model_copy(update={"step": f"Finding the best seats for {len(rules.guests_to_seat(guests, event))} guests"}))
    result = make_plan(event, layout, guests, job.request, job_id)
    log.info("job=%s status=%s guests=%d seated=%d ms=%d", job_id, result.status, result.totalGuests, result.assignedCount, result.solveDurationMs)
    repo.save_candidate(job_id, result)
    return {"jobId": job_id}


def finish(job_id: str) -> Dict[str, Any]:
    """Checks the plan again, against the guest list as it is now, and only then uses it."""
    job, event, layout, guests = _load(job_id)
    result = repo.get_candidate(job_id)
    if result is None:
        raise PlanStopped("The plan was lost. Please try again.")
    repo.save_job(job.model_copy(update={"step": "Double-checking every rule"}))
    if result.status in ("OPTIMAL", "FEASIBLE") and not job.request.previewOnly:
        chairs = {a.seatId: a.guestId for a in result.assignments}
        if any(c.severity == "hard" for c in rules.check(layout, guests, event, chairs)):
            raise PlanStopped("The guest list changed while the plan was being made. Please try again.")
        try:
            repo.update_layout(
                event.eventId, lambda cur: cur.model_copy(update={"assignments": chairs}),
                base_version=job.layoutVersion, note=f"Seating plan for {result.assignedCount} guests",
            )
        except Conflict:
            raise PlanStopped("The room was changed while the plan was being made. Please try again.") from None
        # A guest who was changed while the plan was being made is newer than this, so they stay on the list of changes
        repo.update_event(event.eventId, arrangedAt=job.createdAt, **({"status": "optimized"} if event.status == "draft" else {}))
    repo.save_result(job_id, result)
    _done(job_id)
    return {"jobId": job_id}


def _done(job_id: str) -> None:
    job = repo.get_job(job_id)
    if job:
        repo.save_job(job.model_copy(update={"status": "SUCCEEDED", "step": "Done"}))
        repo.release_lock(job.eventId, job_id)


def fail(job_id: str, reason: Optional[str] = None) -> Dict[str, Any]:
    job = repo.get_job(job_id)
    if job and job.status != "SUCCEEDED":
        repo.save_job(job.model_copy(update={"status": "FAILED", "step": "Stopped", "error": reason or "Something went wrong while making the plan. Please try again."}))
        repo.release_lock(job.eventId, job_id)
    return {"jobId": job_id}


def current(job_id: str) -> Optional[Job]:
    """The job, or a failure if it has been silent for longer than any plan can take."""
    job = repo.get_job(job_id)
    if job and job.status in ("QUEUED", "RUNNING") and time.time() - job.startedAt > LOCK_SECONDS:
        fail(job_id, "The plan took too long. Please try again.")
        job = repo.get_job(job_id)
    return job


# ── AWS Lambda entry point for Step Functions ─────────────────────────────────
def step_handler(event: Dict[str, Any], _context: Any) -> Dict[str, Any]:
    job_id, step = event["jobId"], event["step"]
    if step == "fail":
        text = str((event.get("error") or {}).get("Cause", ""))
        try:
            detail = json.loads(text)
        except ValueError:
            detail = {}
        return fail(job_id, detail.get("errorMessage") if detail.get("errorType") == "PlanStopped" else None)
    return {"check": check, "solve": solve, "finish": finish}[step](job_id)
