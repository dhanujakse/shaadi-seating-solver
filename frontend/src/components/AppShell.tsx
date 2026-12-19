import React, { useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useNavigate, useParams } from 'react-router-dom';
import {
  Building2,
  CalendarDays,
  Car,
  Cpu,
  FileText,
  FolderHeart,
  Home,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MailCheck,
  Menu,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api';
import { useAuth } from '../context/AuthContext';
import type { EventItem, Wedding } from '../types';
import { Badge } from './ui';

export interface WorkspaceContextValue {
  wedding: Wedding | null;
  events: EventItem[];
  activeEvent: EventItem | null;
  setActiveEventId: (id: string) => void;
  refreshWorkspace: () => Promise<void>;
}

export default function AppShell() {
  const { weddingId, eventId } = useParams();
  const navigate = useNavigate();
  const { user, logout } = useAuth();
  const [wedding, setWedding] = useState<Wedding | null>(null);
  const [events, setEvents] = useState<EventItem[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>(eventId || '');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [apiMode, setApiMode] = useState<string>('local');

  const refreshWorkspace = async () => {
    if (!weddingId) return;
    try {
      const [w, evs] = await Promise.all([
        api.getWedding(weddingId),
        api.listEvents(weddingId),
      ]);
      setWedding(w);
      setEvents(evs);
      if (eventId) {
        setSelectedEventId(eventId);
      } else if (evs.length > 0 && !evs.some((e) => e.eventId === selectedEventId)) {
        setSelectedEventId(evs[0].eventId);
      }
    } catch {
      // handled in pages
    }
  };

  useEffect(() => {
    refreshWorkspace();
    api.health().then((h) => setApiMode(h.storageBackend)).catch(() => {});
  }, [weddingId, eventId]);

  const activeEvent =
    events.find((e) => e.eventId === (eventId || selectedEventId)) || events[0] || null;
  const effEventId = activeEvent?.eventId || '';

  const navItems = weddingId
    ? [
        { to: `/app/weddings/${weddingId}/overview`, label: 'Overview', icon: LayoutDashboard },
        { to: `/app`, label: 'My Celebrations', icon: FolderHeart, exact: true },
        { to: `/app/weddings/${weddingId}/events`, label: 'Events', icon: CalendarDays },
        { to: `/app/weddings/${weddingId}/guests`, label: 'Guests', icon: Users },
        { to: `/app/weddings/${weddingId}/venues`, label: 'Venue & Layout', icon: Building2 },
        {
          to: effEventId
            ? `/app/weddings/${weddingId}/events/${effEventId}/designer`
            : `/app/weddings/${weddingId}/events`,
          label: 'Seating Planner',
          icon: LayoutGrid,
        },
        {
          to: effEventId
            ? `/app/weddings/${weddingId}/events/${effEventId}/parking`
            : `/app/weddings/${weddingId}/events`,
          label: 'Parking',
          icon: Car,
        },
        {
          to: effEventId
            ? `/app/weddings/${weddingId}/events/${effEventId}/optimization`
            : `/app/weddings/${weddingId}/events`,
          label: 'Optimization',
          icon: Cpu,
        },
        {
          to: effEventId
            ? `/app/weddings/${weddingId}/events/${effEventId}/plan`
            : `/app/weddings/${weddingId}/events`,
          label: 'Event Plan & Export',
          icon: FileText,
        },
        { to: `/app/weddings/${weddingId}/rsvp`, label: 'RSVP', icon: MailCheck },
        { to: `/app/weddings/${weddingId}/settings`, label: 'Settings', icon: Settings },
      ]
    : [{ to: `/app`, label: 'My Celebrations', icon: FolderHeart, exact: true }];

  const handleEventSwitch = (newEvId: string) => {
    setSelectedEventId(newEvId);
    if (weddingId && eventId) {
      // Preserve current event sub-route
      const path = window.location.pathname;
      const tail = path.split(`/events/${eventId}/`)[1] || 'designer';
      navigate(`/app/weddings/${weddingId}/events/${newEvId}/${tail}`);
    }
  };

  return (
    <div className="flex min-h-screen bg-[#F8F5ED] text-[#10291F]">
      {/* Mobile Sidebar Overlay */}
      {sidebarOpen && (
        <div
          className="fixed inset-0 z-40 bg-[#10291F]/35 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      {/* Left Sidebar */}
      <aside
        className={`no-print fixed inset-y-0 left-0 z-50 flex w-64 flex-col border-r border-[#DFD9C9] bg-[#FBF8F1] transition-transform duration-200 lg:static lg:translate-x-0 ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between border-b border-[#E8E2D4] px-5 py-4">
          <Link to="/" className="flex items-center gap-2">
            <img
              src="/assets/logo-transparent.png"
              alt="VivahSthan"
              className="h-8 w-auto object-contain"
            />
          </Link>
          <button
            className="rounded-lg p-1 text-[#5C6860] lg:hidden cursor-pointer"
            onClick={() => setSidebarOpen(false)}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.label}
                to={item.to}
                end={item.exact}
                onClick={() => setSidebarOpen(false)}
                className={({ isActive }) =>
                  `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors ${
                    isActive
                      ? 'bg-[#193B2D] text-[#FFFFFF] shadow-xs'
                      : 'text-[#394A40] hover:bg-[#E9F0E6] hover:text-[#10291F]'
                  }`
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>

        <div className="border-t border-[#E8E2D4] p-4 text-xs text-[#5C6860] space-y-2.5">
          {user && (
            <div className="rounded-xl border border-[#E4DEC9] bg-[#FBF8F1] p-2.5">
              <div className="truncate font-semibold text-[#10291F]">{user.fullName}</div>
              <div className="truncate text-[11px] text-[#6B766E]">{user.email}</div>
            </div>
          )}
          <div className="flex items-center justify-between gap-2">
            <Link
              to="/"
              className="flex items-center gap-1.5 font-medium text-[#193B2D] hover:underline"
            >
              <Home className="h-3.5 w-3.5" />
              Homepage
            </Link>
            <button
              type="button"
              onClick={async () => {
                await logout();
                navigate('/signin', { replace: true });
              }}
              className="inline-flex items-center gap-1 font-medium text-[#7D2E28] hover:underline cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign Out
            </button>
          </div>
          <div className="flex items-center justify-between">
            <span>Mode</span>
            <Badge tone={apiMode === 'browser-local' ? 'peach' : 'sage'}>
              {apiMode === 'browser-local' ? 'Frontend Preview' : `OR-Tools · ${apiMode}`}
            </Badge>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Top Context Header */}
        <header className="no-print sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-[#DFD9C9] bg-[#F8F5ED]/95 px-4 py-3 backdrop-blur-md sm:px-6">
          <div className="flex items-center gap-3">
            <button
              className="rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] p-2 text-[#193B2D] lg:hidden cursor-pointer"
              onClick={() => setSidebarOpen(true)}
              aria-label="Open sidebar"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wider text-[#6B766E]">
                Active Celebration
              </div>
              <div className="font-serif-display text-xl font-semibold text-[#10291F]">
                {wedding ? wedding.name : 'Select or Create a Celebration'}
              </div>
            </div>
          </div>

          {wedding && events.length > 0 && (
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-[#5C6860]">Event Workspace:</span>
              <select
                value={effEventId}
                onChange={(e) => handleEventSwitch(e.target.value)}
                className="rounded-xl border border-[#CBD8C6] bg-[#E9F0E6] px-3 py-1.5 text-sm font-medium text-[#193B2D] focus:border-[#193B2D] focus:outline-none"
              >
                {events.map((ev) => (
                  <option key={ev.eventId} value={ev.eventId}>
                    {ev.name} ({ev.date})
                  </option>
                ))}
              </select>
            </div>
          )}
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8">
          <Outlet
            context={
              {
                wedding,
                events,
                activeEvent,
                setActiveEventId: setSelectedEventId,
                refreshWorkspace,
              } satisfies WorkspaceContextValue
            }
          />
        </main>
      </div>
    </div>
  );
}
