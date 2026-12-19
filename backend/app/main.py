from __future__ import annotations

import os
import uuid
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from fastapi import Cookie, Depends, FastAPI, Header, HTTPException, Response
from fastapi.middleware.cors import CORSMiddleware
from mangum import Mangum

from . import auth
from .models import (
    ApplyTemplateRequest,
    AttendanceBulkUpdate,
    AuthForgotPasswordRequest,
    AuthLoginRequest,
    AuthRegisterRequest,
    AuthResendOtpRequest,
    AuthResetPasswordRequest,
    AuthSessionResponse,
    AuthVerifyEmailRequest,
    Event,
    EventCreate,
    EventDuplicateRequest,
    EventGuest,
    EventUpdate,
    GoogleCallbackRequest,
    Guest,
    GuestBulkCreate,
    GuestCreate,
    GuestUpdate,
    Layout,
    LayoutUpdate,
    LayoutVersion,
    OptimizationRequest,
    OptimizationResult,
    ParkingAnalysis,
    ParkingConfig,
    ParkingConfigUpdate,
    RsvpSubmit,
    UserPublic,
    ValidateMoveRequest,
    ValidateMoveResponse,
    Venue,
    VenueCreate,
    VenueUpdate,
    Wedding,
    WeddingCreate,
    WeddingUpdate,
)
from .optimizer import run_optimization, validate_manual_assignments
from .parking import analyze_parking
from .sample_seed import create_sample_celebration
from .storage import store
from .templates import generate_template_objects


def _now() -> str:
    return datetime.now(timezone.utc).isoformat()


def _uid(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"


app = FastAPI(title="VivahSthan API", version="1.0.0")

frontend_origin = os.getenv("FRONTEND_URL", "http://localhost:5188").rstrip("/")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_origin, "http://localhost:5188", "http://localhost:5173"],
    allow_origin_regex=r"https?://(localhost|127\.0\.0\.1)(:\d+)?|https://.*\.amplifyapp\.com|https://.*\.vercel\.app",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def _assert_wedding_access(wedding_id: str, user: UserPublic) -> Wedding:
    w = store.get_wedding(wedding_id)
    if not w:
        raise HTTPException(status_code=404, detail="Celebration not found")
    if w.ownerUserId and w.ownerUserId != user.userId:
        raise HTTPException(status_code=403, detail="You do not have access to this celebration.")
    return w


def _assert_event_access(event_id: str, user: UserPublic) -> Event:
    ev = store.get_event(event_id)
    if not ev:
        raise HTTPException(status_code=404, detail="Event not found")
    _assert_wedding_access(ev.weddingId, user)
    return ev


def _assert_guest_access(guest_id: str, user: UserPublic) -> Guest:
    g = store.get_guest(guest_id)
    if not g:
        raise HTTPException(status_code=404, detail="Guest not found")
    _assert_wedding_access(g.weddingId, user)
    return g


def _assert_venue_access(venue_id: str, user: UserPublic) -> Venue:
    v = store.get_venue(venue_id)
    if not v:
        raise HTTPException(status_code=404, detail="Venue not found")
    _assert_wedding_access(v.weddingId, user)
    return v


@app.get("/api/health")
def health() -> Dict[str, Any]:
    import ortools

    return {
        "status": "ok",
        "service": "VivahSthan API",
        "storageBackend": store.backend,
        "ortoolsVersion": ortools.__version__,
        "awsRegion": os.getenv("AWS_REGION", "local-dev"),
        "stepFunctionsArnConfigured": bool(os.getenv("OPTIMIZATION_STATE_MACHINE_ARN")),
        "authProviders": auth.get_provider_status(),
    }


# ── Authentication ────────────────────────────────────────────────────────────
@app.get("/api/auth/providers")
def auth_providers() -> Dict[str, Any]:
    return auth.get_provider_status()


@app.get("/api/auth/me")
def auth_me(
    authorization: Optional[str] = Header(default=None),
    vs_session: Optional[str] = Cookie(default=None),
) -> Dict[str, Any]:
    _, raw_user = auth.get_optional_session_and_user(authorization, vs_session)
    if not raw_user:
        raise HTTPException(status_code=401, detail="Not authenticated.")
    return {"user": auth.to_public_user(raw_user).model_dump()}


