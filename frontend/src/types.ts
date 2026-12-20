/** Shapes of the data the server sends. Mirrors backend/app/models.py. */
export type ComfortType = 'indoor' | 'outdoor_exposed' | 'covered' | 'sheltered' | 'heated' | 'wind_exposed' | 'protected_route';
export type Answer = 'expected' | 'confirmed' | 'declined' | 'not_responded' | 'manually_estimated';
export type VehicleMode = 'car' | 'two_wheeler' | 'bus' | 'taxi' | 'other' | 'none';
export type Age = 'adult' | 'elderly' | 'child';
export type Gender = 'female' | 'male';
export type TemplateType = 'two_block' | 'round_table' | 'long_table' | 'u_shape' | 'semi_circular' | 'lounge' | 'mixed';
export type ObjectType =
  | 'chair' | 'round_table' | 'rect_table' | 'square_table' | 'sofa' | 'armchair' | 'stage' | 'aisle' | 'buffet'
  | 'entrance' | 'exit' | 'parking_zone' | 'comfort_zone' | 'heater' | 'mandap_or_focal' | 'restroom';
export type Level = 'off' | 'low' | 'normal' | 'high';

export interface User { username: string; name: string; role: 'organizer' | 'couple'; weddingId: string | null }
/** The sign-in pages ask for isVerified. It is always true: nobody has to confirm their email before starting. */
export interface AuthUser extends User { isVerified?: true }
export interface SignInWays { googleOAuthConfigured: boolean; emailOtpConfigured: boolean }
export interface Session { token: string; user: User; weddingId?: string }

/** Do guests answer an invitation, or does the organizer have a finished list? */
export type GuestSource = 'ask' | 'list';
export interface Wedding {
  weddingId: string; name: string; coupleOrFamilyNames: string | null; startDate: string; endDate: string; organizerName: string;
  organizerEmail: string | null; description: string | null; inviteGreeting?: string | null; inviteMessage: string | null; customGroupLabels: string[];
  guestSource: GuestSource;
}

export interface EventItem {
  eventId: string; weddingId: string; name: string; eventType: string; date: string; startTime: string; endTime: string;
  description: string | null; venueId: string | null; expectedAttendance: number; rsvpEnabled: boolean; seatUnconfirmed: boolean;
  status: 'draft' | 'optimized' | 'published'; publishedVersion: number; publishedAt: string | null;
  priorities?: Priorities; rules?: SeatRule[]; customRules?: CustomOrganiserRule[]; rulesCheckedAt?: string;
}

/** must is mandatory, the others are wishes. They are served in this order, and a lower one never wins over a higher one. */
export type Importance = 'must' | 'high' | 'medium' | 'low';
export type WishKey = 'warm' | 'family' | 'nearStage' | 'nearEntrance' | 'nearRestroom' | 'quiet';
/** What guests may ask for themselves. Left out means: not answered. */
export interface GuestWishes { nearStage?: boolean | null; nearEntrance?: boolean | null; nearRestroom?: boolean | null; quiet?: boolean | null; importance?: Partial<Record<WishKey, Importance>> }

export type Place = 'stage' | 'entrance' | 'restroom';
/** A whole group, such as "Friends" or CLOSE_FAMILY, or one family. */
export interface RuleSide { kind: 'group' | 'family'; value: string }
export const CLOSE_FAMILY = '@close';
/** A rule the organizer adds. near and together are tried, apart and table always hold. */
export interface SeatRule { ruleId: string; kind: 'near' | 'together' | 'apart' | 'table'; who: RuleSide; other?: RuleSide | null; place?: Place | null; tableId?: string | null; importance?: Importance | null; enabled?: boolean }

export interface CustomOrganiserRule {
  ruleId: string;
  name: string;
  description: string;
  targetType: 'guest' | 'group' | 'family' | 'vip' | 'elderly';
  targetValue: string;
  action: 'near_stage' | 'near_entrance' | 'near_restroom' | 'quiet' | 'sit_at_table' | 'reserve_table' | 'apart_from_guest' | 'avoid_area' | 'custom';
  actionTargetId?: string | null;
  priority: 'must' | 'high' | 'normal' | 'low';
  enabled: boolean;
}

