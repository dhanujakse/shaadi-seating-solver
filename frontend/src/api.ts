/** Every call to the server. A failed call always throws ApiError with a sentence fit to show. */
import type {
  Answer, EventItem, FamilyReply, Guest, Job, Overview, ParkingAnalysis, ParkingConfig, Party, PlanResult, PlanSheet, PlanStatus, Priorities,
  PublicEvent, PublicWedding, Receipt, Room, RoomObject, RoomVersion, Session, TemplateType, Venue, Wedding, Conflict, VehicleMode,
} from './types';

const BASE = (import.meta.env.VITE_API_URL as string | undefined)?.replace(/\/$/, '') ?? '';
const KEY = 'vivahsthan.session';

export class ApiError extends Error {
  constructor(message: string, public status: number, public code: string) {
    super(message);
  }
}

// ── Who is signed in ──────────────────────────────────────────────────────────
export function getSession(): Session | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}
export function setSession(session: Session | null): void {
  if (session) localStorage.setItem(KEY, JSON.stringify(session));
  else localStorage.removeItem(KEY);
}

async function send(method: string, path: string, body?: unknown, signedIn = true): Promise<Response> {
  const token = signedIn ? getSession()?.token : undefined;
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('We cannot reach the server. Please check your internet connection and try again.', 0, 'OFFLINE');
  }
  if (res.ok) return res;
  const info = await res.json().catch(() => null);
  if (res.status === 401 && token) {
    setSession(null);
    window.location.assign('/login?expired=1');
  }
  // Without a JSON body the answer came from a proxy, which means the server itself is not running
  throw new ApiError(info?.detail ?? 'The server is not answering. Please try again in a minute.', res.status, info?.code ?? 'SERVER');
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await send(method, path, body)).json();
}
async function open<T>(method: string, path: string, body?: unknown): Promise<T> {
  return (await send(method, path, body, false)).json();
}

const w = (id: string) => `/api/weddings/${id}`;
const e = (id: string) => `/api/events/${id}`;
type Changes<T> = { [K in keyof T]?: T[K] | null };
export type GuestInput = Changes<Guest> & { attendingStatus?: Answer };