@app.post("/api/auth/register", response_model=AuthSessionResponse)
def auth_register(
    payload: AuthRegisterRequest, response: Response
) -> AuthSessionResponse:
    email = auth.normalize_email(payload.email)
    full_name = payload.fullName.strip()
    if len(full_name) < 2:
        raise HTTPException(status_code=422, detail="Enter your full name.")
    auth.validate_strong_password(payload.password, payload.confirmPassword)

    existing = auth.find_user_by_email(email)
    if existing and existing.get("isVerified"):
        raise HTTPException(
            status_code=409,
            detail="An account with this email already exists. Please sign in instead.",
        )

    pw_hash = auth.hash_password(payload.password)
    now = _now()
    if existing:
        existing["fullName"] = full_name
        existing["passwordHash"] = pw_hash
        existing["isVerified"] = True
        existing["updatedAt"] = now
        if "password" not in existing.get("authProviders", []):
            existing.setdefault("authProviders", []).append("password")
        store.put_item("users", existing["userId"], existing)
        user_record = existing
    else:
        uid = _uid("usr")
        user_record = {
            "userId": uid,
            "fullName": full_name,
            "email": email,
            "passwordHash": pw_hash,
            "isVerified": True,
            "authProviders": ["password"],
            "createdAt": now,
            "updatedAt": now,
        }
        store.put_item("users", uid, user_record)

    token, expires_at = auth.create_session(
        user_record, remember_me=True, response=response
    )
    return AuthSessionResponse(
        user=auth.to_public_user(user_record), token=token, expiresAt=expires_at
    )


@app.post("/api/auth/verify-email", response_model=AuthSessionResponse)
def auth_verify_email(
    payload: AuthVerifyEmailRequest, response: Response
) -> AuthSessionResponse:
    email = auth.normalize_email(payload.email)
    user = auth.find_user_by_email(email)
    if not user:
        raise HTTPException(status_code=404, detail="Account not found.")
    auth.verify_and_consume_otp(email, "verify_email", payload.otp)
    user["isVerified"] = True
    user["updatedAt"] = _now()
    store.put_item("users", user["userId"], user)
    token, expires_at = auth.create_session(user, remember_me=False, response=response)
    return AuthSessionResponse(
        user=auth.to_public_user(user), token=token, expiresAt=expires_at
    )


@app.post("/api/auth/resend-otp")
def auth_resend_otp(payload: AuthResendOtpRequest) -> Dict[str, Any]:
    email = auth.normalize_email(payload.email)
    user = auth.find_user_by_email(email)
    if payload.purpose == "verify_email":
        if not user:
            raise HTTPException(status_code=404, detail="Account not found.")
        if user.get("isVerified"):
            raise HTTPException(status_code=400, detail="This email is already verified.")
        return auth.issue_and_send_otp(email, "verify_email", user["fullName"])

    # Password reset
    if not user:
        status = auth.get_provider_status()
        if not status["emailOtpConfigured"]:
            raise HTTPException(
                status_code=503,
                detail="Email OTP delivery is not configured on the backend.",
            )
        return {"sent": True, "expiresInSeconds": 600, "resendCooldownSeconds": 60}
    return auth.issue_and_send_otp(email, "reset_password", user["fullName"])


@app.post("/api/auth/login", response_model=AuthSessionResponse)
def auth_login(payload: AuthLoginRequest, response: Response) -> AuthSessionResponse:
    email = auth.normalize_email(payload.email)
    user = auth.find_user_by_email(email)
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    if not user.get("passwordHash"):
        raise HTTPException(
            status_code=400,
            detail="This account uses Google Sign-In. Use Continue with Google or reset your password.",
        )
    if not auth.verify_password(payload.password, user.get("passwordHash")):
        raise HTTPException(status_code=401, detail="Invalid email or password.")
    if not user.get("isVerified"):
        raise HTTPException(
            status_code=403,
            detail={"code": "EMAIL_NOT_VERIFIED", "message": "Verify your email address before signing in."},
        )
    token, expires_at = auth.create_session(
        user, remember_me=payload.rememberMe, response=response
    )
    return AuthSessionResponse(
        user=auth.to_public_user(user), token=token, expiresAt=expires_at
    )


@app.post("/api/auth/logout")
def auth_logout(
    response: Response,
    authorization: Optional[str] = Header(default=None),
    vs_session: Optional[str] = Cookie(default=None),
) -> Dict[str, bool]:
    auth.revoke_current_session(response, authorization, vs_session)
    return {"loggedOut": True}


