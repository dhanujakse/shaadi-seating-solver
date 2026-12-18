import React, { useEffect, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  CalendarDays,
  Car,
  Copy,
  Cpu,
  FileText,
  LayoutGrid,
  Plus,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import type { WorkspaceContextValue } from '../components/AppShell';
import { Badge, Button, Card, EmptyState, Input, Modal, Select } from '../components/ui';
import type { EventItem, Venue } from '../types';

const OPTIONAL_TEMPLATES = [
  'Roka / Engagement',
  'Mehendi',
  'Haldi',
  'Sangeet',
  'Baraat / Arrival',
  'Wedding Ceremony',
  'Reception',
  'Cocktail / Welcome Party',
  'Family Dinner',
  'Custom Event',
];

export default function EventsPage() {
  const { weddingId } = useParams();
  const navigate = useNavigate();
  const { refreshWorkspace } = useOutletContext<WorkspaceContextValue>();
  const [events, setEvents] = useState<EventItem[]>([]);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<EventItem | null>(null);
  const [dupTarget, setDupTarget] = useState<EventItem | null>(null);
  const [dupName, setDupName] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<EventItem | null>(null);

  const [name, setName] = useState('');
  const [eventType, setEventType] = useState('Custom Event');
  const [date, setDate] = useState('2026-12-26');
  const [startTime, setStartTime] = useState('18:00');
  const [endTime, setEndTime] = useState('22:00');
  const [venueId, setVenueId] = useState('');
  const [expectedAttendance, setExpectedAttendance] = useState(120);
  const [rsvpEnabled, setRsvpEnabled] = useState(false);
  const [description, setDescription] = useState('');

  const load = async () => {
    if (!weddingId) return;
    setLoading(true);
    try {
      const [evs, vens] = await Promise.all([
        api.listEvents(weddingId),
        api.listVenues(weddingId),
      ]);
      setEvents(evs);
      setVenues(vens);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [weddingId]);

  const openCreate = () => {
    setEditing(null);
    setName('');
    setEventType('Custom Event');
    setDate('2026-12-26');
    setStartTime('18:00');
    setEndTime('22:00');
    setVenueId(venues[0]?.venueId || '');
    setExpectedAttendance(100);
    setRsvpEnabled(false);
    setDescription('');
    setModalOpen(true);
  };

  const openEdit = (ev: EventItem) => {
    setEditing(ev);
    setName(ev.name);
    setEventType(ev.eventType);
    setDate(ev.date);
    setStartTime(ev.startTime);
    setEndTime(ev.endTime);
    setVenueId(ev.venueId || '');
    setExpectedAttendance(ev.expectedAttendance);
    setRsvpEnabled(ev.rsvpEnabled);
    setDescription(ev.description || '');
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weddingId || !name.trim()) return;
    const payload = {
      name: name.trim(),
      eventType,
      date,
      startTime,
      endTime,
      venueId: venueId || undefined,
      expectedAttendance: Number(expectedAttendance) || 0,
      rsvpEnabled,
      description: description.trim() || undefined,
    };
    if (editing) {
      await api.updateEvent(editing.eventId, payload);
    } else {
      await api.createEvent(weddingId, payload);
    }
    setModalOpen(false);
    await load();
    await refreshWorkspace();
  };

  const handleDuplicate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!dupTarget) return;
    await api.duplicateEvent(dupTarget.eventId, {
      newName: dupName.trim() || `${dupTarget.name} (Copy)`,
      copyLayout: true,
      copyGuestList: true,
    });
    setDupTarget(null);
    await load();
    await refreshWorkspace();
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    await api.deleteEvent(deleteTarget.eventId);
    setDeleteTarget(null);
    await load();
    await refreshWorkspace();
  };

  const venueNameMap = Object.fromEntries(venues.map((v) => [v.venueId, v.name]));

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
            Celebration Events
          </h1>
          <p className="mt-1 text-sm text-[#5C6860]">
            Each event maintains its own seating arrangement and guest attendance, and can share physical venues across time slots.
          </p>
        </div>
        <Button onClick={openCreate}>
          <Plus className="h-4 w-4" />
          Add Event
        </Button>
      </div>

      {loading ? (
        <div className="h-52 animate-pulse rounded-2xl bg-[#EFE9DA]" />
      ) : events.length === 0 ? (
        <EmptyState
          icon={<CalendarDays className="h-7 w-7" />}
          title="No events yet"
          description="Create any ceremony, dinner, reception, or custom gathering. Templates are completely optional."
          action={
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              Add First Event
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {events.map((ev, idx) => (
            <Card
              key={ev.eventId}
              tone={idx % 3 === 0 ? 'white' : idx % 3 === 1 ? 'sage' : 'ivory'}
              className="flex flex-col justify-between p-6"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex flex-wrap gap-2">
                    <Badge tone="gold">{ev.eventType}</Badge>
                    <Badge tone={ev.status === 'optimized' ? 'sage' : 'neutral'}>
                      {ev.status}
                    </Badge>
                    {ev.rsvpEnabled && <Badge tone="lavender">RSVP On</Badge>}
                  </div>
                  <div className="flex gap-1">
                    <button
                      onClick={() => {
                        setDupTarget(ev);
                        setDupName(`${ev.name} (Copy)`);
                      }}
                      title="Duplicate event & layout"
                      className="rounded-lg p-1.5 text-[#5C6860] hover:bg-[#E9F0E6] hover:text-[#10291F] cursor-pointer"
                    >
                      <Copy className="h-4 w-4" />
                    </button>
                    <button
                      onClick={() => setDeleteTarget(ev)}
                      title="Delete event"
                      className="rounded-lg p-1.5 text-[#78342E] hover:bg-[#F4E5E2] cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <h2 className="mt-3 font-serif-display text-2xl font-semibold text-[#10291F]">
                  {ev.name}
                </h2>
                <div className="mt-1.5 text-xs text-[#5C6860] tabular-nums">
                  {ev.date} · {ev.startTime}–{ev.endTime} · Venue:{' '}
                  <strong className="font-medium text-[#193B2D]">
                    {ev.venueId ? venueNameMap[ev.venueId] || 'Assigned' : 'Not assigned'}
                  </strong>{' '}
                  · Expected: {ev.expectedAttendance}
                </div>
                {ev.description && (
                  <p className="mt-2 text-sm text-[#4D5A52]">{ev.description}</p>
                )}
              </div>

              <div className="mt-5 flex flex-wrap gap-2 border-t border-[#E4DEC9] pt-4">
                <Button
                  size="sm"
                  onClick={() =>
                    navigate(`/app/weddings/${weddingId}/events/${ev.eventId}/designer`)
                  }
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  2D/3D Studio
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    navigate(`/app/weddings/${weddingId}/events/${ev.eventId}/optimization`)
                  }
                >
                  <Cpu className="h-3.5 w-3.5" />
                  Optimize
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() =>
                    navigate(`/app/weddings/${weddingId}/events/${ev.eventId}/parking`)
                  }
                >
                  <Car className="h-3.5 w-3.5" />
                  Parking
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() =>
                    navigate(`/app/weddings/${weddingId}/events/${ev.eventId}/plan`)
                  }
                >
                  <FileText className="h-3.5 w-3.5" />
                  Final Plan
                </Button>
                <Button size="sm" variant="ghost" onClick={() => openEdit(ev)}>
                  Edit
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Create / Edit Event Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Event' : 'Add Celebration Event'}
      >
        <form onSubmit={handleSave} className="space-y-4">
          <Select
            label="Event Category (Optional Template)"
            value={eventType}
            onChange={(e) => {
              const val = e.target.value;
              setEventType(val);
              if (!editing && !name && val !== 'Custom Event') setName(val);
            }}
          >
            {OPTIONAL_TEMPLATES.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </Select>
          <Input
            label="Event Name *"
            placeholder="e.g., Evening Reception or Haldi Courtyard"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <div className="grid grid-cols-3 gap-3">
            <Input
              label="Date"
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              required
            />
            <Input
              label="Start"
              type="time"
              value={startTime}
              onChange={(e) => setStartTime(e.target.value)}
              required
            />
            <Input
              label="End"
              type="time"
              value={endTime}
              onChange={(e) => setEndTime(e.target.value)}
              required
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Physical Venue" value={venueId} onChange={(e) => setVenueId(e.target.value)}>
              <option value="">Select later</option>
              {venues.map((v) => (
                <option key={v.venueId} value={v.venueId}>
                  {v.name} ({v.classification})
                </option>
              ))}
            </Select>
            <Input
              label="Expected Guest Count"
              type="number"
              min={0}
              value={expectedAttendance}
              onChange={(e) => setExpectedAttendance(Number(e.target.value))}
            />
          </div>
          <label className="flex items-center gap-2.5 text-sm text-[#193B2D]">
            <input
              type="checkbox"
              checked={rsvpEnabled}
              onChange={(e) => setRsvpEnabled(e.target.checked)}
              className="h-4 w-4 rounded border-[#DFD9C9]"
            />
            Enable optional digital RSVP link for this event
          </label>
          <Input
            label="Description (Optional)"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Seating style, winter heating, or arrival notes..."
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editing ? 'Save Changes' : 'Create Event'}</Button>
          </div>
        </form>
      </Modal>

      {/* Duplicate Event Modal */}
      <Modal
        open={Boolean(dupTarget)}
        onClose={() => setDupTarget(null)}
        title="Duplicate Event & Layout"
      >
        <form onSubmit={handleDuplicate} className="space-y-4">
          <p className="text-sm text-[#5C6860]">
            Creates a new independent event copying the physical furniture layout and guest roster from{' '}
            <strong>{dupTarget?.name}</strong>.
          </p>
          <Input
            label="New Event Name"
            value={dupName}
            onChange={(e) => setDupName(e.target.value)}
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setDupTarget(null)}>
              Cancel
            </Button>
            <Button type="submit">Duplicate Event</Button>
          </div>
        </form>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        title="Delete Event"
      >
        <p className="text-sm text-[#4D5A52]">
          Are you sure you want to delete <strong>{deleteTarget?.name}</strong>? Its event-specific layout will be removed, while your shared guest directory remains intact.
        </p>
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteTarget(null)}>
            Cancel
          </Button>
          <Button variant="danger" onClick={handleDelete}>
            Delete Event
          </Button>
        </div>
      </Modal>
    </div>
  );
}
