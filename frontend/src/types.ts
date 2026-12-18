export type ComfortZoneType =
  | 'indoor'
  | 'outdoor_exposed'
  | 'covered'
  | 'sheltered'
  | 'heated'
  | 'wind_exposed'
  | 'protected_route';

export type AttendanceStatus =
  | 'expected'
  | 'confirmed'
  | 'declined'
  | 'not_responded'
  | 'manually_estimated';

export type VehicleMode = 'car' | 'two_wheeler' | 'bus' | 'taxi' | 'none';

export type TemplateType =
  | 'two_block'
  | 'round_table'
  | 'long_table'
  | 'u_shape'
  | 'semi_circular'
  | 'lounge'
  | 'mixed';

export type ObjectType =
  | 'chair'
  | 'round_table'
  | 'rect_table'
  | 'square_table'
  | 'sofa'
  | 'armchair'
  | 'stage'
  | 'aisle'
  | 'buffet'
  | 'entrance'
  | 'exit'
  | 'parking_zone'
  | 'comfort_zone'
  | 'heater'
  | 'mandap_or_focal';

export type VenuePaletteTheme = 'sage_blush' | 'ivory_gold' | 'sky_marigold' | 'peach_coral';
export type GroundStyle = 'ivory_hall' | 'garden_lawn';

export interface Wedding {
  weddingId: string;
  name: string;
  coupleOrFamilyNames?: string;
  startDate: string;
  endDate: string;
  organizerName: string;
  organizerEmail?: string;
  description?: string;
  customGroupLabels: string[];
  createdAt: string;
  updatedAt: string;
}

export interface EventItem {
  eventId: string;
  weddingId: string;
  name: string;
  eventType: string;
  date: string;
  startTime: string;
  endTime: string;
  description?: string;
  venueId?: string;
  expectedAttendance: number;
  rsvpEnabled: boolean;
  status: 'draft' | 'planned' | 'optimized' | 'finalized';
  activeLayoutId?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ComfortPreferences {
  preferSheltered: boolean;
  preferShortWalk: boolean;
  preferNearIndoor: boolean;
}

export interface Guest {
  guestId: string;
  weddingId: string;
  name: string;
  phone?: string;
  familyGroupId?: string;
  familyGroupName?: string;
  category: string;
  ageCategory?: 'adult' | 'elderly' | 'child';
  requiresAccessibleSeat: boolean;
  accessibilityNotes?: string;
  comfortPreferences: ComfortPreferences;
  incompatibleGuestIds: string[];
  preferredCompanionIds: string[];
  reservedZoneOrNote?: string;
  createdAt: string;
}

export interface EventGuest {
  eventId: string;
  guestId: string;
  attendingStatus: AttendanceStatus;
  vehicleMode?: VehicleMode | null;
  seatingNotes?: string;
  rsvpToken: string;
  updatedAt: string;
}

export interface ParkingCapacity {
  car: number;
  twoWheeler: number;
  bus: number;
  van: number;
  accessible: number;
  vip: number;
  valet: number;
  overflow: number;
}

export interface VenueZone {
  zoneId: string;
  name: string;
  zoneType: string;
  comfortType: ComfortZoneType;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Venue {
  venueId: string;
  weddingId: string;
  name: string;
  venueType: string;
  widthFt: number;
  lengthFt: number;
  classification: 'indoor' | 'outdoor' | 'hybrid';
  seatingCapacity: number;
  floorsOrSections: number;
  accessibilitySummary?: string;
  zones: VenueZone[];
  parkingCapacity: ParkingCapacity;
  createdAt: string;
  updatedAt: string;
}

export interface SeatNode {
  seatId: string;
  label: string;
  relX: number;
  relY: number;
  isAccessible: boolean;
  reservedForGuestId?: string | null;
}

export interface LayoutObject {
  objectId: string;
  type: ObjectType;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
  zoneId?: string | null;
  comfortType: ComfortZoneType;
  capacity: number;
  seats: SeatNode[];
  metadata?: Record<string, unknown>;
}

export interface Layout {
  layoutId: string;
  eventId: string;
  weddingId: string;
  venueId?: string | null;
  canvasWidth: number;
  canvasHeight: number;
  templateUsed?: string | null;
  objects: LayoutObject[];
  assignments: Record<string, string>;
  version: number;
  updatedAt: string;
}

export interface LayoutVersion {
  versionId: string;
  layoutId: string;
  eventId: string;
  versionNumber: number;
  note: string;
  snapshot: Layout;
  createdAt: string;
}

export interface ConflictItem {
  severity: 'hard' | 'soft' | 'warning';
  code: string;
  message: string;
  guestIds: string[];
  objectIds: string[];
}

export interface OptimizationStage {
  stage: string;
  label: string;
  status: 'passed' | 'warning' | 'failed';
  summary: string;
  durationMs: number;
}

export interface OptimizationAssignment {
  seatId: string;
  seatLabel: string;
  objectId: string;
  objectLabel: string;
  guestId: string;
  guestName: string;
  familyGroupName?: string;
  movedFromSeatId?: string | null;
}

export interface OptimizationResult {
  resultId: string;
  eventId: string;
  layoutId: string;
  status: 'OPTIMAL' | 'FEASIBLE' | 'INFEASIBLE' | 'ERROR';
  solver: string;
  stages: OptimizationStage[];
  assignments: OptimizationAssignment[];
  unassignedGuests: { guestId: string; name: string; reason: string }[];
  hardViolations: ConflictItem[];
  softSatisfactionPercent: number;
  capacityUtilizationPercent: number;
  totalSeats: number;
  assignedCount: number;
  guestsMovedCount: number;
  explanations: string[];
  suggestedAlternatives: string[];
  solveDurationMs: number;
  createdAt: string;
}

export interface VehicleEstimates {
  cars: number;
  twoWheelers: number;
  buses: number;
  vans: number;
  accessibleNeeded: number;
  vipNeeded: number;
}

export interface ParkingConfig {
  parkingId: string;
  eventId: string;
  venueId?: string | null;
  expectedGuests: number;
  vehicleEstimates: VehicleEstimates;
  useRsvpVehicleData: boolean;
  notes?: string;
  updatedAt: string;
}

export interface ParkingAnalysis {
  eventId: string;
  venueId?: string | null;
  venueName?: string | null;
  capacity: ParkingCapacity;
  directDemand: VehicleEstimates;
  overlappingEvents: {
    eventId: string;
    name: string;
    timeSlot: string;
    addedCars: number;
    addedTwoWheelers: number;
  }[];
  combinedDemand: VehicleEstimates;
  remainingSpaces: Record<string, number>;
  utilizationPercent: Record<string, number>;
  warnings: { severity: 'critical' | 'warning' | 'info'; code: string; message: string }[];
}

export interface WeddingOverview {
  wedding: Wedding;
  totalEvents: number;
  totalGuests: number;
  totalVenues: number;
  events: {
    event: EventItem;
    totalSeats: number;
    assignedSeats: number;
    attendingCount: number;
    hasOptimization: boolean;
    optimizationStatus?: string | null;
  }[];
  venues: Venue[];
  pendingSetup: string[];
}