@app.post("/api/auth/forgot-password")
def auth_forgot_password(payload: AuthForgotPasswordRequest) -> Dict[str, Any]:
    email = auth.normalize_email(payload.email)
    user = auth.find_user_by_email(email)
    if not user:
        status = auth.get_provider_status()
        if not status["emailOtpConfigured"]:
            raise HTTPException(
                status_code=503,
                detail="Email delivery service is not configured on the backend.",
            )
        return {"sent": True, "expiresInSeconds": 600, "resendCooldownSeconds": 60}
    return auth.issue_and_send_otp(email, "reset_password", user["fullName"])


@app.post("/api/auth/reset-password")
def auth_reset_password(payload: AuthResetPasswordRequest) -> Dict[str, bool]:
    email = auth.normalize_email(payload.email)
    auth.validate_strong_password(payload.newPassword, payload.confirmPassword)
    user = auth.find_user_by_email(email)
    if not user:
        raise HTTPException(status_code=404, detail="Account not found.")
    auth.verify_and_consume_otp(email, "reset_password", payload.otp)

    user["passwordHash"] = auth.hash_password(payload.newPassword)
    user["isVerified"] = True
    if "password" not in user.get("authProviders", []):
        user.setdefault("authProviders", []).append("password")
    user["updatedAt"] = _now()
    store.put_item("users", user["userId"], user)

    # Revoke active sessions for this user
    for s in store.list_collection("sessions"):
        if s.get("userId") == user["userId"]:
            store.delete_item("sessions", s["sessionId"])
    return {"reset": True}


@app.get("/api/auth/google/start")
def auth_google_start(redirectUri: Optional[str] = None) -> Dict[str, str]:
    return {"authUrl": auth.build_google_auth_url(redirectUri)}


@app.post("/api/auth/google/callback", response_model=AuthSessionResponse)
def auth_google_callback(
    payload: GoogleCallbackRequest, response: Response
) -> AuthSessionResponse:
    user = auth.exchange_google_code(payload.code, payload.state)
    token, expires_at = auth.create_session(
        user, remember_me=payload.rememberMe, response=response
    )
    return AuthSessionResponse(
        user=auth.to_public_user(user), token=token, expiresAt=expires_at
    )


