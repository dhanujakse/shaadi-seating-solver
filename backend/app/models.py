"""Shapes of everything the API accepts, stores and returns. Mirrors frontend/src/types.ts."""
from __future__ import annotations

import re
from typing import Annotated, Any, Dict, List, Literal, Optional

from pydantic import AfterValidator, AliasChoices, BaseModel, Field, field_validator, model_validator

ComfortZoneType = Literal["indoor", "outdoor_exposed", "covered", "sheltered", "heated", "wind_exposed", "protected_route"]
AttendanceStatus = Literal["expected", "confirmed", "declined", "not_responded", "manually_estimated"]
VehicleMode = Literal["car", "two_wheeler", "bus", "taxi", "other", "none"]
AgeCategory = Literal["adult", "elderly", "child"]
Gender = Literal["female", "male"]  # optional, only used to draw the guest
VenueType = Literal["marriage_hall", "banquet_hall", "outdoor_lawn", "garden", "community_hall", "open_air", "multi_area", "custom"]
TemplateType = Literal["two_block", "round_table", "long_table", "u_shape", "semi_circular", "lounge", "mixed"]
ObjectType = Literal[
    "chair", "round_table", "rect_table", "square_table", "sofa", "armchair", "stage", "aisle", "buffet",
    "entrance", "exit", "parking_zone", "comfort_zone", "heater", "mandap_or_focal", "restroom",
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


GuestSource = Literal["ask", "list"]  # guests answer an invitation themselves, or the organizer has a finished list


# ── Weddings ──────────────────────────────────────────────────────────────────
class WeddingCreate(BaseModel):
    name: str = Field(..., min_length=2, max_length=120)
    coupleOrFamilyNames: Optional[Short] = None
    startDate: Day
    endDate: Day
    organizerName: str = Field(..., min_length=2, max_length=100)
    organizerEmail: Optional[Annotated[str, Field(max_length=200)]] = None
    description: Optional[Text] = None
    inviteGreeting: Optional[Annotated[str, Field(max_length=120)]] = None
    inviteMessage: Optional[Annotated[str, Field(max_length=1000)]] = None
    customGroupLabels: List[Short] = Field(
        default_factory=lambda: ["Bride's side", "Groom's side", "Friends", "Colleagues", "VIP"], max_length=30
    )
    guestSource: GuestSource = "ask"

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
    inviteGreeting: Optional[str] = None
    inviteMessage: Optional[str] = None
    customGroupLabels: Optional[List[str]] = None
    guestSource: Optional[GuestSource] = None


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
    allowDuplicate: bool = False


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


Level = Literal["off", "low", "normal", "high"]
Importance = Literal["must", "high", "medium", "low"]  # "must" is mandatory; the others are preferences


class Priorities(BaseModel):
    """How hard the planner tries. Safety rules are never traded away."""

    familyTogether: Level = "normal"
    warmSeats: Level = "normal"
    shortWalk: Level = "normal"  # seniors: near the entrance or stage, and away from the rush
    hostsNearStage: Level = "normal"
    keepSeats: Level = "normal"
    # Global organiser preference toggles
    prioritiseVip: bool = True
    wheelchairAtOrganizerLocations: bool = True
    prioritiseElderlyComfort: bool = True
    elderlyWarmAreas: bool = True
    respectExplicitFamilyGroups: bool = True
    accessibleNearFacilities: bool = True
    reserveDesignatedAreas: bool = True
    respectCapacity: bool = True
    avoidRestrictedAreas: bool = True
    defaultWish: Literal["high", "medium", "low"] = "medium"  # for a preference nobody gave a priority
    # Two preferences of the same priority that exclude each other: count all people alike, or one side first
    tieBreak: Literal["balanced", "guests", "organizer"] = "balanced"


class CustomOrganiserRule(BaseModel):
    """Organiser-defined wedding-specific seating rule."""

    ruleId: Short
    name: Short
    description: Annotated[str, Field(min_length=1, max_length=300)]
    targetType: Literal["guest", "group", "family", "vip", "elderly"] = "group"
    targetValue: Annotated[str, Field(max_length=120)] = ""
    action: Literal["near_stage", "near_entrance", "near_restroom", "quiet", "sit_at_table", "reserve_table", "apart_from_guest", "avoid_area", "custom"] = "custom"
    actionTargetId: Optional[Short] = None
    priority: Literal["must", "high", "normal", "low"] = "normal"
    enabled: bool = True


class RuleSide(BaseModel):
    """Who a rule is about: everyone in a group (such as "Friends"), or one family."""

    kind: Literal["group", "family"]
    value: Annotated[str, Field(min_length=1, max_length=120)]  # a group name, CLOSE_FAMILY, or the key of a family


CLOSE_FAMILY = "@close"  # the group of families marked as close family of the couple


class SeatRule(BaseModel):
    """A rule the organizer adds. It is put together from choices, because a planner cannot follow free text.

    near:     sit near the stage, the entrance or a restroom   (as far as possible)
    together: two families at the same table                   (as far as possible)
    apart:    never at the same table                          (always)
    table:    nobody else sits at this table                   (always)

    That is what they mean unless the organizer gives the rule another importance.
    """

    ruleId: Short
    kind: Literal["near", "together", "apart", "table"]
    who: RuleSide
    other: Optional[RuleSide] = None
    place: Optional[Literal["stage", "entrance", "restroom"]] = None
    tableId: Optional[Short] = None
    importance: Optional[Importance] = None
    enabled: bool = True

    @property
    def mandatory(self) -> bool:
        return self.importance == "must" or (self.importance is None and self.kind in ("apart", "table"))

    @model_validator(mode="after")
    def _complete(self):
        if self.kind == "near" and not self.place:
            raise ValueError("Please choose where they should sit.")
        if self.kind == "table" and not self.tableId:
            raise ValueError("Please choose a table.")
        if self.kind in ("apart", "together"):
            if not self.other:
                raise ValueError("Please choose two groups or families.")
            if self.other == self.who:
                raise ValueError("Please choose two different groups or families.")
            if self.kind == "together" and (self.who.kind, self.other.kind) != ("family", "family"):
                raise ValueError("Only two families can share a table. A whole group is too large.")
        return self


class EventRules(BaseModel):
    """The list of seating rules, looked at and saved by the organizer."""

    priorities: Priorities = Field(default_factory=Priorities)
    rules: List[SeatRule] = Field(default_factory=list, max_length=30)
    customRules: List[CustomOrganiserRule] = Field(default_factory=list, max_length=30)


class ReminderActionRequest(BaseModel):
    action: Literal["dismiss", "delete"]


class Event(EventCreate):
    eventId: str
    weddingId: str
    status: Literal["draft", "optimized", "published"] = "draft"
    publishedVersion: int = 0
    publishedAt: Optional[str] = None
    arrangedAt: str = ""  # when seats were last planned; guests changed after this may need another chair
    priorities: Priorities = Field(default_factory=Priorities)  # as the organizer last chose them
    rules: List[SeatRule] = Field(default_factory=list)  # the organizer's own, on top of the standard ones
    customRules: List[CustomOrganiserRule] = Field(default_factory=list)
    rulesAt: str = ""  # when those last changed, so people already seated may need another chair
    rulesCheckedAt: str = ""  # when the organizer last looked through the rules
    confirmed: Dict[str, str] = Field(default_factory=dict)  # requirement -> its content when the organizer confirmed it
    switchedOff: List[str] = Field(default_factory=list)     # requirements of guests that the organizer switched off
    reminderDismissedAt: str = ""
    reminderDeletedAt: str = ""
    createdAt: str
    updatedAt: str


# ── Guests ────────────────────────────────────────────────────────────────────
class ComfortPreferences(BaseModel):
    preferSheltered: bool = False
    preferShortWalk: bool = False
    preferNearIndoor: bool = False
    # These three are set by the organizer, without having to say why
    preferNearRestroom: bool = False
    preferNearEntrance: bool = False
    preferNearStage: bool = False
    preferQuiet: bool = False  # away from the stage, the doors and the food


WISH_FIELDS = {  # the name of a wish -> where it is kept
    "warm": "preferSheltered", "nearStage": "preferNearStage", "nearEntrance": "preferNearEntrance",
    "nearRestroom": "preferNearRestroom", "quiet": "preferQuiet", "shortWalk": "preferShortWalk",
}


class CustomConstraint(BaseModel):
    """Something the organiser adds for one guest. With an action the planner follows it; as words only, the organiser must look at it."""

    constraintId: Short
    text: Annotated[str, Field(min_length=2, max_length=200)]
    resolved: bool = False
    action: Optional[Literal["near_stage", "near_entrance", "near_restroom", "quiet", "warm", "sit_at_table", "avoid_table", "with_guest", "apart_from_guest"]] = None
    targetId: Optional[Short] = None  # the table or the other guest
    eventId: Optional[Short] = None   # a table belongs to the room of one event
    importance: Optional[Importance] = None

    @model_validator(mode="after")
    def _complete(self):
        if self.action in ("sit_at_table", "avoid_table", "with_guest", "apart_from_guest") and not self.targetId:
            raise ValueError("Please choose the table or the guest this is about.")
        return self


def _importance_keys(value: Dict[str, str]) -> Dict[str, str]:
    for key in value:
        if key not in WISH_FIELDS and key != "family" and not re.fullmatch(r"(with|apart):[\w-]{1,60}", key):
            raise ValueError("That is not something a guest can ask for.")
    return value


# How much each wish of one guest matters, such as {"nearStage": "high", "family": "must", "with:w1-g2": "low"}
ImportanceMap = Annotated[Dict[str, Importance], Field(max_length=120), AfterValidator(_importance_keys)]
Origin = Literal["organizer", "list", "qr", "reply"]

class GuestCreate(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    phone: Optional[Annotated[str, Field(max_length=30)]] = None
    familyGroupId: Optional[Short] = None
    familyGroupName: Optional[Short] = None
    category: Short = "Family"
    relationship: Optional[Annotated[str, Field(max_length=60)]] = None
    ageCategory: Optional[AgeCategory] = None
    gender: Optional[Gender] = None
    isCloseFamily: bool = False  # the couple's hosts; one person counts for their whole family
    requiresAccessibleSeat: bool = False
    accessibilityNotes: Optional[Annotated[str, Field(max_length=300)]] = None
    comfortPreferences: ComfortPreferences = Field(default_factory=ComfortPreferences)
    incompatibleGuestIds: List[str] = Field(default_factory=list, max_length=50)
    preferredCompanionIds: List[str] = Field(default_factory=list, max_length=50)
    customConstraints: List[CustomConstraint] = Field(default_factory=list, max_length=20)
    importance: ImportanceMap = Field(default_factory=dict)  # nothing here means: nobody said

    _name = field_validator("name")(_clean_name)


class GuestNew(GuestCreate):
    allowDuplicate: bool = False  # the organizer says this is a different person with the same name
    attendingStatus: AttendanceStatus = "confirmed"  # the organizer adds people they know are coming
    answers: Dict[str, AttendanceStatus] = Field(default_factory=dict)  # for single events, where it differs


class GuestRow(GuestCreate):
    allowDuplicate: bool = False


class GuestBulkCreate(BaseModel):
    """People who are on the list already are not added again."""

    guests: List[GuestRow] = Field(..., min_length=1, max_length=1000)
    attendingStatus: AttendanceStatus = "confirmed"
    answers: Dict[str, AttendanceStatus] = Field(default_factory=dict)
    keepFamilies: bool = False  # the organizer says: people with the same family in this list sit together


class GuestUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    familyGroupId: Optional[str] = None
    familyGroupName: Optional[str] = None
    category: Optional[str] = None
    relationship: Optional[str] = None
    ageCategory: Optional[AgeCategory] = None
    gender: Optional[Gender] = None
    isCloseFamily: Optional[bool] = None
    requiresAccessibleSeat: Optional[bool] = None
    accessibilityNotes: Optional[str] = None
    comfortPreferences: Optional[ComfortPreferences] = None
    incompatibleGuestIds: Optional[List[str]] = None
    preferredCompanionIds: Optional[List[str]] = None
    customConstraints: Optional[List[CustomConstraint]] = None
    importance: Optional[ImportanceMap] = None


class GuestDetails(BaseModel):
    """What the organizer tells us about one guest after the list is in. Only the fields that are sent change."""

    guestId: str
    category: Optional[Short] = None
    isCloseFamily: Optional[bool] = None
    requiresAccessibleSeat: Optional[bool] = None
    preferNearRestroom: Optional[bool] = None
    preferNearEntrance: Optional[bool] = None
    preferNearStage: Optional[bool] = None


class GuestDetailsUpdate(BaseModel):
    updates: List[GuestDetails] = Field(..., min_length=1, max_length=200)


class SamePair(BaseModel):
    a: str
    b: str


class SamePairs(BaseModel):
    pairs: List[SamePair] = Field(..., min_length=1, max_length=500)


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
    notSameAs: List[str] = Field(default_factory=list)  # guests with the same name who are somebody else
    origins: Dict[str, Origin] = Field(default_factory=dict)  # who told us about each wish
    changedAt: str = ""  # when the family, age or needs last changed: anything that decides where they sit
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


class GuestWishes(BaseModel):
    """What guests may ask for themselves. None means the question was not answered, so whatever we know stays."""

    nearStage: Optional[bool] = None
    nearEntrance: Optional[bool] = None
    nearRestroom: Optional[bool] = None
    quiet: Optional[bool] = None
    importance: Dict[Literal["warm", "family", "nearStage", "nearEntrance", "nearRestroom", "quiet"], Importance] = Field(default_factory=dict)


class RsvpSubmit(BaseModel):
    attendingStatus: Literal["confirmed", "declined"]
    vehicleMode: Optional[VehicleMode] = None
    seatingNotes: Optional[Annotated[str, Field(max_length=500)]] = None
    wishes: Optional[GuestWishes] = None


# ── Family registration through the wedding link ──────────────────────────────
class Attendee(BaseModel):
    guestId: Optional[str] = None  # set when an existing reply is edited
    name: str = Field(..., min_length=1, max_length=120)
    ageCategory: AgeCategory = "adult"
    gender: Optional[Gender] = None
    relationship: Optional[Annotated[str, Field(max_length=60)]] = None
    requiresAccessibleSeat: bool = False
    accessibilityNotes: Optional[Annotated[str, Field(max_length=300)]] = None

    _name = field_validator("name")(_clean_name)


class PartyVehicle(BaseModel):
    mode: VehicleMode = "none"
    count: int = Field(default=1, ge=1, le=20)
    parkingRequired: bool = True
    accessibleTransport: bool = False


class PartyPreferences(GuestWishes):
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
    wheelchairFriendly: bool = False  # restrooms only: a wide door, no steps, rails to hold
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
    restroomsAt: str = ""  # when a restroom was last added, moved or changed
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
    seatsPerTable: int = Field(default=10, ge=2, le=30)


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
class Constraint(BaseModel):
    """One entry of the registry: something that decides where people sit, and where it came from."""

    constraintId: str  # the same for as long as it is about the same thing
    weddingId: str
    eventId: str
    ref: str           # where it is kept, such as "guest:w1-g2:nearStage" or "rule:r5"
    source: Literal["organizer", "list", "qr", "reply", "organizer_rule", "global", "venue"]
    category: Literal[
        "capacity", "one_chair", "wheelchair_chair", "reserved_chair", "near", "warm", "quiet", "easy_walk",
        "apart", "together", "family", "table_kept", "at_table", "avoid_table", "care", "note",
    ]
    description: str
    type: Literal["HARD", "SOFT"]
    priority: Optional[Literal["HIGH", "MEDIUM", "LOW"]] = None  # preferences only
    priorityChosen: bool = True   # False: nobody said, so the event's default is used
    guestIds: List[str] = Field(default_factory=list)
    otherIds: List[str] = Field(default_factory=list)            # the other side of "together" and "apart"
    familyGroupId: Optional[str] = None
    place: Optional[Literal["stage", "entrance", "restroom"]] = None
    tableId: Optional[str] = None
    applied: bool = True          # False: only words, which the planner cannot follow
    verified: bool = True         # False: the organizer should look at it
    active: bool = True
    createdAt: str = ""
    updatedAt: str = ""

    @property
    def hard(self) -> bool:
        return self.type == "HARD"


class ConstraintChange(BaseModel):
    importance: Optional[Importance] = None
    active: Optional[bool] = None
    verified: Optional[bool] = None


class ProposalAnswer(BaseModel):
    resultId: str  # the plan the organizer is looking at, so that a newer one is never applied by mistake


class ConstraintConflict(BaseModel):
    """Mandatory requirements that cannot all be kept, or one that cannot be kept in this room."""

    code: str
    message: str
    constraintIds: List[str] = Field(default_factory=list)
    guests: List[str] = Field(default_factory=list)
    tables: List[str] = Field(default_factory=list)
    suggestion: str = ""


class ConstraintReview(BaseModel):
    ready: bool
    conflicts: List[ConstraintConflict] = Field(default_factory=list)
    incomplete: List[str] = Field(default_factory=list)    # places the organizer still has to mark
    needsReview: List[str] = Field(default_factory=list)   # words only, and "must" from guests
    noPriority: int = 0                                    # preferences that use the default


class ConstraintList(BaseModel):
    constraints: List[Constraint]
    review: ConstraintReview


class PreferenceMiss(BaseModel):
    constraintId: str
    description: str
    source: str
    guests: List[str] = Field(default_factory=list)
    reason: str


class PriorityResult(BaseModel):
    satisfied: int = 0
    unsatisfied: int = 0
    missed: List[PreferenceMiss] = Field(default_factory=list)  # the first ones; unsatisfied has them all


class PlanMove(BaseModel):
    guestId: str
    name: str
    fromTable: str
    toTable: str
    reason: str


class SolverStage(BaseModel):
    """One step of the ordered optimisation. Each step may not make an earlier one worse."""

    name: str
    missed: int      # what is left over, 0 is perfect
    proven: bool     # True only when the solver proved that nothing better exists


class OptimizationReport(BaseModel):
    summary: str = ""
    guestsConsidered: int = 0
    guestsAssigned: int = 0
    guestsNotAssigned: int = 0
    hardChecked: int = 0
    hardSatisfied: int = 0
    hardConflicts: List[ConstraintConflict] = Field(default_factory=list)
    high: PriorityResult = Field(default_factory=PriorityResult)
    medium: PriorityResult = Field(default_factory=PriorityResult)
    low: PriorityResult = Field(default_factory=PriorityResult)
    moves: List[PlanMove] = Field(default_factory=list)
    incomplete: List[str] = Field(default_factory=list)
    needsReview: List[str] = Field(default_factory=list)
    stages: List[SolverStage] = Field(default_factory=list)
    provenBest: bool = False
    seatsHeld: bool = False  # the best plan with the seated guests where they are; if everybody may move, a better one may exist
    tieBreak: str = "balanced"


class OptimizationRequest(BaseModel):
    preserveExisting: bool = True
    maxTimeSeconds: float = Field(default=6.0, ge=1.0, le=30.0)
    priorities: Optional[Priorities] = None  # empty means: as chosen last time
    previewOnly: bool = False  # True computes a proposed arrangement without modifying saved assignments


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


class RuleMiss(BaseModel):
    guestId: str
    name: str
    table: str
    text: str


class RuleResult(BaseModel):
    """One line of the rule check. Numbers match docs/hall-seating-rules.pdf."""

    rule: int
    text: str
    met: int
    total: int
    missed: List[RuleMiss] = Field(default_factory=list)


class Reason(BaseModel):
    rule: int
    ok: bool
    text: str


class WhyHere(BaseModel):
    guestId: str
    seated: bool
    summary: str
    reasons: List[Reason] = Field(default_factory=list)


class OptimizationResult(BaseModel):
    resultId: str
    eventId: str
    status: Literal["OPTIMAL", "FEASIBLE", "INFEASIBLE", "UNKNOWN"]
    solver: str = "Google OR-Tools CP-SAT"
    problems: List[PlanProblem] = Field(default_factory=list)
    assignments: List[OptimizationAssignment] = Field(default_factory=list)
    unassignedGuests: List[Dict[str, Any]] = Field(default_factory=list)
    movedGuests: List[MovedGuest] = Field(default_factory=list)
    newlySeated: List[MovedGuest] = Field(default_factory=list)  # had no chair before
    stillOpen: List[str] = Field(default_factory=list)  # what could not be improved for the guests who changed
    tableOccupancy: List[TableOccupancy] = Field(default_factory=list)
    hardViolations: List[ConflictItem] = Field(default_factory=list)
    softSatisfactionPercent: float = 0.0
    capacityUtilizationPercent: float = 0.0
    totalSeats: int = 0
    totalGuests: int = 0
    assignedCount: int = 0
    guestsMovedCount: int = 0
    explanations: List[str] = Field(default_factory=list)
    report: Optional[OptimizationReport] = None
    preview: bool = False       # a proposal: the saved seats are still the old ones
    applied: bool = False
    dismissed: bool = False
    layoutVersion: int = 0      # the room this plan was made for
    startedAt: str = ""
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


class SeatChange(BaseModel):
    """One guest whose seat no longer fits the guest list."""

    guestId: str
    name: str
    code: Literal["NO_CHAIR", "NOT_COMING", "NO_REPLY", "RULE", "NEW_NEEDS"]
    text: str


class PlanStatus(BaseModel):
    canPublish: bool
    problems: List[PlanProblem] = Field(default_factory=list)
    seated: int = 0
    toSeat: int = 0
    waitingForReply: int = 0
    totalSeats: int = 0
    changedSincePublish: bool = False
    changes: List[SeatChange] = Field(default_factory=list)  # the first few; changeCount has them all
    changeCount: int = 0
    warnings: List[str] = Field(default_factory=list)  # worth knowing, but they do not stop the plan
    reminderState: Literal["none", "required", "ignored", "deleted"] = "none"
    reminderMessage: Optional[str] = None
    unappliedCount: int = 0
    needsCorrection: bool = False  # the seats are kept, but they break something mandatory


# ── Accounts ──────────────────────────────────────────────────────────────────
def _clean_email(value: str) -> str:
    value = value.strip().lower()
    if not re.fullmatch(r"[^@\s#]+@[^@\s#]+\.[^@\s#]+", value):
        raise ValueError("Please enter a valid email address.")
    return value


def _strong_password(value: str) -> str:
    """The same five rules the sign-up page shows while you type."""
    if len(value) < 12 or not all(re.search(p, value) for p in (r"[A-Z]", r"[a-z]", r"\d", r"[^A-Za-z0-9]")):
        raise ValueError("The password needs at least 12 characters, with a capital letter, a small letter, a number and a symbol.")
    return value


Email = Annotated[str, Field(max_length=200), AfterValidator(_clean_email)]
NewPassword = Annotated[str, Field(max_length=200), AfterValidator(_strong_password)]


class RegisterRequest(BaseModel):
    fullName: str = Field(..., min_length=2, max_length=100)
    email: Email
    password: NewPassword


class LoginRequest(BaseModel):
    """Organizers sign in with their email, couples with the username they were given."""
    username: str = Field(..., min_length=1, max_length=200, validation_alias=AliasChoices("username", "email"))
    password: str = Field(..., min_length=1, max_length=200)
    rememberMe: bool = False


class EmailRequest(BaseModel):
    email: Email


class ResetPasswordRequest(BaseModel):
    email: Email
    otp: str = Field(..., pattern=r"^\d{6}$")
    newPassword: NewPassword


class GoogleReturn(BaseModel):
    code: str = Field(..., min_length=1, max_length=2000)
    state: str = Field(..., min_length=1, max_length=2000)
    rememberMe: bool = False


class CoupleLoginRequest(BaseModel):
    # No @, so that a couple's login can never take the place of somebody's email account
    username: str = Field(..., min_length=3, max_length=100, pattern=r"^[A-Za-z0-9._+-]+$")


class User(BaseModel):
    username: str
    name: str
    role: Literal["organizer", "couple"]
    weddingId: Optional[str] = None  # a couple belongs to exactly one wedding
    passwordHash: str  # empty for people who only use Google
    emailVerified: bool = False  # true once Google or a code sent by email has proved who owns the address
    stamp: str  # changes with the password, which signs out old sessions
    failedLogins: int = 0
    lockedUntil: int = 0


# ── Multilingual AI Assistant ─────────────────────────────────────────────────
AssistantLanguage = Literal[
    "auto", "en", "ta", "hi", "te", "kn", "ml", "mr", "bn", "gu", "pa"
]


class AssistantChatRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=2000)
    preferredLanguage: AssistantLanguage = "auto"
    eventId: Optional[str] = None
    currentPath: Optional[str] = Field(default=None, max_length=300)  # the page they are looking at


class SpeakRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=2500)


class AssistantActionConfirmRequest(BaseModel):
    approve: bool = True


class AssistantPendingAction(BaseModel):
    actionId: str
    kind: Literal[
        "create_wedding",
        "create_sample_wedding",
        "create_event",
        "create_venue",
        "add_guest",
        "update_attendance",
        "update_guest_details",
        "seating_plan",
        "delete_guest",
    ]
    risk: Literal["medium", "high"]
    title: str
    summary: str
    impact: List[str] = Field(default_factory=list)
    warnings: List[str] = Field(default_factory=list)
    payload: Dict[str, Any] = Field(default_factory=dict)
    status: Literal["pending", "approved", "cancelled", "expired"] = "pending"
    createdAt: str
    expiresAt: int


class AssistantMessage(BaseModel):
    id: str
    role: Literal["user", "assistant"]
    content: str
    language: str = "auto"
    toolTrace: List[str] = Field(default_factory=list)
    pendingAction: Optional[AssistantPendingAction] = None
    links: List[Dict[str, str]] = Field(default_factory=list)  # {"label", "to"}: buttons that open the right screen
    suggestions: List[str] = Field(default_factory=list)  # questions to ask next
    createdAt: str

