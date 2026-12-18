import React, { useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Copy, ExternalLink, MailCheck } from 'lucide-react';
import { api } from '../api';
import type { WorkspaceContextValue } from '../components/AppShell';
import { Badge, Button, Card, EmptyState, Select } from '../components/ui';
import type { EventGuest, Guest } from '../types';

export default function RsvpHubPage() {
  const { weddingId } = useParams();
  const { events, activeEvent, refreshWorkspace } = useOutletContext<WorkspaceContextValue>();
  const [selectedEventId, setSelectedEventId] = useState(activeEvent?.eventId || '');
  const [guests, setGuests] = useState<Guest[]>([]);
  const [attendance, setAttendance] = useState<EventGuest[]>([]);
  const [copied, setCopied] = useState<string | null>(null);

  const effId = selectedEventId || activeEvent?.eventId || events[0]?.eventId || '';
  const currentEvent = events.find((e) => e.eventId === effId) || null;

  useEffect(() => {
    if (!weddingId || !effId) return;
    Promise.all([api.listGuests(weddingId), api.listAttendance(effId)]).then(([g, a]) => {
      setGuests(g);
      setAttendance(a);
    });
  }, [weddingId, effId]);

  const toggleRsvp = async () => {
    if (!currentEvent) return;
    await api.updateEvent(currentEvent.eventId, { rsvpEnabled: !currentEvent.rsvpEnabled });
    await refreshWorkspace();
  };

  const guestMap = Object.fromEntries(guests.map((g) => [g.guestId, g]));

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
            Optional RSVP Management
          </h1>
          <p className="mt-1 text-sm text-[#5C6860]">
            Share browser RSVP links only for selected events. Guests never need an account or mobile app, and non-responders stay eligible for seating.
          </p>
        </div>
        {currentEvent && (
          <Button variant={currentEvent.rsvpEnabled ? 'secondary' : 'primary'} onClick={toggleRsvp}>
            {currentEvent.rsvpEnabled ? 'Disable RSVP for Event' : 'Enable RSVP for Event'}
          </Button>
        )}
      </div>

      {events.length === 0 ? (
        <EmptyState
          icon={<MailCheck className="h-7 w-7" />}
          title="No events configured yet"
          description="Create an event first to generate shareable guest RSVP links."
        />
      ) : (
        <>
          <Card tone="ivory" className="flex flex-wrap items-center justify-between gap-4 p-4">
            <div className="w-72">
              <Select
                label="Select Event"
                value={effId}
                onChange={(e) => setSelectedEventId(e.target.value)}
              >
                {events.map((ev) => (
                  <option key={ev.eventId} value={ev.eventId}>
                    {ev.name} ({ev.rsvpEnabled ? 'RSVP Enabled' : 'Manual Only'})
                  </option>
                ))}
              </Select>
            </div>
            <div className="flex gap-2">
              <Badge tone="sage">
                Confirmed: {attendance.filter((a) => a.attendingStatus === 'confirmed').length}
              </Badge>
              <Badge tone="gold">
                Expected/Est.:{' '}
                {
                  attendance.filter((a) =>
                    ['expected', 'manually_estimated'].includes(a.attendingStatus),
                  ).length
                }
              </Badge>
              <Badge tone="blush">
                Declined: {attendance.filter((a) => a.attendingStatus === 'declined').length}
              </Badge>
            </div>
          </Card>

          <Card className="divide-y divide-[#EFE9DA] overflow-hidden">
            {attendance.map((eg) => {
              const g = guestMap[eg.guestId];
              if (!g) return null;
              const url = `${window.location.origin}/rsvp/${eg.rsvpToken}`;
              return (
                <div
                  key={eg.guestId}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div>
                    <div className="font-medium text-[#10291F]">{g.name}</div>
                    <div className="text-xs text-[#5C6860]">
                      Status: <strong>{eg.attendingStatus}</strong>
                      {eg.vehicleMode ? ` · Travel: ${eg.vehicleMode}` : ''}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        navigator.clipboard?.writeText(url).catch(() => {});
                        setCopied(eg.guestId);
                        setTimeout(() => setCopied(null), 1800);
                      }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                      {copied === eg.guestId ? 'Copied Link' : 'Copy Link'}
                    </Button>
                    <a
                      href={`/rsvp/${eg.rsvpToken}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 rounded-xl border border-[#DFD9C9] px-3 py-1.5 text-xs font-medium text-[#193B2D] hover:bg-[#E9F0E6]"
                    >
                      Preview <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                </div>
              );
            })}
          </Card>
        </>
      )}
    </div>
  );
}
