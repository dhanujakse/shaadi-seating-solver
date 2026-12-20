import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { api, ApiError } from '../api';
import { useWorkspace } from '../components/AppShell';
import { Badge, Button, Card, Check, Choice, Empty, Input, Modal, Notice, PageTitle, Select, useTalk } from '../components/kit';
import { count, niceDate, niceTime, useAction } from '../lib';
import type { EventItem, ParkingCapacity, Venue } from '../types';

const KINDS = ['Reception', 'Wedding Ceremony', 'Sangeet', 'Mehendi', 'Haldi', 'Engagement', 'Other'] as const;
const normEventName = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
type EventForm = Pick<EventItem, 'name' | 'eventType' | 'date' | 'startTime' | 'endTime' | 'venueId' | 'expectedAttendance' | 'rsvpEnabled'> & { eventId?: string };
type VenueForm = Pick<Venue, 'name' | 'address' | 'classification' | 'seatingCapacity' | 'parkingCapacity'> & { venueId?: string };
const NO_PARKING: ParkingCapacity = { car: 0, twoWheeler: 0, bus: 0, van: 0, accessible: 0, vip: 0, valet: 0, overflow: 0 };

export default function Events() {
  const { overview, reload } = useWorkspace();
  const { wedding, events, venues } = overview;
  const { busy, run } = useAction();
  const { ask } = useTalk();
  const [event, setEvent] = useState<EventForm | null>(null);
  const [venue, setVenue] = useState<VenueForm | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [duplicateMatch, setDuplicateMatch] = useState<EventItem | null>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  const focusNameInput = () => {
    requestAnimationFrame(() => nameInputRef.current?.focus());
  };

  const isModalOpen = event !== null;
  const activeEventType = event?.eventType;
  useEffect(() => {
    if (!isModalOpen) return;
    if (activeEventType === '' || activeEventType === 'Other') {
      const id = setTimeout(() => nameInputRef.current?.focus(), 0);
      return () => clearTimeout(id);
    }
  }, [isModalOpen, activeEventType]);

  const newEvent = () => {
    setFormError(null);
    setDuplicateMatch(null);
    setEvent({
      name: '',
      eventType: '',
      date: wedding.endDate,
      startTime: '',
      endTime: '',
      venueId: null,
      expectedAttendance: 100,
      rsvpEnabled: true,
    });
  };

  const editEvent = (e: EventItem) => {
    setFormError(null);
    setDuplicateMatch(null);
    const matchedKind = KINDS.find((k) => k.toLowerCase() === e.eventType.toLowerCase());
    setEvent({ ...e, eventType: matchedKind ?? e.eventType });
  };

  const newVenue = () => setVenue({ name: '', address: '', classification: 'indoor', seatingCapacity: 400, parkingCapacity: { ...NO_PARKING, car: 40, twoWheeler: 30, accessible: 2 } });

  const [params, setParams] = useSearchParams();
  const opening = params.get('add'); // the chatbot links straight to these two
  useEffect(() => {
    if (!opening) return;
    if (opening === 'venue') newVenue(); else newEvent();
    setParams({}, { replace: true });
  }, [opening]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleEventTypeSelect = (nextType: string) => {
    setFormError(null);
    if (nextType === 'Other') {
      setEvent((prev) => (prev ? { ...prev, eventType: 'Other', name: '' } : prev));
      focusNameInput();
      return;
    }
    setEvent((prev) => (prev ? { ...prev, eventType: nextType, name: nextType } : prev));
  };

  const saveEvent = async (allowDuplicate = false) => {
    if (!event) return;
    const trimmedName = event.name.trim();
    if (trimmedName.length < 2) {
      setFormError('Please enter an event name (at least 2 characters).');
      focusNameInput();
      return;
    }
    if (!event.date) {
      setFormError('Please select an event date.');
      return;
    }
    if (!event.startTime || !event.endTime) {
      setFormError('Please select both start time and end time.');
      return;
    }
    if (event.endTime <= event.startTime) {
      setFormError('End time must be later than start time.');
      return;
    }
    if (!event.venueId) {
      setFormError(venues.length === 0 ? 'Create a venue first before saving an event.' : 'Please select a venue.');
      return;
    }
    setFormError(null);
    const { eventId, ...rest } = event;
    const data = {
      ...rest,
      name: trimmedName,
      eventType: rest.eventType || 'Other',
    };

    if (!eventId && !allowDuplicate) {
      const wanted = normEventName(trimmedName);
      const match = events.find(({ event: ex }) => {
        const sameName = normEventName(ex.name) === wanted;
        const sameDate = ex.date === data.date;
        const overlaps = ex.startTime < data.endTime && data.startTime < ex.endTime;
        return sameName && sameDate && (overlaps || ex.startTime === data.startTime);
      })?.event;
      if (match) {
        setDuplicateMatch(match);
        return;
      }
    }

    setDuplicateMatch(null);
    if (!eventId && !allowDuplicate) {
      const err = await api.createEvent(wedding.weddingId, { ...data, allowDuplicate: false }).then(() => null, (e: unknown) => e);
      if (err instanceof ApiError && err.code === 'DUPLICATE_EVENT') {
        const wanted = normEventName(trimmedName);
        const match = events.find(({ event: ex }) => normEventName(ex.name) === wanted && ex.date === data.date)?.event ?? null;
        if (match) setDuplicateMatch(match);
        else setFormError(err.message);
        return;
      }
      if (err) {
        await run('save', () => Promise.reject(err));
        return;
      }
      await run('save', async () => { await reload(); }, 'Event saved.');
      setEvent(null);
      return;
    }

    const saved = await run('save', async () => {
      await (eventId
        ? api.updateEvent(eventId, data)
        : api.createEvent(wedding.weddingId, { ...data, allowDuplicate }));
      await reload();
    }, 'Event saved.');
    if (saved) setEvent(null);
  };

  const saveVenue = async () => {
    if (!venue) return;
    const { venueId, ...data } = venue;
    if (await run('save', async () => { await (venueId ? api.updateVenue(venueId, data) : api.createVenue(wedding.weddingId, data)); await reload(); }, 'Venue saved.')) setVenue(null);
  };
  const removeEvent = async (e: EventItem) => {
    if (await ask({ title: `Delete ${e.name}?`, text: 'Its room, seating plan and replies will be deleted too. This cannot be undone.', yes: 'Delete event' }))
      await run(`del-${e.eventId}`, async () => { await api.deleteEvent(e.eventId); await reload(); }, `${e.name} was deleted.`);
  };
  const removeVenue = async (v: Venue) => {
    if (await ask({ title: `Delete ${v.name}?`, text: 'Events at this venue stay, but they will have no venue until you choose another.', yes: 'Delete venue' }))
      await run(`del-${v.venueId}`, async () => { await api.deleteVenue(v.venueId); await reload(); }, `${v.name} was deleted.`);
  };
  const set = (changes: Partial<EventForm>) => {
    setFormError(null);
    setDuplicateMatch(null);
    setEvent((e) => e && { ...e, ...changes });
  };
  const setV = (changes: Partial<VenueForm>) => setVenue((v) => v && { ...v, ...changes });
  const park = (key: keyof ParkingCapacity, label: string) => (
    <Input label={label} type="number" min={0} max={20000} required value={venue!.parkingCapacity[key]} onChange={(e) => setV({ parkingCapacity: { ...venue!.parkingCapacity, [key]: e.target.valueAsNumber || 0 } })} />
  );

  return (
    <>
      <PageTitle title="Venues & Events" hint="First set up your venues, then add celebrations and assign each event to a venue." />

      {/* Section 1: Venues */}
      <section aria-labelledby="venues-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="venues-heading" className="text-3xl font-semibold">Venues</h2>
            <p className="mt-1 text-base text-[#4D5A52]">Add the hall, garden or community space first so it is available when creating events.</p>
          </div>
          <Button onClick={newVenue}><Plus className="h-5 w-5" aria-hidden />Add a venue</Button>
        </div>
        {venues.length === 0 ? (
          <Empty title="No venues yet" hint="Create a venue first so guests see the address and events can be scheduled there.">
            <Button onClick={newVenue}><Plus className="h-5 w-5" aria-hidden />Add a venue</Button>
          </Empty>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {venues.map((v) => {
              const hosted = events.filter(({ event: ev }) => ev.venueId === v.venueId).map(({ event: ev }) => ev.name);
              return (
                <li key={v.venueId}>
                  <Card className="flex h-full flex-col">
                    <h3 className="text-2xl font-semibold">{v.name}</h3>
                    <p className="mt-1 text-base text-[#4D5A52]">{v.address || 'No address yet'}</p>
                    <p className="mt-2 text-base">{{ indoor: 'Indoors', outdoor: 'Open air', hybrid: 'Part indoors, part open air' }[v.classification]}. Holds {v.seatingCapacity} people and {count(v.parkingCapacity.car, 'car')}.</p>
                    <p className="mt-2 mb-4 text-sm text-[#5C6860]">{hosted.length > 0 ? `Used by: ${hosted.join(', ')}` : 'Not assigned to any event yet'}</p>
                    <div className="mt-auto flex flex-wrap gap-2">
                      <Button size="sm" variant="secondary" onClick={() => setVenue({ ...v })}><Pencil className="h-4 w-4" aria-hidden />Change</Button>
                      <Button size="sm" variant="ghost" busy={busy === `del-${v.venueId}`} onClick={() => removeVenue(v)}><Trash2 className="h-4 w-4" aria-hidden />Delete</Button>
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Section 2: Events */}
      <section aria-labelledby="events-heading" className="mt-12 border-t border-[#E4DEC9] pt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="events-heading" className="text-3xl font-semibold">Events</h2>
            <p className="mt-1 text-base text-[#4D5A52]">Each celebration has its own schedule, venue, guest replies, room and seating plan.</p>
          </div>
          {events.length > 0 && <Button onClick={newEvent}><Plus className="h-5 w-5" aria-hidden />Add an event</Button>}
        </div>
        {events.length === 0 ? (
          <Empty title="What are you celebrating?" hint={venues.length > 0 ? 'Add your first event and select its venue.' : 'Create a venue first above, then add your celebration events.'}>
            <Button onClick={newEvent}><Plus className="h-5 w-5" aria-hidden />Add an event</Button>
          </Empty>
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            {events.map(({ event: e, people }) => (
              <li key={e.eventId}>
                <Card className="flex h-full flex-col">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="text-2xl font-semibold">{e.name}</h3>
                    {e.eventType && <Badge>{e.eventType}</Badge>}
                  </div>
                  <p className="mt-1 text-base text-[#4D5A52]">{niceDate(e.date)}<br />{niceTime(e.startTime)} to {niceTime(e.endTime)}</p>
                  <p className="mt-2 flex items-center gap-2 text-base"><MapPin className="h-4 w-4 text-[#9F7B38]" aria-hidden />{venues.find((v) => v.venueId === e.venueId)?.name ?? 'No venue chosen yet'}</p>
                  <p className="mt-2 mb-4"><Badge tone={e.rsvpEnabled ? 'good' : 'plain'}>{e.rsvpEnabled ? `Taking replies: ${people.confirmed} coming` : 'Not on the invitation'}</Badge></p>
                  <div className="mt-auto flex flex-wrap gap-2">
                    <Button size="sm" variant="secondary" onClick={() => editEvent(e)}><Pencil className="h-4 w-4" aria-hidden />Change</Button>
                    <Button size="sm" variant="ghost" busy={busy === `del-${e.eventId}`} onClick={() => removeEvent(e)}><Trash2 className="h-4 w-4" aria-hidden />Delete</Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Modal open={event !== null} onClose={() => { setEvent(null); setFormError(null); setDuplicateMatch(null); }} title={event?.eventId ? 'Change event' : 'Add an event'}>
        {event && (
          <form className="space-y-4" noValidate onSubmit={(e) => { e.preventDefault(); void saveEvent(); }}>
            {formError && <Notice tone="bad">{formError}</Notice>}
            {duplicateMatch && (
              <Notice tone="wait" title="An event with similar details already exists">
                <p className="text-sm">
                  <strong>{duplicateMatch.name}</strong> on {niceDate(duplicateMatch.date)} ({niceTime(duplicateMatch.startTime)} to {niceTime(duplicateMatch.endTime)}
                  {venues.find((v) => v.venueId === duplicateMatch.venueId)?.name ? `, ${venues.find((v) => v.venueId === duplicateMatch.venueId)?.name}` : ''}).
                  Would you like to review the existing event before creating another one?
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button size="sm" variant="secondary" onClick={() => editEvent(duplicateMatch)}>
                    Review existing event
                  </Button>
                  <Button size="sm" busy={busy === 'save'} onClick={() => void saveEvent(true)}>
                    Create anyway
                  </Button>
                </div>
              </Notice>
            )}
            <Choice label="Event type" value={event.eventType || null} options={KINDS.map((k) => ({ value: k, label: k }))} onChange={handleEventTypeSelect} />
            <Input ref={nameInputRef} label="Event name" placeholder="Type event name" required minLength={2} maxLength={100} value={event.name} onChange={(e) => set({ name: e.target.value })} />
            <Input label="Date" type="date" required value={event.date} onChange={(e) => set({ date: e.target.value })} />
            <div className="grid grid-cols-2 gap-4">
              <Input label="Starts" type="time" placeholder="Select start time" required value={event.startTime} onChange={(e) => set({ startTime: e.target.value })} hint={!event.startTime ? 'Select start time' : undefined} />
              <Input label="Ends" type="time" placeholder="Select end time" required value={event.endTime} onChange={(e) => set({ endTime: e.target.value })} hint={!event.endTime ? 'Select end time' : undefined} />
            </div>
            <Select label="Venue" required value={event.venueId ?? ''} onChange={(e) => set({ venueId: e.target.value || null })} hint={venues.length === 0 ? 'Create a venue first' : undefined}>
              <option value="">Select Venue</option>
              {venues.map((v) => <option key={v.venueId} value={v.venueId}>{v.name}</option>)}
            </Select>
            <Input label="About how many guests?" type="number" min={1} max={5000} required value={event.expectedAttendance || ''} onChange={(e) => set({ expectedAttendance: e.target.valueAsNumber || 0 })} />
            <Check label="Show on the invitation" hint="Guests can say whether they are coming to this event." checked={event.rsvpEnabled} onChange={(e) => set({ rsvpEnabled: e.target.checked })} />
            <Button type="submit" size="lg" className="w-full" busy={busy === 'save'}>Save event</Button>
          </form>
        )}
      </Modal>

      <Modal open={venue !== null} onClose={() => setVenue(null)} title={venue?.venueId ? 'Change venue' : 'Add a venue'}>
        {venue && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void saveVenue(); }}>
            <Input label="Name" placeholder="Grand Wedding Hall" required minLength={2} maxLength={120} value={venue.name} onChange={(e) => setV({ name: e.target.value })} />
            <Input label="Address" placeholder="Street, city" maxLength={300} value={venue.address ?? ''} onChange={(e) => setV({ address: e.target.value })} hint="Guests will see this on the invitation." />
            <Choice label="Where is it?" value={venue.classification} options={[{ value: 'indoor', label: 'Indoors' }, { value: 'outdoor', label: 'Open air' }, { value: 'hybrid', label: 'Both' }]} onChange={(classification) => setV({ classification })} />
            <Input label="How many people does it hold?" type="number" min={1} max={10000} required value={venue.seatingCapacity || ''} onChange={(e) => setV({ seatingCapacity: e.target.valueAsNumber || 0 })} />
            <fieldset className="grid grid-cols-2 gap-4">
              <legend className="mb-2 text-lg font-semibold">Parking spaces</legend>
              {park('car', 'Cars')}
              {park('twoWheeler', 'Two-wheelers')}
              {park('bus', 'Buses')}
              {park('van', 'Vans')}
              {park('accessible', 'For wheelchair users')}
              {park('overflow', 'Extra space nearby')}
            </fieldset>
            <Button type="submit" size="lg" className="w-full" busy={busy === 'save'}>Save venue</Button>
          </form>
        )}
      </Modal>
    </>
  );
}