export const api = {
  // Accounts
  register: (name: string, username: string, password: string) => open<Session>('POST', '/api/auth/register', { name, username, password }),
  login: (username: string, password: string) => open<Session>('POST', '/api/auth/login', { username, password }),
  demo: () => open<Session>('POST', '/api/auth/demo'),
  demoIsOn: async () => (await open<{ demo: boolean }>('GET', '/api/health')).demo,

  // Weddings
  weddings: () => call<Wedding[]>('GET', '/api/weddings'),
  createWedding: (data: Changes<Wedding>) => call<Wedding>('POST', '/api/weddings', data),
  createSample: () => call<Wedding>('POST', '/api/weddings/sample'),
  updateWedding: (id: string, data: Changes<Wedding>) => call<Wedding>('PATCH', w(id), data),
  deleteWedding: (id: string) => call('DELETE', w(id)),
  overview: (id: string) => call<Overview>('GET', `${w(id)}/overview`),
  coupleLogin: (id: string) => call<{ username: string | null }>('GET', `${w(id)}/couple-login`),
  createCoupleLogin: (id: string, username: string) => call<{ username: string; passcode: string }>('POST', `${w(id)}/couple-login`, { username }),

  // Events and venues
  createEvent: (id: string, data: Changes<EventItem>) => call<EventItem>('POST', `${w(id)}/events`, data),
  updateEvent: (id: string, data: Changes<EventItem>) => call<EventItem>('PATCH', e(id), data),
  duplicateEvent: (id: string, newName: string) => call<EventItem>('POST', `${e(id)}/duplicate`, { newName }),
  deleteEvent: (id: string) => call('DELETE', e(id)),
  createVenue: (id: string, data: Changes<Venue>) => call<Venue>('POST', `${w(id)}/venues`, data),
  updateVenue: (id: string, data: Changes<Venue>) => call<Venue>('PATCH', `/api/venues/${id}`, data),
  deleteVenue: (id: string) => call('DELETE', `/api/venues/${id}`),

  // Guests
  guests: (id: string) => call<Guest[]>('GET', `${w(id)}/guests`),
  createGuest: (id: string, data: GuestInput) => call<Guest>('POST', `${w(id)}/guests`, data),
  importGuests: (id: string, guests: GuestInput[], attendingStatus: Answer) => call<Guest[]>('POST', `${w(id)}/guests/bulk`, { guests, attendingStatus }),
  updateGuest: (id: string, data: GuestInput) => call<Guest>('PATCH', `/api/guests/${id}`, data),
  deleteGuest: (id: string) => call('DELETE', `/api/guests/${id}`),
  setAnswers: (eventId: string, guestIds: string[], attendingStatus: Answer) =>
    call('PUT', `${e(eventId)}/attendance`, { updates: guestIds.map((guestId) => ({ guestId, attendingStatus })) }),
  personalLinks: (eventId: string) => call<{ guestId: string; rsvpToken: string }[]>('GET', `${e(eventId)}/attendance`),
  parties: (id: string) => call<Party[]>('GET', `${w(id)}/parties`),
  deleteParty: (id: string) => call('DELETE', `/api/parties/${id}`),

  // Invitation
  invitation: (id: string) => call<{ token: string; open: boolean }>('GET', `${w(id)}/invitation`),
  changeInvitation: (id: string, action: 'open' | 'close' | 'replace') => call<{ token: string; open: boolean }>('POST', `${w(id)}/invitation/${action}`),

  // Seating
  room: (id: string) => call<Room>('GET', `${e(id)}/layout`),
  saveRoom: (id: string, data: { objects?: RoomObject[]; assignments?: Record<string, string>; baseVersion: number }) => call<Room>('PUT', `${e(id)}/layout`, data),
  applyTemplate: (id: string, template: TemplateType, guestCountHint: number, seatsPerTable: number) =>
    call<Room>('POST', `${e(id)}/layout/apply-template`, { template, guestCountHint, seatsPerTable }),
  fixRoom: (id: string) => call<Room>('POST', `${e(id)}/layout/auto-fix`),
  roomVersions: (id: string) => call<RoomVersion[]>('GET', `${e(id)}/layout/versions`),
  restoreRoom: (id: string, versionId: string) => call<Room>('POST', `${e(id)}/layout/versions/${versionId}/restore`),
  checkMove: (id: string, guestId: string, assignments: Record<string, string>) =>
    call<{ valid: boolean; conflicts: Conflict[] }>('POST', `${e(id)}/layout/validate-move`, { guestId, assignments }),
  planStatus: (id: string) => call<PlanStatus>('GET', `${e(id)}/plan-status`),
  publish: (id: string) => call<EventItem>('POST', `${e(id)}/publish`),
  planSheet: (id: string, published: boolean) => call<PlanSheet>('GET', `${e(id)}/plan?published=${published}`),

  /** Starts the planner, then asks for progress until it is finished. */
  async makePlan(id: string, preserveExisting: boolean, priorities: Priorities, onStep: (step: string) => void): Promise<PlanResult> {
    let job = await call<Job>('POST', `${e(id)}/optimize`, { preserveExisting, priorities });
    while (job.status === 'QUEUED' || job.status === 'RUNNING') {
      onStep(job.step);
      await new Promise((done) => setTimeout(done, 700));
      job = await call<Job>('GET', `/api/jobs/${job.jobId}`);
    }
    if (!job.result) throw new ApiError(job.error ?? 'The plan could not be made. Please try again.', 500, 'PLAN_FAILED');
    return job.result;
  },

  async downloadPlan(id: string, published: boolean, fileName: string): Promise<void> {
    const url = URL.createObjectURL(await (await send('GET', `${e(id)}/plan.csv?published=${published}`)).blob());
    saveAs(url, `${fileName}.csv`);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },

  // Parking
  parking: (id: string) => call<ParkingConfig>('GET', `${e(id)}/parking`),
  saveParking: (id: string, data: ParkingConfig) => call<ParkingConfig>('PUT', `${e(id)}/parking`, data),
  parkingAnalysis: (id: string) => call<ParkingAnalysis>('GET', `${e(id)}/parking/analysis`),

  // Public pages: only the secret link is sent, never a session
  openInvite: (token: string) => open<{ wedding: PublicWedding; events: PublicEvent[] }>('GET', `/api/invite/${encodeURIComponent(token)}`),
  sendReply: (token: string, reply: FamilyReply & { submissionId: string }) => open<Receipt>('POST', `/api/invite/${encodeURIComponent(token)}/rsvp`, reply),
  openReply: (token: string) =>
    open<{ wedding: PublicWedding; events: PublicEvent[]; open: boolean; reply: FamilyReply | null } & Receipt>('GET', `/api/reply/${encodeURIComponent(token)}`),
  changeReply: (token: string, reply: FamilyReply) => open<Receipt>('PUT', `/api/reply/${encodeURIComponent(token)}`, reply),
  openPersonal: (token: string) =>
    open<{ open: boolean; guestName: string; wedding: PublicWedding; event: Omit<PublicEvent, 'eventId'>; answer: { attendingStatus: Answer; vehicleMode: VehicleMode | null; seatingNotes: string | null } }>(
      'GET', `/api/rsvp/${encodeURIComponent(token)}`),
  answerPersonal: (token: string, data: { attendingStatus: 'confirmed' | 'declined'; vehicleMode: VehicleMode; seatingNotes: string | null }) =>
    open('POST', `/api/rsvp/${encodeURIComponent(token)}`, data),
};

export function saveAs(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.replace(/[\\/:*?"<>|]/g, ' ');
  a.click();
}
