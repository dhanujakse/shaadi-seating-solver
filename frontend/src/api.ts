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
const TOKEN_STORAGE_KEY = 'vivahsthan_auth_token';

export interface AuthUser {
  userId: string;
  fullName: string;
  email: string;
  isVerified: boolean;
  authProviders: string[];
  createdAt: string;
}

export interface AuthProvidersStatus {
  emailOtpConfigured: boolean;
  googleOAuthConfigured: boolean;
  missingSmtpEnv: string[];
  missingGoogleEnv: string[];
}

export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getStoredAuthToken(): string | null {
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredAuthToken(token: string | null, rememberMe = true) {
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
    if (token) {
      (rememberMe ? localStorage : sessionStorage).setItem(TOKEN_STORAGE_KEY, token);
    }
  } catch {
    // ignore storage failures
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredAuthToken();
  const res = await fetch(`${API_BASE}${path}`, {
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers || {}),
    },
    ...init,
  });

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    let code: string | undefined;
    try {
      const err = await res.json();
      if (typeof err.detail === 'string') {
        detail = err.detail;
      } else if (err.detail && typeof err.detail === 'object') {
        detail = err.detail.message || JSON.stringify(err.detail);
        code = err.detail.code;
      }
    } catch {
      // ignore parse error
    }
    throw new ApiError(detail, res.status, code);
  }
  return (await res.json()) as T;
}