export interface CustomConstraint {
  constraintId: string;
  text: string;
  resolved: boolean;
  action?: 'near_stage' | 'near_entrance' | 'near_restroom' | 'quiet' | 'warm' | 'sit_at_table' | 'avoid_table' | 'with_guest' | 'apart_from_guest' | null;
  targetId?: string | null;
  eventId?: string | null;
  importance?: Importance | null;
}

export interface ParkingCapacity { car: number; twoWheeler: number; bus: number; van: number; accessible: number; vip: number; valet: number; overflow: number }

export interface Venue {
  venueId: string; name: string; address: string | null; venueType: string; widthFt: number; lengthFt: number;
  classification: 'indoor' | 'outdoor' | 'hybrid'; seatingCapacity: number; accessibilitySummary: string | null; parkingCapacity: ParkingCapacity;
}

export interface Guest {
  guestId: string; weddingId: string; partyId: string | null; name: string; phone: string | null; familyGroupId: string | null;
  familyGroupName: string | null; category: string; relationship: string | null; ageCategory: Age | null; gender: Gender | null;
  isCloseFamily: boolean; requiresAccessibleSeat: boolean; accessibilityNotes: string | null; comfortPreferences: { preferSheltered: boolean; preferShortWalk: boolean; preferNearIndoor: boolean; preferNearRestroom?: boolean; preferNearEntrance?: boolean; preferNearStage?: boolean; preferQuiet?: boolean };
  incompatibleGuestIds: string[]; preferredCompanionIds: string[]; customConstraints?: CustomConstraint[]; importance?: Record<string, Importance>;
  attendance: Record<string, { attendingStatus: Answer; vehicleMode: VehicleMode | null; seatingNotes: string | null }>;
}

/** The made-up guests in the home page pictures. */
export interface DemoGuest {
  guestId: string; weddingId: string; name: string; familyGroupId?: string; familyGroupName?: string; category: string; ageCategory?: Age;
  requiresAccessibleSeat: boolean; comfortPreferences: Guest['comfortPreferences']; incompatibleGuestIds: string[]; preferredCompanionIds: string[]; createdAt: string;
}

export interface Party {
  partyId: string; reference: string; primaryGuest: string; attending: boolean; eventIds: string[]; vehicle: PartyVehicle;
  members: { guestId: string; name: string; ageCategory: Age | null; requiresAccessibleSeat: boolean }[];
  contactPhone: string | null; separationRequest: string | null; possibleDuplicate: boolean; createdAt: string; updatedAt: string;
}

export interface PartyVehicle { mode: VehicleMode; count: number; parkingRequired: boolean; accessibleTransport: boolean }
export interface Attendee {
  guestId?: string | null; name: string; ageCategory: Age; gender?: Gender | null; relationship?: string | null; requiresAccessibleSeat: boolean; accessibilityNotes?: string | null;
}
export interface FamilyReply {
  attending: boolean; eventIds: string[]; contactPhone: string | null; attendees: Attendee[]; vehicle: PartyVehicle;
  preferences: { warmZone: boolean; familyTogether: boolean } & GuestWishes; separationRequest: string | null;
}
export interface PublicWedding { coupleNames: string; startDate: string; endDate: string; greeting?: string | null; message: string | null }
export interface PublicEvent { eventId: string; name: string; date: string; startTime: string; endTime: string; venue: { name: string; address: string | null } | null }
export interface Receipt { reference: string; primaryGuest: string; attending: boolean; attendeeCount: number; editToken: string }

export interface Seat { seatId: string; label: string; relX: number; relY: number; isAccessible: boolean; reservedForGuestId?: string | null }
export interface RoomObject {
  objectId: string; type: ObjectType; label: string; x: number; y: number; width: number; height: number; rotation: number;
  comfortType: ComfortType; capacity: number; wheelchairFriendly?: boolean; seats: Seat[]; zoneId?: string | null; metadata?: Record<string, unknown>;
}
export interface Room {
  eventId: string; canvasWidth: number; canvasHeight: number; templateUsed: string | null; objects: RoomObject[];
  assignments: Record<string, string>; version: number;
}
export interface RoomVersion { versionId: string; versionNumber: number; note: string; createdAt: string; seats: number; seated: number }

