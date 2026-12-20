import { Suspense, useEffect, useRef } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import { Armchair, CalendarDays, Car, Home, LogOut, MailOpen, Settings, Users } from 'lucide-react';
import { api, getSession, setSession } from '../api';
import { niceDate, useLoad } from '../lib';
import type { EventRow, Overview } from '../types';
import { AssistantConcierge } from './AssistantDrawer';
import { Button, Loading, Notice } from './kit';

interface Workspace { overview: Overview; isCouple: boolean; reload: () => Promise<void> }
export const useWorkspace = () => useOutletContext<Workspace>();

/** The event a page is about: from the address, or the first one. */
export function useEventRow(): EventRow | undefined {
  const { overview } = useWorkspace();
  const { eventId } = useParams();
  return overview.events.find((r) => r.event.eventId === eventId);
}

export function Logo() {
  return <img src="/assets/logo-transparent.webp" alt="VivahSthan" width={169} height={32} className="h-8 w-auto" />;
}

export function SignOut() {
  const navigate = useNavigate();
  return <Button variant="ghost" size="sm" onClick={() => { setSession(null); navigate('/'); }}><LogOut className="h-4 w-4" aria-hidden /><span className="max-sm:sr-only">Sign out</span></Button>;
}

/** Does anybody need another seat, in this event or in any? */
const seatsNeedWork = (rows: EventRow[], eventId?: string) => rows.some((r) => (!eventId || r.event.eventId === eventId) && (r.plan?.changeCount ?? 0) > 0);
const Dot = () => <span className="blink-dot mr-1.5 inline-block h-2.5 w-2.5 rounded-full bg-[#B3541E] align-middle"><span className="sr-only">Seats need to change: </span></span>;

/** Lets the organizer switch events on pages that show one event at a time. */
export function EventTabs({ page }: { page: string }) {
  const { overview } = useWorkspace();
  if (overview.events.length < 2) return null;
  const base = `/app/weddings/${overview.wedding.weddingId}/events`;
  return (
    <nav aria-label="Choose an event" className="no-print mb-5 flex gap-2 overflow-x-auto pb-1">
      {overview.events.map(({ event }) => (
        <NavLink key={event.eventId} to={`${base}/${event.eventId}/${page}`} className={({ isActive }) => `rounded-xl border px-4 py-2 text-base whitespace-nowrap ${isActive ? 'border-[#193B2D] bg-[#193B2D] text-white' : 'border-[#CFC7B2] bg-white hover:bg-[#F2ECE0]'}`}>
          {seatsNeedWork(overview.events, event.eventId) && <Dot />}{event.name} <span className="text-sm opacity-75">{niceDate(event.date, false)}</span>
        </NavLink>
      ))}
    </nav>
  );
}

