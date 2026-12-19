from __future__ import annotations

from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


ComfortZoneType = Literal[
    "indoor",
    "outdoor_exposed",
    "covered",
    "sheltered",
    "heated",
    "wind_exposed",
    "protected_route",
]

AttendanceStatus = Literal[
    "expected",
    "confirmed",
    "declined",
    "not_responded",
    "manually_estimated",
]

VehicleMode = Literal["car", "two_wheeler", "bus", "taxi", "none"]

VenueType = Literal[
    "marriage_hall",
    "banquet_hall",
    "outdoor_lawn",
    "garden",
    "community_hall",
    "open_air",
    "multi_area",
    "custom",
]

TemplateType = Literal[
    "two_block",
    "round_table",
    "long_table",
    "u_shape",
    "semi_circular",
    "lounge",
    "mixed",
]

ObjectType = Literal[
    "chair",
    "round_table",
    "rect_table",
    "sofa",
    "armchair",
    "stage",
    "aisle",
    "buffet",
    "entrance",
    "exit",
    "parking_zone",
    "comfort_zone",
    "mandap_or_focal",
]


class WeddingCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    coupleOrFamilyNames: Optional[str] = None
    startDate: str
    endDate: str
    organizerName: str = Field(..., min_length=2, max_length=100)
    organizerEmail: Optional[str] = None
    description: Optional[str] = None
    customGroupLabels: List[str] = Field(
        default_factory=lambda: [
            "Family",
            "Relatives",
            "Friends",
            "Colleagues",
            "VIP",
            "Elderly",
            "Children",
        ]
    )


class WeddingUpdate(BaseModel):
    name: Optional[str] = None
    coupleOrFamilyNames: Optional[str] = None
    startDate: Optional[str] = None
    endDate: Optional[str] = None
    organizerName: Optional[str] = None
    organizerEmail: Optional[str] = None
    description: Optional[str] = None
    customGroupLabels: Optional[List[str]] = None


class Wedding(WeddingCreate):
    weddingId: str
    ownerUserId: Optional[str] = None
    createdAt: str
    updatedAt: str


class AuthRegisterRequest(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=120)
    email: str = Field(..., min_length=4, max_length=180)
    password: str
    confirmPassword: str


class AuthLoginRequest(BaseModel):
    email: str
    password: str
    rememberMe: bool = False


class AuthVerifyEmailRequest(BaseModel):
    email: str
    otp: str = Field(..., min_length=6, max_length=6)


class AuthResendOtpRequest(BaseModel):
    email: str
    purpose: Literal["verify_email", "reset_password"] = "verify_email"


class AuthForgotPasswordRequest(BaseModel):
    email: str


class AuthResetPasswordRequest(BaseModel):
    email: str
    otp: str = Field(..., min_length=6, max_length=6)
    newPassword: str
    confirmPassword: str


class GoogleCallbackRequest(BaseModel):
    code: str
    state: str
    rememberMe: bool = True


class UserPublic(BaseModel):
    userId: str
    fullName: str
    email: str
    isVerified: bool
    authProviders: List[str] = Field(default_factory=list)
    createdAt: str


class AuthSessionResponse(BaseModel):
    user: UserPublic
    token: str
    expiresAt: str


class EventCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    eventType: str = "Custom Event"
    date: str
    startTime: str = "18:00"
    endTime: str = "22:00"
    description: Optional[str] = None
    venueId: Optional[str] = None
    expectedAttendance: int = Field(default=100, ge=0, le=50000)
    rsvpEnabled: bool = False
    status: Literal["draft", "planned", "optimized", "finalized"] = "draft"


class EventUpdate(BaseModel):
    name: Optional[str] = None
    eventType: Optional[str] = None
    date: Optional[str] = None
    startTime: Optional[str] = None
    endTime: Optional[str] = None
    description: Optional[str] = None
    venueId: Optional[str] = None
    expectedAttendance: Optional[int] = Field(default=None, ge=0, le=50000)
    rsvpEnabled: Optional[bool] = None
    status: Optional[Literal["draft", "planned", "optimized", "finalized"]] = None


class EventDuplicateRequest(BaseModel):
    newName: Optional[str] = None
    date: Optional[str] = None
    startTime: Optional[str] = None
    endTime: Optional[str] = None
    copyLayout: bool = True
    copyGuestList: bool = True


class Event(EventCreate):
    eventId: str
    weddingId: str
    activeLayoutId: Optional[str] = None
    createdAt: str
    updatedAt: str