export interface Conflict { severity: 'hard' | 'soft' | 'warning'; code: string; message: string; guestIds: string[] }
export interface Problem { code: string; message: string; guests: string[]; canAutoFix: boolean }
/** One line of the rule check, and why one guest sits where they do. Rule numbers are those of docs/hall-seating-rules.pdf. */
export interface RuleResult { rule: number; text: string; met: number; total: number; missed: { guestId: string; name: string; table: string; text: string }[] }
export interface WhyHere { guestId: string; seated: boolean; summary: string; reasons: { rule: number; ok: boolean; text: string }[] }
/** One guest whose seat no longer fits the guest list. */
export interface SeatChange { guestId: string; name: string; code: 'NO_CHAIR' | 'NOT_COMING' | 'NO_REPLY' | 'RULE' | 'NEW_NEEDS'; text: string }
export interface PlanStatus {
  changes?: SeatChange[]; changeCount?: number; warnings?: string[];
  canPublish: boolean; problems: Problem[]; seated: number; toSeat: number; waitingForReply: number; totalSeats: number; changedSincePublish: boolean;
  reminderState?: 'none' | 'required' | 'ignored' | 'deleted';
  reminderMessage?: string | null;
  unappliedCount?: number;
  needsCorrection?: boolean; // the seats are kept, but they break something mandatory
}
interface Moved { guestId: string; name: string; fromTable: string; toTable: string }
export interface OptimizationAssignment { seatId: string; seatLabel: string; objectId: string; objectLabel: string; guestId: string; guestName: string; familyGroupName?: string | null }
/** One entry of the list of everything that decides where people sit. */
export interface Requirement {
  constraintId: string; ref: string; source: 'organizer' | 'list' | 'qr' | 'reply' | 'organizer_rule' | 'global' | 'venue'; category: string; description: string;
  type: 'HARD' | 'SOFT'; priority: 'HIGH' | 'MEDIUM' | 'LOW' | null; priorityChosen: boolean; guestIds: string[]; applied: boolean; verified: boolean; active: boolean;
}
export interface RequirementConflict { code: string; message: string; suggestion: string; constraintIds: string[]; guests: string[]; tables: string[] }
export interface RequirementList { constraints: Requirement[]; review: { ready: boolean; conflicts: RequirementConflict[]; incomplete: string[]; needsReview: string[]; noPriority: number } }
export interface PriorityResult { satisfied: number; unsatisfied: number; missed: { constraintId: string; description: string; source: string; guests: string[]; reason: string }[] }
export interface PlanReport {
  summary: string; hardChecked: number; hardSatisfied: number; hardConflicts: RequirementConflict[]; high: PriorityResult; medium: PriorityResult; low: PriorityResult;
  moves: (Moved & { reason: string })[]; incomplete: string[]; needsReview: string[]; provenBest: boolean; seatsHeld?: boolean;
}
export interface PlanResult {
  resultId: string; report?: PlanReport | null;
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'UNKNOWN'; problems: Problem[]; movedGuests: Moved[]; newlySeated: Moved[]; stillOpen: string[];
  explanations: string[]; totalGuests: number; assignedCount: number; guestsMovedCount: number; solveDurationMs: number;
  assignments?: OptimizationAssignment[];
  unassignedGuests?: { guestId: string; name: string }[];
  tableOccupancy?: { objectId: string; label: string; seated: number; capacity: number }[];
  softSatisfactionPercent?: number;
}
export interface Job { jobId: string; status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED'; step: string; error: string | null; result: PlanResult | null }
export interface Priorities {
  familyTogether: Level; warmSeats: Level; shortWalk: Level; hostsNearStage: Level; keepSeats: Level;
  prioritiseVip?: boolean;
  wheelchairAtOrganizerLocations?: boolean;
  prioritiseElderlyComfort?: boolean;
  elderlyWarmAreas?: boolean;
  respectExplicitFamilyGroups?: boolean;
  accessibleNearFacilities?: boolean;
  reserveDesignatedAreas?: boolean;
  respectCapacity?: boolean;
  avoidRestrictedAreas?: boolean;
  defaultWish?: 'high' | 'medium' | 'low';
  tieBreak?: 'balanced' | 'guests' | 'organizer';
}

export interface Vehicles { cars: number; twoWheelers: number; buses: number; vans: number; accessibleNeeded: number; vipNeeded: number }
export interface ParkingConfig { vehicleEstimates: Vehicles; useRsvpVehicleData: boolean; notes: string | null }
export interface ParkingAnalysis {
  venueName: string | null; capacity: ParkingCapacity; fromReplies: Vehicles; combinedDemand: Vehicles; remainingSpaces: Record<string, number>;
  overlappingEvents: { eventId: string; name: string; timeSlot: string; addedCars: number; addedTwoWheelers: number }[];
  warnings: { severity: 'critical' | 'warning' | 'info'; code: string; message: string }[];
}

export interface PlanSheet {
  wedding: { name: string; coupleNames: string | null }; event: { eventId: string; name: string; date: string; startTime: string; endTime: string };
  restrooms?: { label: string; wheelchairFriendly: boolean; closest: string[] }[];
  venue: { name: string; address: string | null } | null; seated: number; published: boolean; publishedAt: string | null;
  tables: { objectId: string; label: string; capacity: number; warm: boolean; guests: { name: string; family: string | null; seat: string; accessible: boolean; age: Age | null }[] }[];
}

export interface EventRow {
  event: EventItem; people: { confirmed: number; declined: number; waiting: number }; ages: Record<Age, number>; agesWaiting?: Record<Age, number>;
  accessible: { needed: number; available: number }; vehicles: Vehicles; totalSeats: number; toSeat: number; plan: PlanStatus | null;
}
export interface Overview {
  wedding: Wedding; events: EventRow[]; venues: Venue[]; totalGuests: number; totalFamilies: number;
  untoldFamilies?: number; duplicates?: number; // only for the organizer
  steps: { key: string; title: string; hint: string; done: boolean; link: string }[];
}

/** What an uploaded guest list holds, before anything is saved. */
export interface ListRow { row: number; name: string; familyGroupName: string | null; ageCategory: Age; match: { guestId: string; name: string; familyGroupName: string | null } | null }
export interface CheckedList { rows: ListRow[]; errors: string[]; errorCount: number; notes: string[] }
export interface GuestDetails { guestId: string; category?: string; isCloseFamily?: boolean; requiresAccessibleSeat?: boolean; preferNearRestroom?: boolean; preferNearEntrance?: boolean; preferNearStage?: boolean }
interface Listed { guestId: string; name: string; familyGroupName: string | null; ageCategory: Age | null; replied: boolean }
/** Two entries in the guest list that may be one person. */
export interface TwicePair { keep: Listed; drop: Listed; sure: boolean }

export type AssistantLanguage = 'auto' | 'en' | 'ta' | 'hi' | 'te' | 'kn' | 'ml' | 'mr' | 'bn' | 'gu' | 'pa';
export interface AssistantPendingAction {
  actionId: string;
  kind:
    | 'create_wedding'
    | 'create_sample_wedding'
    | 'create_event'
    | 'create_venue'
    | 'add_guest'
    | 'update_attendance'
    | 'update_guest_details'
    | 'seating_plan'
    | 'delete_guest';
  risk: 'medium' | 'high';
  title: string;
  summary: string;
  impact: string[];
  warnings: string[];
  status: 'pending' | 'approved' | 'cancelled' | 'expired';
}
export interface AssistantMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  language: string;
  toolTrace: string[];
  pendingAction?: AssistantPendingAction | null;
  links?: AssistantLink[];
  suggestions?: string[];
  createdAt: string;
}
/** A button under an answer that opens the right screen. */
export interface AssistantLink { label: string; to: string }
export interface AssistantWelcome { text: string; links: AssistantLink[]; suggestions: string[] }
/** canPrepare: an AI model is set up that can prepare changes and answer in other languages. */
export interface AssistantStatus { configured: boolean; canPrepare: boolean; voiceConfigured: boolean }