export default function AppShell() {
  const { weddingId = '', eventId } = useParams();
  const { pathname } = useLocation();
  const { data, error, reload } = useLoad(() => api.overview(weddingId), [weddingId]);
  const isCouple = getSession()?.user.role === 'couple';
  const base = `/app/weddings/${weddingId}`;
  const last = useRef(eventId); // coming back to Seating or Parking opens the event you were working on
  useEffect(() => { if (eventId) last.current = eventId; }, [eventId]);
  // Guests answer from their phones while this page is open, so look again now and then
  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') void reload(); };
    const timer = setInterval(look, 60_000);
    document.addEventListener('visibilitychange', look);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', look); };
  }, [reload]);
  const work = !isCouple && !!data && seatsNeedWork(data.events);
  const current = data?.events.find((r) => r.event.eventId === (eventId ?? last.current)) ?? data?.events[0];
  const forEvent = (page: string) => (current ? `${base}/events/${current.event.eventId}/${page}` : `${base}/events`);
  const links = [
    { to: base, label: 'Home', icon: Home, on: pathname === base },
    ...(isCouple ? [] : [{ to: `${base}/events`, label: 'Events', icon: CalendarDays, on: pathname === `${base}/events` }]),
    ...(data?.wedding.guestSource === 'list' ? [] : [{ to: `${base}/invitation`, label: 'Invitation', icon: MailOpen, on: pathname.endsWith('/invitation') }]),
    ...(isCouple ? [] : [
      { to: `${base}/guests`, label: 'Guests', icon: Users, on: pathname.includes('/guests') },
      { to: `${base}/seating`, label: 'Seating', icon: Armchair, on: pathname === `${base}/seating` || pathname.endsWith('/seating') || pathname.endsWith('/plan') },
    ]),
    { to: forEvent('parking'), label: 'Parking', icon: Car, on: pathname.endsWith('/parking') },
  ].filter((l) => !(isCouple && !current && l.label === 'Parking'));

  return (
    <div className="min-h-dvh lg:pl-56">
      <header className="no-print sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-[#DFD9C9] bg-[#F8F5ED]/95 px-4 py-2.5 backdrop-blur sm:px-6">
        <div className="min-w-0">
          <p className="font-display truncate text-2xl font-semibold">{data?.wedding.name ?? ' '}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {!isCouple && <Link to="/app" className="rounded-xl px-3 py-2 text-sm font-medium hover:bg-[#E9F0E6] max-sm:hidden">All weddings</Link>}
          {!isCouple && <Link to={`${base}/settings`} aria-label="Settings" className="rounded-xl p-2.5 hover:bg-[#E9F0E6]"><Settings className="h-5 w-5" /></Link>}
          <SignOut />
        </div>
      </header>

      <aside className="no-print fixed inset-y-0 left-0 z-40 hidden w-56 border-r border-[#DFD9C9] bg-[#FBF8F1] lg:block">
        <Link to={base} className="block px-5 py-4"><Logo /></Link>
        <nav aria-label="Main" className="space-y-1 px-3 py-3">
          {links.map(({ to, label, icon: Icon, on }) => (
            <Link key={label} to={to} aria-current={on ? 'page' : undefined} className={`flex items-center gap-3 rounded-xl px-4 py-3 text-base font-medium ${on ? 'bg-[#193B2D] text-white' : 'text-[#36463D] hover:bg-[#E9F0E6]'}`}>
              <Icon className="h-5 w-5" aria-hidden />{label}{work && label === 'Seating' && <span className="ml-auto"><Dot /></span>}
            </Link>
          ))}
        </nav>
      </aside>

      <nav aria-label="Main" className="no-print fixed inset-x-0 bottom-0 z-40 flex border-t border-[#DFD9C9] bg-[#FBF8F1] pb-[env(safe-area-inset-bottom)] lg:hidden">
        {links.map(({ to, label, icon: Icon, on }) => (
          <Link key={label} to={to} aria-current={on ? 'page' : undefined} className={`flex min-w-0 flex-1 flex-col items-center gap-0.5 py-2 text-xs font-medium ${on ? 'text-[#193B2D]' : 'text-[#5C6860]'}`}>
            <span className={`rounded-full px-3 py-1 ${on ? 'bg-[#DCE5D9]' : ''}`}><Icon className="h-5 w-5" aria-hidden /></span><span>{work && label === 'Seating' && <Dot />}{label}</span>
          </Link>
        ))}
      </nav>

      <main className="mx-auto max-w-6xl px-4 pt-6 pb-40 sm:px-6 lg:pb-36">
        {error && !data && <Notice tone="bad" title="This wedding could not be opened" action={<Button size="sm" variant="secondary" onClick={reload}>Try again</Button>}>{error}</Notice>}
        {!data && !error && <Loading />}
        {data && <Suspense fallback={<Loading />}><Outlet context={{ overview: data, isCouple, reload } satisfies Workspace} /></Suspense>}
      </main>

      <AssistantConcierge
        weddingId={weddingId}
        eventId={current?.event.eventId}
        onMutated={reload}
      />
    </div>
  );
}