class ComfortPreferences(BaseModel):
    preferSheltered: bool = False
    preferShortWalk: bool = False
    preferNearIndoor: bool = False


class GuestCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    phone: Optional[str] = None
    familyGroupId: Optional[str] = None
    familyGroupName: Optional[str] = None
    category: str = "Family"
    ageCategory: Optional[Literal["adult", "elderly", "child"]] = None
    requiresAccessibleSeat: bool = False
    accessibilityNotes: Optional[str] = None
    comfortPreferences: ComfortPreferences = Field(default_factory=ComfortPreferences)
    incompatibleGuestIds: List[str] = Field(default_factory=list)
    preferredCompanionIds: List[str] = Field(default_factory=list)
    reservedZoneOrNote: Optional[str] = None


class GuestBulkCreate(BaseModel):
    guests: List[GuestCreate]


class GuestUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    familyGroupId: Optional[str] = None
    familyGroupName: Optional[str] = None
    category: Optional[str] = None
    ageCategory: Optional[Literal["adult", "elderly", "child"]] = None
    requiresAccessibleSeat: Optional[bool] = None
    accessibilityNotes: Optional[str] = None
    comfortPreferences: Optional[ComfortPreferences] = None
    incompatibleGuestIds: Optional[List[str]] = None
    preferredCompanionIds: Optional[List[str]] = None
    reservedZoneOrNote: Optional[str] = None


class Guest(GuestCreate):
    guestId: str
    weddingId: str
    createdAt: str


class EventGuestUpdate(BaseModel):
    guestId: str
    attendingStatus: AttendanceStatus = "expected"
    vehicleMode: Optional[VehicleMode] = None
    seatingNotes: Optional[str] = None


class AttendanceBulkUpdate(BaseModel):
    updates: List[EventGuestUpdate]


class EventGuest(EventGuestUpdate):
    eventId: str
    rsvpToken: str
    updatedAt: str


class RsvpSubmit(BaseModel):
    attendingStatus: Literal["confirmed", "declined"]
    vehicleMode: Optional[VehicleMode] = None
    seatingNotes: Optional[str] = None


class VenueZone(BaseModel):
    zoneId: str
    name: str
    zoneType: str = "seating"
    comfortType: ComfortZoneType = "indoor"
    x: float = 40
    y: float = 40
    width: float = 240
    height: float = 180


class ParkingCapacity(BaseModel):
    car: int = Field(default=40, ge=0)
    twoWheeler: int = Field(default=30, ge=0)
    bus: int = Field(default=2, ge=0)
    van: int = Field(default=4, ge=0)
    accessible: int = Field(default=4, ge=0)
    vip: int = Field(default=6, ge=0)
    valet: int = Field(default=0, ge=0)
    overflow: int = Field(default=15, ge=0)


class VenueCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    venueType: VenueType = "marriage_hall"
    widthFt: float = Field(default=80, ge=20, le=500)
    lengthFt: float = Field(default=60, ge=20, le=500)
    classification: Literal["indoor", "outdoor", "hybrid"] = "indoor"
    seatingCapacity: int = Field(default=200, ge=10, le=10000)
    floorsOrSections: int = Field(default=1, ge=1, le=20)
    accessibilitySummary: Optional[str] = None
    zones: List[VenueZone] = Field(default_factory=list)
    parkingCapacity: ParkingCapacity = Field(default_factory=ParkingCapacity)


class VenueUpdate(BaseModel):
    name: Optional[str] = None
    venueType: Optional[VenueType] = None
    widthFt: Optional[float] = Field(default=None, ge=20, le=500)
    lengthFt: Optional[float] = Field(default=None, ge=20, le=500)
    classification: Optional[Literal["indoor", "outdoor", "hybrid"]] = None
    seatingCapacity: Optional[int] = Field(default=None, ge=10, le=10000)
    floorsOrSections: Optional[int] = Field(default=None, ge=1, le=20)
    accessibilitySummary: Optional[str] = None
    zones: Optional[List[VenueZone]] = None
    parkingCapacity: Optional[ParkingCapacity] = None


class Venue(VenueCreate):
    venueId: str
    weddingId: str
    createdAt: str
    updatedAt: str


class SeatNode(BaseModel):
    seatId: str
    label: str
    relX: float
    relY: float
    isAccessible: bool = False
    reservedForGuestId: Optional[str] = None