# ── Weddings (Protected) ──────────────────────────────────────────────────────
@app.get("/api/weddings", response_model=List[Wedding])
def list_weddings(
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[Wedding]:
    return [
        w
        for w in store.list_weddings()
        if w.ownerUserId == user.userId
    ]


@app.post("/api/weddings", response_model=Wedding)
def create_wedding(
    payload: WeddingCreate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Wedding:
    now = _now()
    w = Wedding(
        weddingId=_uid("wed"),
        ownerUserId=user.userId,
        createdAt=now,
        updatedAt=now,
        **payload.model_dump(),
    )
    return store.save_wedding(w)


@app.post("/api/weddings/sample", response_model=Wedding)
def seed_sample_wedding(
    user: UserPublic = Depends(auth.require_verified_user),
) -> Wedding:
    return create_sample_celebration(store, owner_user_id=user.userId)


@app.get("/api/weddings/{wedding_id}", response_model=Wedding)
def get_wedding(
    wedding_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Wedding:
    return _assert_wedding_access(wedding_id, user)


@app.patch("/api/weddings/{wedding_id}", response_model=Wedding)
def update_wedding(
    wedding_id: str,
    payload: WeddingUpdate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Wedding:
    w = _assert_wedding_access(wedding_id, user)
    updated = w.model_copy(
        update={**payload.model_dump(exclude_none=True), "updatedAt": _now()}
    )
    return store.save_wedding(updated)


@app.get("/api/weddings/{wedding_id}/overview")
def get_wedding_overview(
    wedding_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Dict[str, Any]:
    w = _assert_wedding_access(wedding_id, user)
    events = store.list_events(wedding_id)
    guests = store.list_guests(wedding_id)
    venues = store.list_venues(wedding_id)

    event_summaries = []
    pending_items: List[str] = []
    if not events:
        pending_items.append("Add your first celebration event (e.g., Mehendi, Ceremony, Reception).")
    if not venues:
        pending_items.append("Configure at least one physical venue with dimensions and parking capacity.")
    if not guests:
        pending_items.append("Add guests to the shared celebration directory.")

    for ev in events:
        lay = store.get_layout_by_event(ev.eventId)
        opt = store.get_latest_optimization(ev.eventId)
        egs = store.list_event_guests(ev.eventId)
        total_seats = sum(len(o.seats) for o in lay.objects) if lay else 0
        assigned = len(lay.assignments) if lay else 0
        if not ev.venueId:
            pending_items.append(f"Assign a venue to '{ev.name}'.")
        if total_seats == 0:
            pending_items.append(f"Design seating layout for '{ev.name}'.")
        event_summaries.append(
            {
                "event": ev.model_dump(),
                "totalSeats": total_seats,
                "assignedSeats": assigned,
                "attendingCount": sum(
                    1
                    for eg in egs
                    if eg.attendingStatus in ("expected", "confirmed", "manually_estimated")
                ),
                "hasOptimization": opt is not None,
                "optimizationStatus": opt.status if opt else None,
            }
        )

    return {
        "wedding": w.model_dump(),
        "totalEvents": len(events),
        "totalGuests": len(guests),
        "totalVenues": len(venues),
        "events": event_summaries,
        "venues": [v.model_dump() for v in venues],
        "pendingSetup": pending_items[:6],
    }


# ── Events (Protected) ────────────────────────────────────────────────────────
@app.get("/api/weddings/{wedding_id}/events", response_model=List[Event])
def list_events(
    wedding_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[Event]:
    _assert_wedding_access(wedding_id, user)
    return store.list_events(wedding_id)


@app.post("/api/weddings/{wedding_id}/events", response_model=Event)
def create_event(
    wedding_id: str,
    payload: EventCreate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Event:
    _assert_wedding_access(wedding_id, user)
    now = _now()
    ev_id = _uid("evt")
    lay = Layout(
        layoutId=_uid("lay"),
        eventId=ev_id,
        weddingId=wedding_id,
        venueId=payload.venueId,
        objects=[],
        assignments={},
        version=1,
        updatedAt=now,
    )
    store.save_layout(lay)
    ev = Event(
        eventId=ev_id,
        weddingId=wedding_id,
        activeLayoutId=lay.layoutId,
        createdAt=now,
        updatedAt=now,
        **payload.model_dump(),
    )
    store.save_event(ev)

    for g in store.list_guests(wedding_id):
        store.save_event_guest(
            EventGuest(
                eventId=ev_id,
                guestId=g.guestId,
                attendingStatus="expected",
                rsvpToken=_uid("rsvp"),
                updatedAt=now,
            )
        )
    return ev


@app.patch("/api/events/{event_id}", response_model=Event)
def update_event(
    event_id: str,
    payload: EventUpdate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Event:
    ev = _assert_event_access(event_id, user)
    updated = ev.model_copy(
        update={**payload.model_dump(exclude_none=True), "updatedAt": _now()}
    )
    store.save_event(updated)
    if payload.venueId is not None:
        lay = store.get_layout_by_event(event_id)
        if lay:
            lay.venueId = payload.venueId
            store.save_layout(lay)
    return updated


@app.post("/api/events/{event_id}/duplicate", response_model=Event)
def duplicate_event(
    event_id: str,
    payload: EventDuplicateRequest,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Event:
    src = _assert_event_access(event_id, user)
    now = _now()
    new_ev_id = _uid("evt")
    src_lay = store.get_layout_by_event(event_id)
    new_lay_id = _uid("lay")

    if src_lay and payload.copyLayout:
        cloned = src_lay.model_copy(
            update={
                "layoutId": new_lay_id,
                "eventId": new_ev_id,
                "assignments": {},
                "version": 1,
                "updatedAt": now,
            }
        )
    else:
        cloned = Layout(
            layoutId=new_lay_id,
            eventId=new_ev_id,
            weddingId=src.weddingId,
            venueId=src.venueId,
            objects=[],
            assignments={},
            version=1,
            updatedAt=now,
        )
    store.save_layout(cloned)

    dup = src.model_copy(
        update={
            "eventId": new_ev_id,
            "name": payload.newName or f"{src.name} (Copy)",
            "date": payload.date or src.date,
            "startTime": payload.startTime or src.startTime,
            "endTime": payload.endTime or src.endTime,
            "activeLayoutId": new_lay_id,
            "status": "draft",
            "createdAt": now,
            "updatedAt": now,
        }
    )
    store.save_event(dup)

    if payload.copyGuestList:
        for eg in store.list_event_guests(event_id):
            store.save_event_guest(
                eg.model_copy(
                    update={"eventId": new_ev_id, "rsvpToken": _uid("rsvp"), "updatedAt": now}
                )
            )
    return dup


@app.delete("/api/events/{event_id}")
def delete_event(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Dict[str, bool]:
    _assert_event_access(event_id, user)
    store.delete_event(event_id)
    return {"deleted": True}


# ── Guests & Attendance (Protected) ───────────────────────────────────────────
@app.get("/api/weddings/{wedding_id}/guests", response_model=List[Guest])
def list_guests(
    wedding_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[Guest]:
    _assert_wedding_access(wedding_id, user)
    return store.list_guests(wedding_id)


@app.post("/api/weddings/{wedding_id}/guests", response_model=Guest)
def create_guest(
    wedding_id: str,
    payload: GuestCreate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Guest:
    _assert_wedding_access(wedding_id, user)
    now = _now()
    g = Guest(guestId=_uid("gst"), weddingId=wedding_id, createdAt=now, **payload.model_dump())
    store.save_guest(g)
    for ev in store.list_events(wedding_id):
        store.save_event_guest(
            EventGuest(
                eventId=ev.eventId,
                guestId=g.guestId,
                attendingStatus="expected",
                rsvpToken=_uid("rsvp"),
                updatedAt=now,
            )
        )
    return g


@app.post("/api/weddings/{wedding_id}/guests/bulk", response_model=List[Guest])
def bulk_create_guests(
    wedding_id: str,
    payload: GuestBulkCreate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[Guest]:
    _assert_wedding_access(wedding_id, user)
    now = _now()
    events = store.list_events(wedding_id)
    created: List[Guest] = []
    for item in payload.guests:
        g = Guest(guestId=_uid("gst"), weddingId=wedding_id, createdAt=now, **item.model_dump())
        store.save_guest(g)
        created.append(g)
        for ev in events:
            store.save_event_guest(
                EventGuest(
                    eventId=ev.eventId,
                    guestId=g.guestId,
                    attendingStatus="expected",
                    rsvpToken=_uid("rsvp"),
                    updatedAt=now,
                )
            )
    return created


@app.patch("/api/guests/{guest_id}", response_model=Guest)
def update_guest(
    guest_id: str,
    payload: GuestUpdate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Guest:
    g = _assert_guest_access(guest_id, user)
    updated = g.model_copy(update=payload.model_dump(exclude_none=True))
    return store.save_guest(updated)


@app.delete("/api/guests/{guest_id}")
def delete_guest(
    guest_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Dict[str, bool]:
    _assert_guest_access(guest_id, user)
    store.delete_guest(guest_id)
    return {"deleted": True}


def _load_event_attendance(ev: Event) -> List[EventGuest]:
    existing = {eg.guestId: eg for eg in store.list_event_guests(ev.eventId)}
    now = _now()
    result: List[EventGuest] = []
    for g in store.list_guests(ev.weddingId):
        if g.guestId in existing:
            result.append(existing[g.guestId])
        else:
            eg = EventGuest(
                eventId=ev.eventId,
                guestId=g.guestId,
                attendingStatus="expected",
                rsvpToken=_uid("rsvp"),
                updatedAt=now,
            )
            store.save_event_guest(eg)
            result.append(eg)
    return result


@app.get("/api/events/{event_id}/attendance", response_model=List[EventGuest])
def list_event_attendance(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[EventGuest]:
    ev = _assert_event_access(event_id, user)
    return _load_event_attendance(ev)


@app.put("/api/events/{event_id}/attendance", response_model=List[EventGuest])
def update_event_attendance(
    event_id: str,
    payload: AttendanceBulkUpdate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[EventGuest]:
    _assert_event_access(event_id, user)
    existing = {eg.guestId: eg for eg in store.list_event_guests(event_id)}
    now = _now()
    out: List[EventGuest] = []
    for upd in payload.updates:
        cur = existing.get(upd.guestId)
        eg = EventGuest(
            eventId=event_id,
            guestId=upd.guestId,
            attendingStatus=upd.attendingStatus,
            vehicleMode=upd.vehicleMode,
            seatingNotes=upd.seatingNotes,
            rsvpToken=cur.rsvpToken if cur else _uid("rsvp"),
            updatedAt=now,
        )
        store.save_event_guest(eg)
        out.append(eg)
    return out


# ── Optional Shareable RSVP (Token-Scoped Public) ─────────────────────────────
@app.get("/api/rsvp/{token}")
def get_rsvp_details(token: str) -> Dict[str, Any]:
    eg = store.get_event_guest_by_token(token)
    if not eg:
        raise HTTPException(status_code=404, detail="RSVP link not found")
    ev = store.get_event(eg.eventId)
    g = store.get_guest(eg.guestId)
    w = store.get_wedding(ev.weddingId) if ev else None
    v = store.get_venue(ev.venueId) if (ev and ev.venueId) else None
    return {
        "eventGuest": eg.model_dump(),
        "guest": {"name": g.name} if g else None,
        "event": (
            {
                "name": ev.name,
                "date": ev.date,
                "startTime": ev.startTime,
                "endTime": ev.endTime,
            }
            if ev
            else None
        ),
        "wedding": {"name": w.name} if w else None,
        "venue": {"name": v.name} if v else None,
    }


@app.post("/api/rsvp/{token}", response_model=EventGuest)
def submit_rsvp(token: str, payload: RsvpSubmit) -> EventGuest:
    eg = store.get_event_guest_by_token(token)
    if not eg:
        raise HTTPException(status_code=404, detail="RSVP link not found")
    updated = eg.model_copy(
        update={
            "attendingStatus": payload.attendingStatus,
            "vehicleMode": payload.vehicleMode,
            "seatingNotes": payload.seatingNotes,
            "updatedAt": _now(),
        }
    )
    return store.save_event_guest(updated)


# ── Venues (Protected) ────────────────────────────────────────────────────────
@app.get("/api/weddings/{wedding_id}/venues", response_model=List[Venue])
def list_venues(
    wedding_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[Venue]:
    _assert_wedding_access(wedding_id, user)
    return store.list_venues(wedding_id)


@app.post("/api/weddings/{wedding_id}/venues", response_model=Venue)
def create_venue(
    wedding_id: str,
    payload: VenueCreate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Venue:
    _assert_wedding_access(wedding_id, user)
    now = _now()
    v = Venue(
        venueId=_uid("ven"),
        weddingId=wedding_id,
        createdAt=now,
        updatedAt=now,
        **payload.model_dump(),
    )
    return store.save_venue(v)


@app.patch("/api/venues/{venue_id}", response_model=Venue)
def update_venue(
    venue_id: str,
    payload: VenueUpdate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Venue:
    v = _assert_venue_access(venue_id, user)
    updated = v.model_copy(
        update={**payload.model_dump(exclude_none=True), "updatedAt": _now()}
    )
    return store.save_venue(updated)


@app.delete("/api/venues/{venue_id}")
def delete_venue(
    venue_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Dict[str, bool]:
    _assert_venue_access(venue_id, user)
    store.delete_venue(venue_id)
    return {"deleted": True}


# ── Layouts & Templates (Protected) ───────────────────────────────────────────
def _load_or_init_layout(ev: Event) -> Layout:
    lay = store.get_layout_by_event(ev.eventId)
    if lay:
        return lay
    lay = Layout(
        layoutId=_uid("lay"),
        eventId=ev.eventId,
        weddingId=ev.weddingId,
        venueId=ev.venueId,
        objects=[],
        assignments={},
        version=1,
        updatedAt=_now(),
    )
    return store.save_layout(lay)


@app.get("/api/events/{event_id}/layout", response_model=Layout)
def get_event_layout(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Layout:
    ev = _assert_event_access(event_id, user)
    return _load_or_init_layout(ev)


@app.put("/api/events/{event_id}/layout", response_model=Layout)
def update_event_layout(
    event_id: str,
    payload: LayoutUpdate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Layout:
    ev = _assert_event_access(event_id, user)
    lay = _load_or_init_layout(ev)
    now = _now()
    next_version = lay.version + 1
    updated = lay.model_copy(
        update={
            "venueId": payload.venueId if payload.venueId is not None else lay.venueId,
            "canvasWidth": payload.canvasWidth or lay.canvasWidth,
            "canvasHeight": payload.canvasHeight or lay.canvasHeight,
            "templateUsed": payload.templateUsed if payload.templateUsed is not None else lay.templateUsed,
            "objects": payload.objects if payload.objects is not None else lay.objects,
            "assignments": payload.assignments if payload.assignments is not None else lay.assignments,
            "version": next_version,
            "updatedAt": now,
        }
    )
    store.save_layout(updated)
    if payload.saveVersionNote:
        store.save_layout_version(
            LayoutVersion(
                versionId=_uid("ver"),
                layoutId=updated.layoutId,
                eventId=event_id,
                versionNumber=next_version,
                note=payload.saveVersionNote,
                snapshot=updated,
                createdAt=now,
            )
        )
    return updated


@app.post("/api/events/{event_id}/layout/apply-template", response_model=Layout)
def apply_layout_template(
    event_id: str,
    payload: ApplyTemplateRequest,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Layout:
    ev = _assert_event_access(event_id, user)
    lay = _load_or_init_layout(ev)
    now = _now()
    objs = generate_template_objects(payload.template, payload.guestCountHint or ev.expectedAttendance)
    updated = lay.model_copy(
        update={
            "templateUsed": payload.template,
            "objects": objs,
            "assignments": lay.assignments if payload.preserveAssignments else {},
            "version": lay.version + 1,
            "updatedAt": now,
        }
    )
    store.save_layout(updated)
    store.save_layout_version(
        LayoutVersion(
            versionId=_uid("ver"),
            layoutId=updated.layoutId,
            eventId=event_id,
            versionNumber=updated.version,
            note=f"Applied '{payload.template}' template",
            snapshot=updated,
            createdAt=now,
        )
    )
    return updated


@app.get("/api/events/{event_id}/layout/versions", response_model=List[LayoutVersion])
def list_layout_versions(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> List[LayoutVersion]:
    _assert_event_access(event_id, user)
    return store.list_layout_versions(event_id)


@app.post("/api/events/{event_id}/layout/versions/{version_id}/restore", response_model=Layout)
def restore_layout_version(
    event_id: str,
    version_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Layout:
    ev = _assert_event_access(event_id, user)
    versions = store.list_layout_versions(event_id)
    match = next((v for v in versions if v.versionId == version_id), None)
    if not match:
        raise HTTPException(status_code=404, detail="Version not found")
    cur = _load_or_init_layout(ev)
    restored = match.snapshot.model_copy(
        update={"version": cur.version + 1, "updatedAt": _now()}
    )
    return store.save_layout(restored)


@app.post("/api/events/{event_id}/layout/validate-move", response_model=ValidateMoveResponse)
def validate_move(
    event_id: str,
    payload: ValidateMoveRequest,
    user: UserPublic = Depends(auth.require_verified_user),
) -> ValidateMoveResponse:
    ev = _assert_event_access(event_id, user)
    lay = _load_or_init_layout(ev)
    guests = store.list_guests(ev.weddingId)
    egs = _load_event_attendance(ev)
    return validate_manual_assignments(lay, guests, egs, payload.assignments)


# ── Optimization Engine (Protected) ───────────────────────────────────────────
@app.post("/api/events/{event_id}/optimize", response_model=OptimizationResult)
def optimize_event_seating(
    event_id: str,
    payload: OptimizationRequest,
    user: UserPublic = Depends(auth.require_verified_user),
) -> OptimizationResult:
    ev = _assert_event_access(event_id, user)
    lay = _load_or_init_layout(ev)
    guests = store.list_guests(ev.weddingId)
    egs = _load_event_attendance(ev)

    result = run_optimization(ev, lay, guests, egs, payload)
    store.save_optimization_result(result)

    if result.status in ("OPTIMAL", "FEASIBLE") and result.assignments:
        new_map = {a.seatId: a.guestId for a in result.assignments}
        now = _now()
        updated_lay = lay.model_copy(
            update={"assignments": new_map, "version": lay.version + 1, "updatedAt": now}
        )
        store.save_layout(updated_lay)
        store.save_layout_version(
            LayoutVersion(
                versionId=_uid("ver"),
                layoutId=updated_lay.layoutId,
                eventId=event_id,
                versionNumber=updated_lay.version,
                note=f"OR-Tools CP-SAT ({result.status}, {result.assignedCount} seated)",
                snapshot=updated_lay,
                createdAt=now,
            )
        )
        store.save_event(ev.model_copy(update={"status": "optimized", "updatedAt": now}))
    return result


@app.get("/api/events/{event_id}/optimization/latest", response_model=OptimizationResult)
def get_latest_optimization(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> OptimizationResult:
    _assert_event_access(event_id, user)
    res = store.get_latest_optimization(event_id)
    if not res:
        raise HTTPException(status_code=404, detail="No optimization result yet")
    return res


# ── Parking Management (Protected) ────────────────────────────────────────────
def _load_or_init_parking(ev: Event) -> ParkingConfig:
    cfg = store.get_parking_config(ev.eventId)
    if cfg:
        return cfg
    cfg = ParkingConfig(
        parkingId=_uid("prk"),
        eventId=ev.eventId,
        venueId=ev.venueId,
        expectedGuests=ev.expectedAttendance,
        updatedAt=_now(),
    )
    return store.save_parking_config(cfg)


@app.get("/api/events/{event_id}/parking", response_model=ParkingConfig)
def get_event_parking(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> ParkingConfig:
    ev = _assert_event_access(event_id, user)
    return _load_or_init_parking(ev)


@app.put("/api/events/{event_id}/parking", response_model=ParkingConfig)
def update_event_parking(
    event_id: str,
    payload: ParkingConfigUpdate,
    user: UserPublic = Depends(auth.require_verified_user),
) -> ParkingConfig:
    ev = _assert_event_access(event_id, user)
    cur = _load_or_init_parking(ev)
    updated = cur.model_copy(
        update={
            "expectedGuests": payload.expectedGuests,
            "vehicleEstimates": payload.vehicleEstimates,
            "useRsvpVehicleData": payload.useRsvpVehicleData,
            "notes": payload.notes,
            "venueId": ev.venueId if ev else cur.venueId,
            "updatedAt": _now(),
        }
    )
    return store.save_parking_config(updated)


@app.get("/api/events/{event_id}/parking/analysis", response_model=ParkingAnalysis)
def get_parking_analysis(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> ParkingAnalysis:
    ev = _assert_event_access(event_id, user)
    venue = store.get_venue(ev.venueId) if ev.venueId else None
    cfg = store.get_parking_config(event_id)
    egs = store.list_event_guests(event_id)
    lay = store.get_layout_by_event(event_id)
    siblings = [
        (other, store.get_parking_config(other.eventId), store.list_event_guests(other.eventId))
        for other in store.list_events(ev.weddingId)
        if other.eventId != event_id
    ]
    return analyze_parking(ev, venue, cfg, egs, siblings, lay)


# ── Final Event Plan & Export (Protected) ─────────────────────────────────────
@app.get("/api/events/{event_id}/final-plan")
def get_final_plan(
    event_id: str,
    user: UserPublic = Depends(auth.require_verified_user),
) -> Dict[str, Any]:
    ev = _assert_event_access(event_id, user)
    wedding = store.get_wedding(ev.weddingId)
    venue = store.get_venue(ev.venueId) if ev.venueId else None
    layout = _load_or_init_layout(ev)
    guests = store.list_guests(ev.weddingId)
    guest_map = {g.guestId: g for g in guests}
    egs = _load_event_attendance(ev)
    parking = get_parking_analysis(event_id, user)
    opt = store.get_latest_optimization(event_id)
    validation = validate_manual_assignments(layout, guests, egs, layout.assignments)

    table_assignments = []
    for obj in layout.objects:
        if not obj.seats:
            continue
        seated_guests = []
        for s in obj.seats:
            gid = layout.assignments.get(s.seatId)
            g = guest_map.get(gid) if gid else None
            seated_guests.append(
                {
                    "seatId": s.seatId,
                    "seatLabel": s.label,
                    "isAccessible": s.isAccessible,
                    "guestId": gid,
                    "guestName": g.name if g else None,
                    "familyGroupName": g.familyGroupName if g else None,
                    "category": g.category if g else None,
                }
            )
        table_assignments.append(
            {
                "objectId": obj.objectId,
                "label": obj.label,
                "type": obj.type,
                "comfortType": obj.comfortType,
                "capacity": obj.capacity,
                "occupied": sum(1 for x in seated_guests if x["guestId"]),
                "seats": seated_guests,
            }
        )

    comfort_warnings = []
    exposed_objs = [o for o in layout.objects if o.seats and o.comfortType in ("outdoor_exposed", "wind_exposed")]
    if exposed_objs:
        comfort_warnings.append(
            f"{len(exposed_objs)} seating zone(s) are marked outdoor/wind-exposed. Verify blankets/heaters or winter shelter."
        )
    for c in validation.conflicts:
        comfort_warnings.append(c.message)

    return {
        "wedding": wedding.model_dump() if wedding else None,
        "event": ev.model_dump(),
        "venue": venue.model_dump() if venue else None,
        "layout": layout.model_dump(),
        "tableAssignments": table_assignments,
        "parking": parking.model_dump(),
        "optimization": opt.model_dump() if opt else None,
        "warnings": comfort_warnings,
        "generatedAt": _now(),
    }


handler = Mangum(app)
