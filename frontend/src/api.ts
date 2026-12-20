/** Every call to the server. A failed call always throws ApiError with a sentence fit to show. */
import type {
  Answer, AssistantLanguage, AssistantMessage, AssistantPendingAction, AssistantStatus, AssistantWelcome, AuthUser, CheckedList, Conflict,
  CustomOrganiserRule, EventItem, FamilyReply, Guest, GuestDetails, GuestWishes, Importance, Job, Overview, ParkingAnalysis, ParkingConfig, Party,
  PlanResult, PlanSheet, PlanStatus, Priorities, PublicEvent, PublicWedding, Receipt, Requirement, RequirementList, Room, RoomObject, RoomVersion,
  RuleResult, SeatRule, Session, SignInWays, TemplateType, TwicePair, VehicleMode, Venue, Wedding, WhyHere,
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
    return JSON.parse(localStorage.getItem(KEY) ?? sessionStorage.getItem(KEY) ?? 'null');
  } catch {
    return null;
  }
}
/** Without `remember`, the browser forgets the session when it is closed. */
export function setSession(session: Session | null, remember = true): void {
  localStorage.removeItem(KEY);
  sessionStorage.removeItem(KEY);
  if (session) (remember ? localStorage : sessionStorage).setItem(KEY, JSON.stringify(session));
}