class LayoutObject(BaseModel):
    objectId: str
    type: ObjectType
    label: str
    x: float
    y: float
    width: float
    height: float
    rotation: float = 0
    zoneId: Optional[str] = None
    comfortType: ComfortZoneType = "indoor"
    capacity: int = 0
    seats: List[SeatNode] = Field(default_factory=list)
    metadata: Dict[str, Any] = Field(default_factory=dict)


class Layout(BaseModel):
    layoutId: str
    eventId: str
    weddingId: str
    venueId: Optional[str] = None
    canvasWidth: float = 1000
    canvasHeight: float = 680
    templateUsed: Optional[str] = None
    objects: List[LayoutObject] = Field(default_factory=list)
    assignments: Dict[str, str] = Field(default_factory=dict)  # seatId -> guestId
    version: int = 1
    updatedAt: str


class LayoutUpdate(BaseModel):
    venueId: Optional[str] = None
    canvasWidth: Optional[float] = None
    canvasHeight: Optional[float] = None
    templateUsed: Optional[str] = None
    objects: Optional[List[LayoutObject]] = None
    assignments: Optional[Dict[str, str]] = None
    saveVersionNote: Optional[str] = None


class ApplyTemplateRequest(BaseModel):
    template: TemplateType
    guestCountHint: Optional[int] = Field(default=None, ge=4, le=1000)
    preserveAssignments: bool = False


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
    assignments: Dict[str, str]


class ConflictItem(BaseModel):
    severity: Literal["hard", "soft", "warning"]
    code: str
    message: str
    guestIds: List[str] = Field(default_factory=list)
    objectIds: List[str] = Field(default_factory=list)


class ValidateMoveResponse(BaseModel):
    valid: bool
    conflicts: List[ConflictItem] = Field(default_factory=list)


class VehicleEstimates(BaseModel):
    cars: int = Field(default=0, ge=0)
    twoWheelers: int = Field(default=0, ge=0)
    buses: int = Field(default=0, ge=0)
    vans: int = Field(default=0, ge=0)
    accessibleNeeded: int = Field(default=0, ge=0)
    vipNeeded: int = Field(default=0, ge=0)


class ParkingConfigUpdate(BaseModel):
    expectedGuests: int = Field(default=100, ge=0)
    vehicleEstimates: VehicleEstimates = Field(default_factory=VehicleEstimates)
    useRsvpVehicleData: bool = True
    notes: Optional[str] = None


class ParkingConfig(ParkingConfigUpdate):
    parkingId: str
    eventId: str
    venueId: Optional[str] = None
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
    directDemand: VehicleEstimates
    overlappingEvents: List[Dict[str, Any]] = Field(default_factory=list)
    combinedDemand: VehicleEstimates
    remainingSpaces: Dict[str, int]
    utilizationPercent: Dict[str, float]
    warnings: List[ParkingWarning] = Field(default_factory=list)


class OptimizationRequest(BaseModel):
    preserveExisting: bool = False
    maxTimeSeconds: float = Field(default=4.0, ge=0.5, le=20.0)
    weights: Dict[str, int] = Field(
        default_factory=lambda: {
            "familyTogether": 12,
            "companions": 8,
            "elderlyShortWalk": 10,
            "childrenWithFamily": 14,
            "disruptionPenalty": 15,
        }
    )


class OptimizationStage(BaseModel):
    stage: str
    label: str
    status: Literal["passed", "warning", "failed"]
    summary: str
    durationMs: int


class OptimizationAssignment(BaseModel):
    seatId: str
    seatLabel: str
    objectId: str
    objectLabel: str
    guestId: str
    guestName: str
    familyGroupName: Optional[str] = None
    movedFromSeatId: Optional[str] = None


class OptimizationResult(BaseModel):
    resultId: str
    eventId: str
    layoutId: str
    status: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "ERROR"]
    solver: str = "Google OR-Tools CP-SAT"
    stages: List[OptimizationStage] = Field(default_factory=list)
    assignments: List[OptimizationAssignment] = Field(default_factory=list)
    unassignedGuests: List[Dict[str, Any]] = Field(default_factory=list)
    hardViolations: List[ConflictItem] = Field(default_factory=list)
    softSatisfactionPercent: float = 0.0
    capacityUtilizationPercent: float = 0.0
    totalSeats: int = 0
    assignedCount: int = 0
    guestsMovedCount: int = 0
    explanations: List[str] = Field(default_factory=list)
    suggestedAlternatives: List[str] = Field(default_factory=list)
    solveDurationMs: int = 0
    createdAt: str
