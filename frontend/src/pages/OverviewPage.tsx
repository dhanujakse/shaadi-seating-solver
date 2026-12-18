import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CalendarDays,
  CheckCircle2,
  Cpu,
  LayoutGrid,
  Plus,
  Users,
} from 'lucide-react';
import { api } from '../api';
import type { WorkspaceContextValue } from '../components/AppShell';
import { Badge, Button, Card, EmptyState } from '../components/ui';
import type { WeddingOverview } from '../types';

export default function OverviewPage() {
  const { weddingId } = useParams();
  const navigate = useNavigate();
  const { wedding } = useOutletContext<WorkspaceContextValue>();
  const [overview, setOverview] = useState<WeddingOverview | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!weddingId) return;
    setLoading(true);
    api
      .getWeddingOverview(weddingId)
      .then(setOverview)
      .finally(() => setLoading(false));
  }, [weddingId]);

  if (loading) {
    return <div className="h-64 animate-pulse rounded-2xl bg-[#EFE9DA]" />;
  }

  if (!overview) {
    return (
      <EmptyState
        icon={<AlertCircle className="h-6 w-6" />}
        title="Celebration not found"
        description="Return to My Celebrations to select or create a wedding project."
        action={<Button onClick={() => navigate('/app')}>Back to Celebrations</Button>}
      />
    );
  }

  const totalSeatsAll = overview.events.reduce((acc, item) => acc + item.totalSeats, 0);
  const totalAssignedAll = overview.events.reduce((acc, item) => acc + item.assignedSeats, 0);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      {/* Welcome Banner */}
      <Card tone="sage" className="flex flex-wrap items-center justify-between gap-4 p-6">
        <div>
          <Badge tone="forest">Wedding Workspace</Badge>
          <h1 className="mt-2 font-serif-display text-3xl font-semibold text-[#10291F] sm:text-4xl">
            {wedding?.name || overview.wedding.name}
          </h1>
          <p className="mt-1 text-sm text-[#394A40]">
            {overview.wedding.coupleOrFamilyNames
              ? `${overview.wedding.coupleOrFamilyNames} · `
              : ''}
            {overview.wedding.startDate} to {overview.wedding.endDate} · Organizer:{' '}
            {overview.wedding.organizerName}
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="secondary"
            onClick={() => navigate(`/app/weddings/${weddingId}/guests`)}
          >
            <Users className="h-4 w-4" />
            Manage Guests
          </Button>
          <Button onClick={() => navigate(`/app/weddings/${weddingId}/events`)}>
            <Plus className="h-4 w-4" />
            Add or Edit Events
          </Button>
        </div>
      </Card>

      {/* Real Summary Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card tone="white" className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#5C6860]">
            <span>Events</span>
            <CalendarDays className="h-4 w-4 text-[#193B2D]" />
          </div>
          <div className="mt-2 font-serif-display text-4xl font-semibold text-[#10291F] tabular-nums">
            {overview.totalEvents}
          </div>
          <div className="mt-1 text-xs text-[#5C6860]">Independent event layouts</div>
        </Card>

        <Card tone="blush" className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#78342E]">
            <span>Shared Guests</span>
            <Users className="h-4 w-4 text-[#78342E]" />
          </div>
          <div className="mt-2 font-serif-display text-4xl font-semibold text-[#10291F] tabular-nums">
            {overview.totalGuests}
          </div>
          <div className="mt-1 text-xs text-[#6E4541]">Across family &amp; friend groups</div>
        </Card>

        <Card tone="peach" className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#784A1E]">
            <span>Configured Venues</span>
            <Building2 className="h-4 w-4 text-[#784A1E]" />
          </div>
          <div className="mt-2 font-serif-display text-4xl font-semibold text-[#10291F] tabular-nums">
            {overview.totalVenues}
          </div>
          <div className="mt-1 text-xs text-[#6D5234]">Halls, lawns &amp; shared spaces</div>
        </Card>

        <Card tone="lavender" className="p-5">
          <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wide text-[#473B66]">
            <span>Seats Assigned</span>
            <Cpu className="h-4 w-4 text-[#473B66]" />
          </div>
          <div className="mt-2 font-serif-display text-4xl font-semibold text-[#10291F] tabular-nums">
            {totalAssignedAll}
            <span className="text-lg font-normal text-[#5C6860]"> / {totalSeatsAll}</span>
          </div>
          <div className="mt-1 text-xs text-[#564D70]">Total across all events</div>
        </Card>
      </div>

      {/* Events Timeline + Pending Setup Checklist */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-8">
          <div className="flex items-center justify-between">
            <h2 className="font-serif-display text-2xl font-semibold text-[#10291F]">
              Celebration Timeline
            </h2>
            <Link
              to={`/app/weddings/${weddingId}/events`}
              className="text-sm font-medium text-[#193B2D] hover:underline"
            >
              Manage all events
            </Link>
          </div>

          {overview.events.length === 0 ? (
            <EmptyState
              icon={<CalendarDays className="h-6 w-6" />}
              title="No events added yet"
              description="Add your celebrations (Mehendi, Sangeet, Ceremony, Reception, or custom events) to begin designing layouts."
              action={
                <Button onClick={() => navigate(`/app/weddings/${weddingId}/events`)}>
                  <Plus className="h-4 w-4" />
                  Create First Event
                </Button>
              }
            />
          ) : (
            <div className="space-y-3">
              {overview.events.map(({ event, totalSeats, assignedSeats, attendingCount, optimizationStatus }) => (
                <Card key={event.eventId} className="flex flex-wrap items-center justify-between gap-4 p-5">
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                        {event.name}
                      </h3>
                      <Badge tone={event.status === 'optimized' ? 'sage' : 'gold'}>
                        {optimizationStatus || event.status}
                      </Badge>
                    </div>
                    <p className="mt-1 text-xs text-[#5C6860] tabular-nums">
                      {event.date} · {event.startTime}–{event.endTime} · {attendingCount} attending ·{' '}
                      {assignedSeats}/{totalSeats} seats filled
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        navigate(`/app/weddings/${weddingId}/events/${event.eventId}/optimization`)
                      }
                    >
                      <Cpu className="h-3.5 w-3.5" />
                      Optimize
                    </Button>
                    <Button
                      size="sm"
                      onClick={() =>
                        navigate(`/app/weddings/${weddingId}/events/${event.eventId}/designer`)
                      }
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      Open Studio
                      <ArrowRight className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-4 lg:col-span-4">
          <h2 className="font-serif-display text-2xl font-semibold text-[#10291F]">
            Pending Setup
          </h2>
          <Card tone="ivory" className="p-5">
            {overview.pendingSetup.length === 0 ? (
              <div className="flex items-start gap-3 text-sm text-[#193B2D]">
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" />
                <span>
                  All core celebration details, venues, and seating layouts are configured. You can run optimization or export final event plans anytime.
                </span>
              </div>
            ) : (
              <ul className="space-y-3 text-sm text-[#394A40]">
                {overview.pendingSetup.map((item) => (
                  <li key={item} className="flex items-start gap-2.5">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#C6A66A]" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <h2 className="pt-2 font-serif-display text-2xl font-semibold text-[#10291F]">
            Configured Venues
          </h2>
          <Card tone="white" className="space-y-3 p-5">
            {overview.venues.length === 0 ? (
              <p className="text-sm text-[#5C6860]">
                No physical venues configured yet.{' '}
                <Link
                  to={`/app/weddings/${weddingId}/venues`}
                  className="font-medium text-[#193B2D] underline"
                >
                  Add a venue
                </Link>
              </p>
            ) : (
              overview.venues.map((v) => (
                <div
                  key={v.venueId}
                  className="rounded-xl border border-[#E8E2D4] bg-[#FBF8F1] p-3"
                >
                  <div className="font-medium text-[#10291F]">{v.name}</div>
                  <div className="mt-0.5 text-xs text-[#5C6860]">
                    {v.classification} · {v.widthFt}×{v.lengthFt} ft · Cap {v.seatingCapacity} ·{' '}
                    {v.parkingCapacity.car} car bays
                  </div>
                </div>
              ))
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