async function send(method: string, path: string, body?: unknown, signedIn = true): Promise<Response> {
  const token = signedIn ? getSession()?.token : undefined;
  const file = body instanceof Blob; // an uploaded guest list goes as it is, everything else as JSON
  let res: Response;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: { ...(body !== undefined && { 'Content-Type': file ? 'application/octet-stream' : 'application/json' }), ...(token && { Authorization: `Bearer ${token}` }) },
      body: body === undefined ? undefined : file ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('We cannot reach the server. Please check your internet connection and try again.', 0, 'OFFLINE');
  }
  if (res.ok) return res;
  const info = await res.json().catch(() => null);
  if (res.status === 401 && token) {
    const page = getSession()?.user.role === 'couple' ? '/login' : '/signin';
    setSession(null);
    window.location.assign(`${page}?expired=1`);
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
type SignedIn = { user: AuthUser; token: string };
const asUser = async (answer: Promise<Session>): Promise<SignedIn> => {
  const { user, token } = await answer;
  return { token, user: { ...user, isVerified: true } };
};
const GOOGLE_STATE = 'vivahsthan.google';
let fromGoogle: { code: string; answer: Promise<SignedIn> } | null = null;
type Changes<T> = { [K in keyof T]?: T[K] | null };
export type Answers = Record<string, Answer>; // one answer for each event
export type GuestInput = Changes<Guest> & { attendingStatus?: Answer; answers?: Answers; allowDuplicate?: boolean };
const asPairs = (pairs: TwicePair[]) => ({ pairs: pairs.map((p) => ({ a: p.keep.guestId, b: p.drop.guestId })) });

export const api = {
  // Accounts
  login: (username: string, password: string) => open<Session>('POST', '/api/auth/login', { username, password }),
  demo: () => open<Session>('POST', '/api/auth/demo'),
  demoIsOn: async () => (await open<{ demo: boolean }>('GET', '/api/health')).demo,

  // Organizer accounts, used by the sign-in pages
  authProviders: () => open<SignInWays>('GET', '/api/auth/providers'),
  authRegister: (data: { fullName: string; email: string; password: string; confirmPassword: string }) => asUser(open('POST', '/api/auth/register', data)),
  authLogin: (data: { email: string; password: string; rememberMe: boolean }) => asUser(open('POST', '/api/auth/login', data)),
  authForgotPassword: (data: { email: string }) => open<{ sent: boolean; resendCooldownSeconds: number }>('POST', '/api/auth/forgot-password', data),
  authResendOtp: (data: { email: string; purpose: 'reset_password' }) => open<{ sent: boolean; resendCooldownSeconds: number }>('POST', '/api/auth/resend-otp', data),
  authResetPassword: (data: { email: string; otp: string; newPassword: string; confirmPassword: string }) => open<{ reset: boolean }>('POST', '/api/auth/reset-password', data),
  async authGoogleStart(redirectUri: string): Promise<{ authUrl: string }> {
    const start = await open<{ authUrl: string }>('GET', `/api/auth/google/start?redirectUri=${encodeURIComponent(redirectUri)}`);
    sessionStorage.setItem(GOOGLE_STATE, new URL(start.authUrl).searchParams.get('state') ?? '');
    return start;
  },
  /** Only finishes a sign-in that began in this browser, so nobody can send you a link that signs you in as them. */
  async authGoogleCallback(data: { code: string; state: string; rememberMe: boolean }): Promise<SignedIn> {
    if (fromGoogle?.code === data.code) return fromGoogle.answer; // Google accepts a code once, and React may ask twice
    if (sessionStorage.getItem(GOOGLE_STATE) !== data.state) throw new ApiError('Please start again with “Continue with Google”.', 400, 'GOOGLE_STATE');
    sessionStorage.removeItem(GOOGLE_STATE);
    fromGoogle = { code: data.code, answer: asUser(open('POST', '/api/auth/google/callback', data)) };
    return fromGoogle.answer;
  },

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
  createEvent: (id: string, data: Changes<EventItem> & { allowDuplicate?: boolean }) => call<EventItem>('POST', `${w(id)}/events`, data),
  updateEvent: (id: string, data: Changes<EventItem>) => call<EventItem>('PATCH', e(id), data),
  duplicateEvent: (id: string, newName: string) => call<EventItem>('POST', `${e(id)}/duplicate`, { newName }),
  deleteEvent: (id: string) => call('DELETE', e(id)),
  createVenue: (id: string, data: Changes<Venue>) => call<Venue>('POST', `${w(id)}/venues`, data),
  updateVenue: (id: string, data: Changes<Venue>) => call<Venue>('PATCH', `/api/venues/${id}`, data),
  deleteVenue: (id: string) => call('DELETE', `/api/venues/${id}`),

  // Guests
  guests: (id: string) => call<Guest[]>('GET', `${w(id)}/guests`),
  createGuest: (id: string, data: GuestInput) => call<Guest>('POST', `${w(id)}/guests`, data),
  importGuests: (id: string, guests: GuestInput[], attendingStatus: Answer, answers: Answers, keepFamilies: boolean) => call<{ added: number; already: number; changed: number }>('POST', `${w(id)}/guests/bulk`, { guests, attendingStatus, answers, keepFamilies }),
  checkList: (id: string, file: File) => call<CheckedList>('POST', `${w(id)}/guests/check-file`, file),
  async emptyList(id: string, kind: 'xlsx' | 'csv'): Promise<void> {
    const url = URL.createObjectURL(await (await send('GET', `${w(id)}/guests/empty-file?kind=${kind}`)).blob());
    saveAs(url, `Guest list.${kind}`);
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
  tellAbout: (id: string, updates: GuestDetails[]) => call<Guest[]>('PATCH', `${w(id)}/guests`, { updates }),
  listedTwice: (id: string) => call<TwicePair[]>('GET', `${w(id)}/duplicates`),
  samePerson: (id: string, pairs: TwicePair[]) => call<TwicePair[]>('POST', `${w(id)}/duplicates/join`, asPairs(pairs)),
  differentPeople: (id: string, pairs: TwicePair[]) => call<TwicePair[]>('POST', `${w(id)}/duplicates/different`, asPairs(pairs)),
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
  saveRules: (id: string, priorities: Priorities, rules: SeatRule[], customRules: CustomOrganiserRule[] = []) =>
    call<EventItem>('PUT', `${e(id)}/rules`, { priorities, rules, customRules }),
  requirements: (id: string) => call<RequirementList>('GET', `${e(id)}/constraints`),
  changeRequirement: (id: string, constraintId: string, data: { importance?: Importance; active?: boolean; verified?: boolean }) => call<Requirement>('PATCH', `${e(id)}/constraints/${constraintId}`, data),
  /** A plan that waits for an answer. Nothing changes until it is applied. */
  proposal: (id: string) => call<PlanResult | null>('GET', `${e(id)}/proposal`),
  applyProposal: (id: string, resultId: string) => call<Room>('POST', `${e(id)}/proposal/apply`, { resultId }),
  dismissProposal: (id: string) => call('DELETE', `${e(id)}/proposal`),
  updateReminder: (id: string, action: 'dismiss' | 'delete') =>
    call<PlanStatus>('POST', `${e(id)}/reminder`, { action }),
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
  keepSeats: (id: string) => call<PlanStatus>('POST', `${e(id)}/keep-seats`),
  why: (id: string, guestId: string) => call<WhyHere>('GET', `${e(id)}/why/${guestId}`),
  ruleCheck: (id: string) => call<RuleResult[]>('GET', `${e(id)}/rule-check`),
  publish: (id: string) => call<EventItem>('POST', `${e(id)}/publish`),
  planSheet: (id: string, published: boolean) => call<PlanSheet>('GET', `${e(id)}/plan?published=${published}`),

  /** Starts the planner, then asks for progress until it is finished. Without priorities, the ones chosen last time count. */
  async makePlan(id: string, preserveExisting: boolean, priorities: Priorities | undefined, onStep: (step: string) => void, previewOnly = false): Promise<PlanResult> {
    let job = await call<Job>('POST', `${e(id)}/optimize`, { preserveExisting, priorities, previewOnly });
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

  // The chatbot, in a wedding or, without an ID, on the list of weddings
  assistantStatus: () => call<AssistantStatus>('GET', '/api/assistant/status'),
  assistantHistory: (id?: string) =>
    call<{ messages: AssistantMessage[]; welcome: AssistantWelcome }>(
      'GET',
      id ? `${w(id)}/assistant/history` : '/api/assistant/history',
    ),
  clearAssistantHistory: (id?: string) =>
    call<{ cleared: boolean }>(
      'DELETE',
      id ? `${w(id)}/assistant/history` : '/api/assistant/history',
    ),
  assistantChat: (id: string | undefined, body: { message: string; preferredLanguage: AssistantLanguage; eventId?: string; currentPath?: string }) =>
    call<{ message: AssistantMessage; provider: string; model: string }>(
      'POST',
      id ? `${w(id)}/assistant/chat` : '/api/assistant/chat',
      body,
    ),
  confirmAssistantAction: (id: string | undefined, actionId: string, approve: boolean) =>
    call<{ status: string; summary: string; jobId?: string; createdWeddingId?: string; action: AssistantPendingAction }>(
      'POST',
      id ? `${w(id)}/assistant/actions/${actionId}/confirm` : `/api/assistant/actions/${actionId}/confirm`,
      { approve },
    ),
  assistantJob: (jobId: string) => call<Job>('GET', `/api/jobs/${jobId}`),
  transcribeVoice: (audio: Blob, languageHint?: 'en' | 'hi' | 'ta') =>
    call<{ text: string; language: string }>(
      'POST',
      `/api/assistant/transcribe${languageHint ? `?language=${languageHint}` : ''}`,
      audio,
    ),
  async speakVoice(text: string): Promise<Blob> {
    return (await send('POST', '/api/assistant/speak', { text })).blob();
  },

  // Public pages: only the secret link is sent, never a session
  openInvite: (token: string) => open<{ wedding: PublicWedding; events: PublicEvent[] }>('GET', `/api/invite/${encodeURIComponent(token)}`),
  sendReply: (token: string, reply: FamilyReply & { submissionId: string }) => open<Receipt>('POST', `/api/invite/${encodeURIComponent(token)}/rsvp`, reply),
  openReply: (token: string) =>
    open<{ wedding: PublicWedding; events: PublicEvent[]; open: boolean; reply: FamilyReply | null } & Receipt>('GET', `/api/reply/${encodeURIComponent(token)}`),
  changeReply: (token: string, reply: FamilyReply) => open<Receipt>('PUT', `/api/reply/${encodeURIComponent(token)}`, reply),
  openPersonal: (token: string) =>
    open<{ open: boolean; guestName: string; wedding: PublicWedding; event: Omit<PublicEvent, 'eventId'>; answer: { attendingStatus: Answer; vehicleMode: VehicleMode | null; seatingNotes: string | null }; wishes?: GuestWishes }>(
      'GET', `/api/rsvp/${encodeURIComponent(token)}`),
  answerPersonal: (token: string, data: { attendingStatus: 'confirmed' | 'declined'; vehicleMode: VehicleMode; seatingNotes: string | null; wishes?: GuestWishes }) =>
    open('POST', `/api/rsvp/${encodeURIComponent(token)}`, data),
};

export function saveAs(url: string, fileName: string): void {
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName.replace(/[\\/:*?"<>|]/g, ' ');
  a.click();
}
