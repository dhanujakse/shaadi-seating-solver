"""Shapes of everything the API accepts, stores and returns. Mirrors frontend/src/types.ts."""
from __future__ import annotations

from typing import Annotated, Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field, field_validator, model_validator

ComfortZoneType = Literal["indoor", "outdoor_exposed", "covered", "sheltered", "heated", "wind_exposed", "protected_route"]
AttendanceStatus = Literal["expected", "confirmed", "declined", "not_responded", "manually_estimated"]
VehicleMode = Literal["car", "two_wheeler", "bus", "taxi", "other", "none"]
AgeCategory = Literal["adult", "elderly", "child"]
VenueType = Literal["marriage_hall", "banquet_hall", "outdoor_lawn", "garden", "community_hall", "open_air", "multi_area", "custom"]
TemplateType = Literal["two_block", "round_table", "long_table", "u_shape", "semi_circular", "lounge", "mixed"]
ObjectType = Literal[
    "chair", "round_table", "rect_table", "square_table", "sofa", "armchair", "stage", "aisle", "buffet",
    "entrance", "exit", "parking_zone", "comfort_zone", "heater", "mandap_or_focal",
]
Day = Annotated[str, Field(pattern=r"^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$")]
Clock = Annotated[str, Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
Text = Annotated[str, Field(max_length=2000)]
Short = Annotated[str, Field(max_length=120)]
Coord = Annotated[float, Field(ge=-5000, le=20000, allow_inf_nan=False)]


def _clean_name(value: str) -> str:
    if not value.strip():
        raise ValueError("Please enter a name.")
    return value.strip()


# ── Weddings ──────────────────────────────────────────────────────────────────
class WeddingCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    coupleOrFamilyNames: Optional[Short] = None
    startDate: Day
    endDate: Day
    organizerName: str = Field(..., min_length=2, max_length=100)
    organizerEmail: Optional[Annotated[str, Field(max_length=200)]] = None
    description: Optional[Text] = None
    inviteMessage: Optional[Annotated[str, Field(max_length=1000)]] = None
    customGroupLabels: List[Short] = Field(
        default_factory=lambda: ["Bride's side", "Groom's side", "Friends", "Colleagues", "VIP"], max_length=30
    )

    @model_validator(mode="after")
    def _dates_in_order(self):
        if self.endDate < self.startDate:
            raise ValueError("The last day cannot be before the first day.")
        return self


class WeddingUpdate(BaseModel):
    name: Optional[str] = None
    coupleOrFamilyNames: Optional[str] = None
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    organizerName: Optional[str] = None
    organizerEmail: Optional[str] = None
    description: Optional[str] = None
    inviteMessage: Optional[str] = None
    customGroupLabels: Optional[List[str]] = None


class Wedding(WeddingCreate):
    weddingId: str
    ownerId: str = ""
    createdAt: str
    updatedAt: str


# ── Events ────────────────────────────────────────────────────────────────────
class EventCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    eventType: Short = "Custom Event"
    date: Day
    startTime: Clock = "18:00"
    endTime: Clock = "22:00"
    description: Optional[Text] = None
    venueId: Optional[str] = None
    expectedAttendance: int = Field(default=100, ge=0, le=5000)
    rsvpEnabled: bool = True
    seatUnconfirmed: bool = False  # also give chairs to guests who have not replied


class EventUpdate(BaseModel):
    name: Optional[str] = None
    eventType: Optional[str] = None
    date: Optional[str] = None
    startTime: Optional[str] = None
    endTime: Optional[str] = None
    description: Optional[str] = None
    venueId: Optional[str] = None
    expectedAttendance: Optional[int] = None
    rsvpEnabled: Optional[bool] = None
    seatUnconfirmed: Optional[bool] = None


class EventDuplicateRequest(BaseModel):
    newName: Optional[Short] = None
    copyLayout: bool = True
    copyGuestList: bool = True


class Event(EventCreate):
    eventId: str
    weddingId: str
    status: Literal["draft", "optimized", "published"] = "draft"
    publishedVersion: int = 0
    publishedAt: Optional[str] = None
    createdAt: str
    updatedAt: str


# ── Guests ────────────────────────────────────────────────────────────────────
class ComfortPreferences(BaseModel):
    preferSheltered: bool = False
    preferShortWalk: bool = False
    preferNearIndoor: bool = False


class GuestCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    phone: Optional[Annotated[str, Field(max_length=30)]] = None
    familyGroupId: Optional[Short] = None
    familyGroupName: Optional[Short] = None
    category: Short = "Family"
    relationship: Optional[Annotated[str, Field(max_length=60)]] = None
    ageCategory: Optional[AgeCategory] = None
    requiresAccessibleSeat: bool = False
    accessibilityNotes: Optional[Annotated[str, Field(max_length=300)]] = None
    comfortPreferences: ComfortPreferences = Field(default_factory=ComfortPreferences)
    incompatibleGuestIds: List[str] = Field(default_factory=list, max_length=50)
    preferredCompanionIds: List[str] = Field(default_factory=list, max_length=50)

    _name = field_validator("name")(_clean_name)


class GuestNew(GuestCreate):
    attendingStatus: AttendanceStatus = "confirmed"  # the organizer adds people they know are coming


class GuestBulkCreate(BaseModel):
    guests: List[GuestCreate] = Field(..., min_length=1, max_length=1000)
    attendingStatus: AttendanceStatus = "confirmed"


class GuestUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    familyGroupId: Optional[str] = None
    familyGroupName: Optional[str] = None
    category: Optional[str] = None
    relationship: Optional[str] = None
    ageCategory: Optional[AgeCategory] = None
    requiresAccessibleSeat: Optional[bool] = None
    accessibilityNotes: Optional[str] = None
    comfortPreferences: Optional[ComfortPreferences] = None
    incompatibleGuestIds: Optional[List[str]] = None
    preferredCompanionIds: Optional[List[str]] = None


class Attendance(BaseModel):
    """One guest's answer for one event. No entry means they have not replied."""

    attendingStatus: AttendanceStatus = "expected"
    vehicleMode: Optional[VehicleMode] = None
    seatingNotes: Optional[Annotated[str, Field(max_length=500)]] = None
    updatedAt: str = ""


class Guest(GuestCreate):
    guestId: str
    weddingId: str
    partyId: Optional[str] = None
    attendance: Dict[str, Attendance] = Field(default_factory=dict)
    createdAt: str


class EventGuestUpdate(BaseModel):
    guestId: str
    attendingStatus: AttendanceStatus = "expected"
    vehicleMode: Optional[VehicleMode] = None
    seatingNotes: Optional[Annotated[str, Field(max_length=500)]] = None


class AttendanceBulkUpdate(BaseModel):
    updates: List[EventGuestUpdate] = Field(..., max_length=1000)


class EventGuest(EventGuestUpdate):
    eventId: str
    rsvpToken: str
    updatedAt: str


class RsvpSubmit(BaseModel):
    attendingStatus: Literal["confirmed", "declined"]
    vehicleMode: Optional[VehicleMode] = None
    seatingNotes: Optional[Annotated[str, Field(max_length=500)]] = None


# ── Family registration through the wedding link ──────────────────────────────
class Attendee(BaseModel):
    guestId: Optional[str] = None  # set when an existing reply is edited
    name: str = Field(..., min_length=1, max_length=120)
    ageCategory: AgeCategory = "adult"
    relationship: Optional[Annotated[str, Field(max_length=60)]] = None
    requiresAccessibleSeat: bool = False
    accessibilityNotes: Optional[Annotated[str, Field(max_length=300)]] = None

    _name = field_validator("name")(_clean_name)


class PartyVehicle(BaseModel):
    mode: VehicleMode = "none"
    count: int = Field(default=1, ge=1, le=20)
    parkingRequired: bool = True
    accessibleTransport: bool = False


class PartyPreferences(BaseModel):
    warmZone: bool = False
    familyTogether: bool = True


class FamilyReply(BaseModel):
    attending: bool
    eventIds: List[str] = Field(default_factory=list, max_length=30)
    contactPhone: Optional[Annotated[str, Field(max_length=30)]] = None
    attendees: List[Attendee] = Field(..., min_length=1, max_length=20)
    vehicle: PartyVehicle = Field(default_factory=PartyVehicle)
    preferences: PartyPreferences = Field(default_factory=PartyPreferences)
    separationRequest: Optional[Annotated[str, Field(max_length=300)]] = None


class FamilyRegistration(FamilyReply):
    submissionId: str = Field(..., min_length=16, max_length=64)


class Party(BaseModel):
    partyId: str
    weddingId: str
    reference: str
    primaryGuest: str
    attending: bool
    eventIds: List[str]
    contactPhone: Optional[str] = None
    guestIds: List[str]
    vehicle: PartyVehicle
    preferences: PartyPreferences
    separationRequest: Optional[str] = None
    submissionHash: str = ""
    createdAt: str
    updatedAt: str


# ── Venues ────────────────────────────────────────────────────────────────────
class VenueZone(BaseModel):
    zoneId: Short
    name: Short
    zoneType: Short = "seating"
    comfortType: ComfortZoneType = "indoor"
    x: Coord = 40
    y: Coord = 40
    width: Coord = 240
    height: Coord = 180


class ParkingCapacity(BaseModel):
    car: int = Field(default=40, ge=0, le=20000)
    twoWheeler: int = Field(default=30, ge=0, le=20000)
    bus: int = Field(default=2, ge=0, le=20000)
    van: int = Field(default=4, ge=0, le=20000)
    accessible: int = Field(default=4, ge=0, le=20000)
    vip: int = Field(default=0, ge=0, le=20000)
    valet: int = Field(default=0, ge=0, le=20000)
    overflow: int = Field(default=0, ge=0, le=20000)


class VenueCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    address: Optional[Annotated[str, Field(max_length=300)]] = None
    venueType: VenueType = "marriage_hall"
    widthFt: float = Field(default=120, ge=10, le=5000)
    lengthFt: float = Field(default=80, ge=10, le=5000)
    classification: Literal["indoor", "outdoor", "hybrid"] = "indoor"
    seatingCapacity: int = Field(default=450, ge=1, le=10000)
    floorsOrSections: int = Field(default=1, ge=1, le=20)
    accessibilitySummary: Optional[Annotated[str, Field(max_length=500)]] = None
    zones: List[VenueZone] = Field(default_factory=list, max_length=50)
    parkingCapacity: ParkingCapacity = Field(default_factory=ParkingCapacity)


class VenueUpdate(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    venueType: Optional[VenueType] = None
    widthFt: Optional[float] = None
    lengthFt: Optional[float] = None
    classification: Optional[Literal["indoor", "outdoor", "hybrid"]] = None
    seatingCapacity: Optional[int] = None
    floorsOrSections: Optional[int] = None
    accessibilitySummary: Optional[str] = None
    zones: Optional[List[VenueZone]] = None
    parkingCapacity: Optional[ParkingCapacity] = None


class Venue(VenueCreate):
    venueId: str
    weddingId: str
    createdAt: str
    updatedAt: str


# ── Rooms ─────────────────────────────────────────────────────────────────────
class SeatNode(BaseModel):
    seatId: Short
    label: Short
    relX: Coord
    relY: Coord
    isAccessible: bool = False
    reservedForGuestId: Optional[str] = None


class LayoutObject(BaseModel):
    objectId: Short
    type: ObjectType
    label: Short
    x: Coord
    y: Coord
    width: Coord
    height: Coord
    rotation: Coord = 0
    zoneId: Optional[str] = None
    comfortType: ComfortZoneType = "indoor"
    capacity: int = Field(default=0, ge=0, le=100)
    seats: List[SeatNode] = Field(default_factory=list, max_length=100)
    metadata: Dict[str, Any] = Field(default_factory=dict, max_length=10)


class Layout(BaseModel):
    layoutId: str
    eventId: str
    weddingId: str
    canvasWidth: float = 1000
    canvasHeight: float = 680
    templateUsed: Optional[str] = None
    objects: List[LayoutObject] = Field(default_factory=list)
    assignments: Dict[str, str] = Field(default_factory=dict)  # seatId -> guestId
    version: int = 1
    updatedAt: str


class LayoutUpdate(BaseModel):
    objects: Optional[List[LayoutObject]] = Field(default=None, max_length=600)
    assignments: Optional[Dict[str, str]] = Field(default=None, max_length=1500)
    baseVersion: Optional[int] = None  # the version being edited; if the server has a newer one, 409

    @model_validator(mode="after")
    def _room_is_sane(self):
        objects = self.objects or []
        seats = [s.seatId for o in objects for s in o.seats]
        if len(seats) > 1500:
            raise ValueError("A room can have at most 1,500 seats.")
        if len(seats) != len(set(seats)) or len({o.objectId for o in objects}) != len(objects):
            raise ValueError("Two tables or seats have the same ID.")
        return self


class ApplyTemplateRequest(BaseModel):
    template: TemplateType
    guestCountHint: Optional[int] = Field(default=None, ge=1, le=1200)
    seatsPerTable: int = Field(default=10, ge=4, le=14)


class LayoutVersion(BaseModel):
    versionId: str
    layoutId: str
    eventId: str
    versionNumber: int
    note: str
    snapshot: Layout
    createdAt: str


class ValidateMoveRequest(BaseModel):
    guestId: str
    targetSeatId: Optional[str] = None
    assignments: Dict[str, str] = Field(..., max_length=1500)


class ConflictItem(BaseModel):
    severity: Literal["hard", "soft", "warning"]
    code: str
    message: str
    guestIds: List[str] = Field(default_factory=list)
    objectIds: List[str] = Field(default_factory=list)


class ValidateMoveResponse(BaseModel):
    valid: bool
    conflicts: List[ConflictItem] = Field(default_factory=list)


# ── Parking ───────────────────────────────────────────────────────────────────
class VehicleEstimates(BaseModel):
    cars: int = Field(default=0, ge=0, le=20000)
    twoWheelers: int = Field(default=0, ge=0, le=20000)
    buses: int = Field(default=0, ge=0, le=20000)
    vans: int = Field(default=0, ge=0, le=20000)
    accessibleNeeded: int = Field(default=0, ge=0, le=20000)
    vipNeeded: int = Field(default=0, ge=0, le=20000)


class ParkingConfigUpdate(BaseModel):
    vehicleEstimates: VehicleEstimates = Field(default_factory=VehicleEstimates)
    useRsvpVehicleData: bool = True
    notes: Optional[Annotated[str, Field(max_length=1000)]] = None


class ParkingConfig(ParkingConfigUpdate):
    eventId: str
    updatedAt: str


class ParkingWarning(BaseModel):
    severity: Literal["critical", "warning", "info"]
    code: str
    message: str


class ParkingAnalysis(BaseModel):
    eventId: str
    venueId: Optional[str] = None
    venueName: Optional[str] = None
    capacity: ParkingCapacity
    fromReplies: VehicleEstimates
    directDemand: VehicleEstimates
    overlappingEvents: List[Dict[str, Any]] = Field(default_factory=list)
    combinedDemand: VehicleEstimates
    remainingSpaces: Dict[str, int]
    utilizationPercent: Dict[str, float]
    warnings: List[ParkingWarning] = Field(default_factory=list)


# ── Seating plans ─────────────────────────────────────────────────────────────
Level = Literal["off", "low", "normal", "high"]


class Priorities(BaseModel):
    """How hard the planner tries. Safety rules are never traded away."""

    familyTogether: Level = "normal"
    warmSeats: Level = "normal"
    shortWalk: Level = "normal"
    keepSeats: Level = "normal"


class OptimizationRequest(BaseModel):
    preserveExisting: bool = True
    maxTimeSeconds: float = Field(default=6.0, ge=1.0, le=30.0)
    priorities: Priorities = Field(default_factory=Priorities)


class OptimizationAssignment(BaseModel):
    seatId: str
    seatLabel: str
    objectId: str
    objectLabel: str
    guestId: str
    guestName: str
    familyGroupName: Optional[str] = None


class MovedGuest(BaseModel):
    guestId: str
    name: str
    fromTable: str
    toTable: str


class TableOccupancy(BaseModel):
    objectId: str
    label: str
    seated: int
    capacity: int


class PlanProblem(BaseModel):
    """Something that stops a plan, in words anyone can follow."""

    code: str
    message: str
    guests: List[str] = Field(default_factory=list)
    canAutoFix: bool = False


class OptimizationResult(BaseModel):
    resultId: str
    eventId: str
    status: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"]
    solver: str = "Google OR-Tools CP-SAT"
    problems: List[PlanProblem] = Field(default_factory=list)
    assignments: List[OptimizationAssignment] = Field(default_factory=list)
    unassignedGuests: List[Dict[str, Any]] = Field(default_factory=list)
    movedGuests: List[MovedGuest] = Field(default_factory=list)
    tableOccupancy: List[TableOccupancy] = Field(default_factory=list)
    hardViolations: List[ConflictItem] = Field(default_factory=list)
    softSatisfactionPercent: float = 0.0
    capacityUtilizationPercent: float = 0.0
    totalSeats: int = 0
    totalGuests: int = 0
    assignedCount: int = 0
    guestsMovedCount: int = 0
    explanations: List[str] = Field(default_factory=list)
    solveDurationMs: int = 0
    createdAt: str


class Job(BaseModel):
    jobId: str
    eventId: str
    status: Literal["QUEUED", "RUNNING", "SUCCEEDED", "FAILED"] = "QUEUED"
    step: str = "Waiting to start"
    request: OptimizationRequest
    layoutVersion: int = 0
    error: Optional[str] = None
    createdAt: str
    startedAt: int = 0  # epoch seconds


class PlanStatus(BaseModel):
    canPublish: bool
    problems: List[PlanProblem] = Field(default_factory=list)
    seated: int = 0
    toSeat: int = 0
    waitingForReply: int = 0
    totalSeats: int = 0
    changedSincePublish: bool = False


# ── Accounts ──────────────────────────────────────────────────────────────────
class RegisterRequest(BaseModel):
    name: str = Field(..., min_length=2, max_length=100)
    username: str = Field(..., min_length=3, max_length=100, pattern=r"^[A-Za-z0-9._@+-]+$")
    password: str = Field(..., min_length=8, max_length=200)


class LoginRequest(BaseModel):
    username: str = Field(..., min_length=1, max_length=100)
    password: str = Field(..., min_length=1, max_length=200)


class CoupleLoginRequest(BaseModel):
    username: str = Field(..., min_length=3, max_length=100, pattern=r"^[A-Za-z0-9._@+-]+$")


class User(BaseModel):
    username: str
    name: str
    role: Literal["organizer", "couple"]
    weddingId: Optional[str] = None  # a couple belongs to exactly one wedding
    passwordHash: str
    stamp: str  # changes with the password, which signs out old sessions
    failedLogins: int = 0
    lockedUntil: int = 0