export const api = {
  health: () =>
    request<{
      status: string;
      storageBackend: string;
      ortoolsVersion: string;
      awsRegion: string;
      authProviders: AuthProvidersStatus;
    }>('/api/health'),

  // Authentication
  authProviders: () => request<AuthProvidersStatus>('/api/auth/providers'),
  authMe: () => request<{ user: AuthUser }>('/api/auth/me'),
  authRegister: (body: {
    fullName: string;
    email: string;
    password: string;
    confirmPassword: string;
  }) =>
    request<{
      user: AuthUser;
      token: string;
      expiresAt: string;
    }>('/api/auth/register', { method: 'POST', body: JSON.stringify(body) }),
  authVerifyEmail: (body: { email: string; otp: string }) =>
    request<{ user: AuthUser; token: string; expiresAt: string }>('/api/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  authResendOtp: (body: { email: string; purpose: 'verify_email' | 'reset_password' }) =>
    request<{ sent: boolean; expiresInSeconds: number; resendCooldownSeconds: number }>(
      '/api/auth/resend-otp',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  authLogin: (body: { email: string; password: string; rememberMe: boolean }) =>
    request<{ user: AuthUser; token: string; expiresAt: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  authLogout: () => request<{ loggedOut: boolean }>('/api/auth/logout', { method: 'POST' }),
  authForgotPassword: (body: { email: string }) =>
    request<{ sent: boolean; expiresInSeconds: number; resendCooldownSeconds: number }>(
      '/api/auth/forgot-password',
      { method: 'POST', body: JSON.stringify(body) },
    ),
  authResetPassword: (body: {
    email: string;
    otp: string;
    newPassword: string;
    confirmPassword: string;
  }) =>
    request<{ reset: boolean }>('/api/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  authGoogleStart: (redirectUri?: string) =>
    request<{ authUrl: string }>(
      `/api/auth/google/start${redirectUri ? `?redirectUri=${encodeURIComponent(redirectUri)}` : ''}`,
    ),
  authGoogleCallback: (body: { code: string; state: string; rememberMe?: boolean }) =>
    request<{ user: AuthUser; token: string; expiresAt: string }>('/api/auth/google/callback', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Protected Wedding & Planning Endpoints
  listWeddings: () => request<Wedding[]>('/api/weddings'),
  getWedding: (id: string) => request<Wedding>(`/api/weddings/${id}`),
  createWedding: (body: Partial<Wedding>) =>
    request<Wedding>('/api/weddings', { method: 'POST', body: JSON.stringify(body) }),
  updateWedding: (id: string, body: Partial<Wedding>) =>
    request<Wedding>(`/api/weddings/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  seedSampleWedding: () => request<Wedding>('/api/weddings/sample', { method: 'POST' }),
  getWeddingOverview: (id: string) => request<WeddingOverview>(`/api/weddings/${id}/overview`),

  listEvents: (weddingId: string) => request<EventItem[]>(`/api/weddings/${weddingId}/events`),
  createEvent: (weddingId: string, body: Partial<EventItem>) =>
    request<EventItem>(`/api/weddings/${weddingId}/events`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateEvent: (eventId: string, body: Partial<EventItem>) =>
    request<EventItem>(`/api/events/${eventId}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  duplicateEvent: (
    eventId: string,
    body: { newName?: string; copyLayout?: boolean; copyGuestList?: boolean },
  ) =>
    request<EventItem>(`/api/events/${eventId}/duplicate`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteEvent: (eventId: string) =>
    request<{ deleted: boolean }>(`/api/events/${eventId}`, { method: 'DELETE' }),

  listGuests: (weddingId: string) => request<Guest[]>(`/api/weddings/${weddingId}/guests`),
  createGuest: (weddingId: string, body: Partial<Guest>) =>
    request<Guest>(`/api/weddings/${weddingId}/guests`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  bulkCreateGuests: (weddingId: string, guests: Partial<Guest>[]) =>
    request<Guest[]>(`/api/weddings/${weddingId}/guests/bulk`, {
      method: 'POST',
      body: JSON.stringify({ guests }),
    }),
  updateGuest: (guestId: string, body: Partial<Guest>) =>
    request<Guest>(`/api/guests/${guestId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteGuest: (guestId: string) =>
    request<{ deleted: boolean }>(`/api/guests/${guestId}`, { method: 'DELETE' }),

  listAttendance: (eventId: string) =>
    request<EventGuest[]>(`/api/events/${eventId}/attendance`),
  updateAttendance: (
    eventId: string,
    updates: {
      guestId: string;
      attendingStatus: AttendanceStatus;
      vehicleMode?: VehicleMode | null;
      seatingNotes?: string;
    }[],
  ) =>
    request<EventGuest[]>(`/api/events/${eventId}/attendance`, {
      method: 'PUT',
      body: JSON.stringify({ updates }),
    }),

  getRsvp: (token: string) =>
    request<{
      eventGuest: EventGuest;
      guest: { name: string } | null;
      event: { name: string; date: string; startTime: string; endTime: string } | null;
      wedding: { name: string } | null;
      venue: { name: string } | null;
    }>(`/api/rsvp/${token}`),
  submitRsvp: (
    token: string,
    body: {
      attendingStatus: 'confirmed' | 'declined';
      vehicleMode?: VehicleMode | null;
      seatingNotes?: string;
    },
  ) => request<EventGuest>(`/api/rsvp/${token}`, { method: 'POST', body: JSON.stringify(body) }),

  listVenues: (weddingId: string) => request<Venue[]>(`/api/weddings/${weddingId}/venues`),
  createVenue: (weddingId: string, body: Partial<Venue>) =>
    request<Venue>(`/api/weddings/${weddingId}/venues`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateVenue: (venueId: string, body: Partial<Venue>) =>
    request<Venue>(`/api/venues/${venueId}`, { method: 'PATCH', body: JSON.stringify(body) }),
  deleteVenue: (venueId: string) =>
    request<{ deleted: boolean }>(`/api/venues/${venueId}`, { method: 'DELETE' }),

  getLayout: (eventId: string) => request<Layout>(`/api/events/${eventId}/layout`),
  saveLayout: (eventId: string, body: Partial<Layout> & { saveVersionNote?: string }) =>
    request<Layout>(`/api/events/${eventId}/layout`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  applyTemplate: (
    eventId: string,
    body: { template: TemplateType; guestCountHint?: number; preserveAssignments?: boolean },
  ) =>
    request<Layout>(`/api/events/${eventId}/layout/apply-template`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listLayoutVersions: (eventId: string) =>
    request<LayoutVersion[]>(`/api/events/${eventId}/layout/versions`),
  restoreLayoutVersion: (eventId: string, versionId: string) =>
    request<Layout>(`/api/events/${eventId}/layout/versions/${versionId}/restore`, {
      method: 'POST',
    }),
  validateMove: (
    eventId: string,
    body: { guestId: string; targetSeatId?: string | null; assignments: Record<string, string> },
  ) =>
    request<{ valid: boolean; conflicts: { severity: string; code: string; message: string }[] }>(
      `/api/events/${eventId}/layout/validate-move`,
      { method: 'POST', body: JSON.stringify(body) },
    ),

  optimizeEvent: (eventId: string, body: { preserveExisting?: boolean; maxTimeSeconds?: number } = {}) =>
    request<OptimizationResult>(`/api/events/${eventId}/optimize`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getLatestOptimization: (eventId: string) =>
    request<OptimizationResult>(`/api/events/${eventId}/optimization/latest`),

  getParkingConfig: (eventId: string) =>
    request<ParkingConfig>(`/api/events/${eventId}/parking`),
  updateParkingConfig: (
    eventId: string,
    body: {
      expectedGuests: number;
      vehicleEstimates: VehicleEstimates;
      useRsvpVehicleData: boolean;
      notes?: string;
    },
  ) =>
    request<ParkingConfig>(`/api/events/${eventId}/parking`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),
  getParkingAnalysis: (eventId: string) =>
    request<ParkingAnalysis>(`/api/events/${eventId}/parking/analysis`),

  getFinalPlan: (eventId: string) =>
    request<Record<string, any>>(`/api/events/${eventId}/final-plan`),
};
