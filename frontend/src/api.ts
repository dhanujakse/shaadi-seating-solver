import { localDemoStore } from './localDemoStore';
import type {
  AttendanceStatus,
  EventGuest,
  EventItem,
  Guest,
  Layout,
  LayoutVersion,
  OptimizationResult,
  ParkingAnalysis,
  ParkingConfig,
  TemplateType,
  VehicleEstimates,
  VehicleMode,
  Venue,
  Wedding,
  WeddingOverview,
} from './types';

const API_BASE = import.meta.env.VITE_API_URL || '';

async function request<T>(path: string, init?: RequestInit, fallback?: () => T): Promise<T> {
  try {
    const res = await fetch(`${API_BASE}${path}`, {
      headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
      ...init,
    });
    if (!res.ok) {
      if (fallback && res.status >= 500) {
        return fallback();
      }
      let detail = `Request failed (${res.status})`;
      try {
        const err = await res.json();
        detail = err.detail || detail;
      } catch {
        // ignore json parse failure
      }
      throw new Error(detail);
    }
    return (await res.json()) as T;
  } catch (err) {
    if (fallback) {
      return fallback();
    }
    throw err;
  }
}

export const api = {
  health: () =>
    request<{
      status: string;
      storageBackend: string;
      ortoolsVersion: string;
      awsRegion: string;
    }>(
      '/api/health',
      undefined,
      () => ({
        status: 'frontend-preview',
        storageBackend: 'browser-local',
        ortoolsVersion: 'pending-backend',
        awsRegion: 'frontend-only',
      }),
    ),

  listWeddings: () => request<Wedding[]>('/api/weddings', undefined, () => localDemoStore.listWeddings()),
  getWedding: (id: string) =>
    request<Wedding>(`/api/weddings/${id}`, undefined, () => {
      const w = localDemoStore.getWedding(id);
      if (!w) throw new Error('Celebration not found');
      return w;
    }),
  createWedding: (body: Partial<Wedding>) =>
    request<Wedding>(
      '/api/weddings',
      { method: 'POST', body: JSON.stringify(body) },
      () => localDemoStore.createWedding(body),
    ),
  updateWedding: (id: string, body: Partial<Wedding>) =>
    request<Wedding>(
      `/api/weddings/${id}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      () => localDemoStore.updateWedding(id, body),
    ),
  seedSampleWedding: () =>
    request<Wedding>('/api/weddings/sample', { method: 'POST' }, () => localDemoStore.seedSample()),
  getWeddingOverview: (id: string) =>
    request<WeddingOverview>(
      `/api/weddings/${id}/overview`,
      undefined,
      () => localDemoStore.getOverview(id),
    ),

  listEvents: (weddingId: string) =>
    request<EventItem[]>(
      `/api/weddings/${weddingId}/events`,
      undefined,
      () => localDemoStore.listEvents(weddingId),
    ),
  createEvent: (weddingId: string, body: Partial<EventItem>) =>
    request<EventItem>(
      `/api/weddings/${weddingId}/events`,
      { method: 'POST', body: JSON.stringify(body) },
      () => localDemoStore.createEvent(weddingId, body),
    ),
  updateEvent: (eventId: string, body: Partial<EventItem>) =>
    request<EventItem>(
      `/api/events/${eventId}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      () => localDemoStore.updateEvent(eventId, body),
    ),
  duplicateEvent: (eventId: string, body: { newName?: string; copyLayout?: boolean; copyGuestList?: boolean }) =>
    request<EventItem>(
      `/api/events/${eventId}/duplicate`,
      { method: 'POST', body: JSON.stringify(body) },
      () => localDemoStore.duplicateEvent(eventId, body),
    ),
  deleteEvent: (eventId: string) =>
    request<{ deleted: boolean }>(
      `/api/events/${eventId}`,
      { method: 'DELETE' },
      () => localDemoStore.deleteEvent(eventId),
    ),

  listGuests: (weddingId: string) =>
    request<Guest[]>(
      `/api/weddings/${weddingId}/guests`,
      undefined,
      () => localDemoStore.listGuests(weddingId),
    ),
  createGuest: (weddingId: string, body: Partial<Guest>) =>
    request<Guest>(
      `/api/weddings/${weddingId}/guests`,
      { method: 'POST', body: JSON.stringify(body) },
      () => localDemoStore.createGuest(weddingId, body),
    ),
  bulkCreateGuests: (weddingId: string, guests: Partial<Guest>[]) =>
    request<Guest[]>(
      `/api/weddings/${weddingId}/guests/bulk`,
      { method: 'POST', body: JSON.stringify({ guests }) },
      () => localDemoStore.bulkCreateGuests(weddingId, guests),
    ),
  updateGuest: (guestId: string, body: Partial<Guest>) =>
    request<Guest>(
      `/api/guests/${guestId}`,
      { method: 'PATCH', body: JSON.stringify(body) },
      () => localDemoStore.updateGuest(guestId, body),
    ),
  deleteGuest: (guestId: string) =>
    request<{ deleted: boolean }>(
      `/api/guests/${guestId}`,
      { method: 'DELETE' },
      () => localDemoStore.deleteGuest(guestId),
    ),

  listAttendance: (eventId: string) =>
    request<EventGuest[]>(
      `/api/events/${eventId}/attendance`,
      undefined,
      () => localDemoStore.listAttendance(eventId),
    ),
  updateAttendance: (
    eventId: string,
    updates: { guestId: string; attendingStatus: AttendanceStatus; vehicleMode?: VehicleMode | null; seatingNotes?: string }[],
  ) =>
    request<EventGuest[]>(
      `/api/events/${eventId}/attendance`,
      { method: 'PUT', body: JSON.stringify({ updates }) },
      () => localDemoStore.updateAttendance(eventId, updates),
    ),

  getRsvp: (token: string) =>
    request<{
      eventGuest: EventGuest;
      guest: Guest | null;
      event: EventItem | null;
      wedding: Wedding | null;
      venue: Venue | null;
    }>(`/api/rsvp/${token}`),
  submitRsvp: (
    token: string,
    body: { attendingStatus: 'confirmed' | 'declined'; vehicleMode?: VehicleMode | null; seatingNotes?: string },
  ) =>
    request<EventGuest>(`/api/rsvp/${token}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  listVenues: (weddingId: string) =>
    request<Venue[]>(
      `/api/weddings/${weddingId}/venues`,
      undefined,
      () => localDemoStore.listVenues(weddingId),
    ),
  createVenue: (weddingId: string, body: Partial<Venue>) =>
    request<Venue>(
      `/api/weddings/${weddingId}/venues`,
      { method: 'POST', body: JSON.stringify(body) },
      () => localDemoStore.createVenue(weddingId, body),
    ),
  updateVenue: (venueId: string, body: Partial<Venue>) =>
    request<Venue>(`/api/venues/${venueId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  deleteVenue: (venueId: string) =>
    request<{ deleted: boolean }>(
      `/api/venues/${venueId}`,
      { method: 'DELETE' },
      () => localDemoStore.deleteVenue(venueId),
    ),

  getLayout: (eventId: string) =>
    request<Layout>(`/api/events/${eventId}/layout`, undefined, () => localDemoStore.getLayout(eventId)),
  saveLayout: (eventId: string, body: Partial<Layout> & { saveVersionNote?: string }) =>
    request<Layout>(
      `/api/events/${eventId}/layout`,
      { method: 'PUT', body: JSON.stringify(body) },
      () => localDemoStore.saveLayout(eventId, body),
    ),
  applyTemplate: (
    eventId: string,
    body: { template: TemplateType; guestCountHint?: number; preserveAssignments?: boolean },
  ) =>
    request<Layout>(
      `/api/events/${eventId}/layout/apply-template`,
      { method: 'POST', body: JSON.stringify(body) },
      () => localDemoStore.applyTemplate(eventId, body.template, body.guestCountHint),
    ),
  listLayoutVersions: (eventId: string) =>
    request<LayoutVersion[]>(
      `/api/events/${eventId}/layout/versions`,
      undefined,
      () => localDemoStore.listVersions(eventId),
    ),
  restoreLayoutVersion: (eventId: string, versionId: string) =>
    request<Layout>(
      `/api/events/${eventId}/layout/versions/${versionId}/restore`,
      { method: 'POST' },
      () => localDemoStore.restoreVersion(eventId, versionId),
    ),
  validateMove: (
    eventId: string,
    body: { guestId: string; targetSeatId?: string | null; assignments: Record<string, string> },
  ) =>
    request<{ valid: boolean; conflicts: { severity: string; code: string; message: string }[] }>(
      `/api/events/${eventId}/layout/validate-move`,
      { method: 'POST', body: JSON.stringify(body) },
      () => ({ valid: true, conflicts: [] }),
    ),

  optimizeEvent: (eventId: string, body: { preserveExisting?: boolean; maxTimeSeconds?: number } = {}) =>
    request<OptimizationResult>(
      `/api/events/${eventId}/optimize`,
      { method: 'POST', body: JSON.stringify(body) },
      () => localDemoStore.previewOptimizeOffline(eventId),
    ),
  getLatestOptimization: (eventId: string) =>
    request<OptimizationResult | null>(
      `/api/events/${eventId}/optimization/latest`,
      undefined,
      () => localDemoStore.getLatestOptimization(eventId),
    ),

  getParkingConfig: (eventId: string) =>
    request<ParkingConfig>(
      `/api/events/${eventId}/parking`,
      undefined,
      () => localDemoStore.getParkingConfig(eventId),
    ),
  updateParkingConfig: (
    eventId: string,
    body: { expectedGuests: number; vehicleEstimates: VehicleEstimates; useRsvpVehicleData: boolean; notes?: string },
  ) =>
    request<ParkingConfig>(
      `/api/events/${eventId}/parking`,
      { method: 'PUT', body: JSON.stringify(body) },
      () => localDemoStore.updateParkingConfig(eventId, body),
    ),
  getParkingAnalysis: (eventId: string) =>
    request<ParkingAnalysis>(
      `/api/events/${eventId}/parking/analysis`,
      undefined,
      () => localDemoStore.getParkingAnalysis(eventId),
    ),

  getFinalPlan: (eventId: string) =>
    request<Record<string, any>>(
      `/api/events/${eventId}/final-plan`,
      undefined,
      () => localDemoStore.getFinalPlan(eventId),
    ),
};
