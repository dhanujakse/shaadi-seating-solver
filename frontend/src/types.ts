/** Shapes of the data the server sends. Mirrors backend/app/models.py. */
export type ComfortType = 'indoor' | 'outdoor_exposed' | 'covered' | 'sheltered' | 'heated' | 'wind_exposed' | 'protected_route';
export type Answer = 'expected' | 'confirmed' | 'declined' | 'not_responded' | 'manually_estimated';
export type VehicleMode = 'car' | 'two_wheeler' | 'bus' | 'taxi' | 'other' | 'none';
export type Age = 'adult' | 'elderly' | 'child';
export type TemplateType = 'two_block' | 'round_table' | 'long_table' | 'u_shape' | 'semi_circular' | 'lounge' | 'mixed';
export type ObjectType =
  | 'chair' | 'round_table' | 'rect_table' | 'square_table' | 'sofa' | 'armchair' | 'stage' | 'aisle' | 'buffet'
  | 'entrance' | 'exit' | 'parking_zone' | 'comfort_zone' | 'heater' | 'mandap_or_focal';
export type Level = 'off' | 'low' | 'normal' | 'high';

export interface User { username: string; name: string; role: 'organizer' | 'couple'; weddingId: string | null }
export interface Session { token: string; user: User; weddingId?: string }

export interface Wedding {
  weddingId: string; name: string; coupleOrFamilyNames: string | null; startDate: string; endDate: string; organizerName: string;
  organizerEmail: string | null; description: string | null; inviteMessage: string | null; customGroupLabels: string[];
}

export interface EventItem {
  eventId: string; weddingId: string; name: string; eventType: string; date: string; startTime: string; endTime: string;
  description: string | null; venueId: string | null; expectedAttendance: number; rsvpEnabled: boolean; seatUnconfirmed: boolean;
  status: 'draft' | 'optimized' | 'published'; publishedVersion: number; publishedAt: string | null;
}

export interface ParkingCapacity { car: number; twoWheeler: number; bus: number; van: number; accessible: number; vip: number; valet: number; overflow: number }

export interface Venue {
  venueId: string; name: string; address: string | null; venueType: string; widthFt: number; lengthFt: number;
  classification: 'indoor' | 'outdoor' | 'hybrid'; seatingCapacity: number; accessibilitySummary: string | null; parkingCapacity: ParkingCapacity;
}

export interface Guest {
  guestId: string; weddingId: string; partyId: string | null; name: string; phone: string | null; familyGroupId: string | null;
  familyGroupName: string | null; category: string; relationship: string | null; ageCategory: Age | null; requiresAccessibleSeat: boolean;
  accessibilityNotes: string | null; comfortPreferences: { preferSheltered: boolean; preferShortWalk: boolean; preferNearIndoor: boolean };
  incompatibleGuestIds: string[]; preferredCompanionIds: string[];
  attendance: Record<string, { attendingStatus: Answer; vehicleMode: VehicleMode | null; seatingNotes: string | null }>;
}

export interface Party {
  partyId: string; reference: string; primaryGuest: string; attending: boolean; eventIds: string[]; vehicle: PartyVehicle;
  members: { guestId: string; name: string; ageCategory: Age | null; requiresAccessibleSeat: boolean }[];
  contactPhone: string | null; separationRequest: string | null; possibleDuplicate: boolean; createdAt: string; updatedAt: string;
}

export interface PartyVehicle { mode: VehicleMode; count: number; parkingRequired: boolean; accessibleTransport: boolean }
export interface Attendee {
  guestId?: string | null; name: string; ageCategory: Age; relationship?: string | null; requiresAccessibleSeat: boolean; accessibilityNotes?: string | null;
}
export interface FamilyReply {
  attending: boolean; eventIds: string[]; contactPhone: string | null; attendees: Attendee[]; vehicle: PartyVehicle;
  preferences: { warmZone: boolean; familyTogether: boolean }; separationRequest: string | null;
}
export interface PublicWedding { coupleNames: string; startDate: string; endDate: string; message: string | null }
export interface PublicEvent { eventId: string; name: string; date: string; startTime: string; endTime: string; venue: { name: string; address: string | null } | null }
export interface Receipt { reference: string; primaryGuest: string; attending: boolean; attendeeCount: number; editToken: string }

export interface Seat { seatId: string; label: string; relX: number; relY: number; isAccessible: boolean; reservedForGuestId?: string | null }
export interface RoomObject {
  objectId: string; type: ObjectType; label: string; x: number; y: number; width: number; height: number; rotation: number;
  comfortType: ComfortType; capacity: number; seats: Seat[]; zoneId?: string | null; metadata?: Record<string, unknown>;
}
export interface Room {
  eventId: string; canvasWidth: number; canvasHeight: number; templateUsed: string | null; objects: RoomObject[];
  assignments: Record<string, string>; version: number;
}
export interface RoomVersion { versionId: string; versionNumber: number; note: string; createdAt: string; seats: number; seated: number }

export interface Conflict { severity: 'hard' | 'soft' | 'warning'; code: string; message: string; guestIds: string[] }
export interface Problem { code: string; message: string; guests: string[]; canAutoFix: boolean }
export interface PlanStatus {
  canPublish: boolean; problems: Problem[]; seated: number; toSeat: number; waitingForReply: number; totalSeats: number; changedSincePublish: boolean;
}
export interface PlanResult {
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'UNKNOWN'; problems: Problem[]; movedGuests: { guestId: string; name: string; fromTable: string; toTable: string }[];
  explanations: string[]; totalGuests: number; assignedCount: number; guestsMovedCount: number; solveDurationMs: number;
}
export interface Job { jobId: string; status: 'QUEUED' | 'RUNNING' | 'SUCCEEDED' | 'FAILED'; step: string; error: string | null; result: PlanResult | null }
export interface Priorities { familyTogether: Level; warmSeats: Level; shortWalk: Level; keepSeats: Level }

export interface Vehicles { cars: number; twoWheelers: number; buses: number; vans: number; accessibleNeeded: number; vipNeeded: number }
export interface ParkingConfig { vehicleEstimates: Vehicles; useRsvpVehicleData: boolean; notes: string | null }
export interface ParkingAnalysis {
  venueName: string | null; capacity: ParkingCapacity; fromReplies: Vehicles; combinedDemand: Vehicles; remainingSpaces: Record<string, number>;
  overlappingEvents: { eventId: string; name: string; timeSlot: string; addedCars: number; addedTwoWheelers: number }[];
  warnings: { severity: 'critical' | 'warning' | 'info'; code: string; message: string }[];
}

export interface PlanSheet {
  wedding: { name: string; coupleNames: string | null }; event: { eventId: string; name: string; date: string; startTime: string; endTime: string };
  venue: { name: string; address: string | null } | null; seated: number; published: boolean; publishedAt: string | null;
  tables: { objectId: string; label: string; capacity: number; warm: boolean; guests: { name: string; family: string | null; seat: string; accessible: boolean; age: Age | null }[] }[];
}

export interface EventRow {
  event: EventItem; people: { confirmed: number; declined: number; waiting: number }; ages: Record<Age, number>;
  accessible: { needed: number; available: number }; vehicles: Vehicles; totalSeats: number; toSeat: number; plan: PlanStatus | null;
}
export interface Overview {
  wedding: Wedding; events: EventRow[]; venues: Venue[]; totalGuests: number; totalFamilies: number;
  steps: { key: string; title: string; hint: string; done: boolean; link: string }[];
}
