import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Copy, MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { useWorkspace } from '../components/AppShell';
import { Badge, Button, Card, Check, Choice, Empty, Input, Modal, PageTitle, Select, useTalk } from '../components/kit';
import { count, niceDate, niceTime, useAction } from '../lib';
import type { EventItem, ParkingCapacity, Venue } from '../types';

const KINDS = ['Reception', 'Wedding ceremony', 'Sangeet', 'Mehendi', 'Haldi', 'Engagement', 'Other'];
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

  const newEvent = () => setEvent({ name: '', eventType: 'Reception', date: wedding.endDate, startTime: '18:00', endTime: '22:00', venueId: venues[0]?.venueId ?? null, expectedAttendance: 100, rsvpEnabled: true });
  const newVenue = () => setVenue({ name: '', address: '', classification: 'indoor', seatingCapacity: 400, parkingCapacity: { ...NO_PARKING, car: 40, twoWheeler: 30, accessible: 2 } });

  const [params, setParams] = useSearchParams();
  const opening = params.get('add'); // the chatbot links straight to these two
  useEffect(() => {
    if (!opening) return;
    if (opening === 'venue') newVenue(); else newEvent();
    setParams({}, { replace: true });
  }, [opening]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveEvent = async () => {
    if (!event) return;
    const { eventId, ...data } = event;
    data.name = data.name.trim() || data.eventType;
    if (await run('save', async () => { await (eventId ? api.updateEvent(eventId, data) : api.createEvent(wedding.weddingId, data)); await reload(); }, 'Event saved.')) setEvent(null);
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
  const set = (changes: Partial<EventForm>) => setEvent((e) => e && { ...e, ...changes });
  const setV = (changes: Partial<VenueForm>) => setVenue((v) => v && { ...v, ...changes });
  const park = (key: keyof ParkingCapacity, label: string) => (
    <Input label={label} type="number" min={0} max={20000} required value={venue!.parkingCapacity[key]} onChange={(e) => setV({ parkingCapacity: { ...venue!.parkingCapacity, [key]: e.target.valueAsNumber || 0 } })} />
  );

  return (
    <>
      <PageTitle title="Events" hint="Each celebration has its own guest replies, room and seating plan.">
        {events.length > 0 && <Button onClick={newEvent}><Plus className="h-5 w-5" aria-hidden />Add an event</Button>}
      </PageTitle>
      {events.length === 0 && <Empty title="What are you celebrating?" hint="Add your first event, such as the reception."><Button onClick={newEvent}><Plus className="h-5 w-5" aria-hidden />Add an event</Button></Empty>}
      <ul className="grid gap-4 md:grid-cols-2">
        {events.map(({ event: e, people }) => (
          <li key={e.eventId}>
            <Card className="flex h-full flex-col">
              <h2 className="text-2xl font-semibold">{e.name}</h2>
              <p className="mt-1 text-base text-[#4D5A52]">{niceDate(e.date)}<br />{niceTime(e.startTime)} to {niceTime(e.endTime)}</p>
              <p className="mt-2 flex items-center gap-2 text-base"><MapPin className="h-4 w-4 text-[#9F7B38]" aria-hidden />{venues.find((v) => v.venueId === e.venueId)?.name ?? 'No venue chosen yet'}</p>
              <p className="mt-2 mb-4"><Badge tone={e.rsvpEnabled ? 'good' : 'plain'}>{e.rsvpEnabled ? `Taking replies: ${people.confirmed} coming` : 'Not on the invitation'}</Badge></p>
              <div className="mt-auto flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEvent({ ...e })}><Pencil className="h-4 w-4" aria-hidden />Change</Button>
                <Button size="sm" variant="ghost" busy={busy === `copy-${e.eventId}`} onClick={() => run(`copy-${e.eventId}`, async () => { await api.duplicateEvent(e.eventId, `${e.name} (copy)`); await reload(); }, 'Copied, with the same room and replies.')}><Copy className="h-4 w-4" aria-hidden />Copy</Button>
                <Button size="sm" variant="ghost" busy={busy === `del-${e.eventId}`} onClick={() => removeEvent(e)}><Trash2 className="h-4 w-4" aria-hidden />Delete</Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <div className="mt-12 mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-3xl font-semibold">Venues</h2>
        <Button variant="secondary" onClick={newVenue}><Plus className="h-5 w-5" aria-hidden />Add a venue</Button>
      </div>
      {venues.length === 0 && <p className="text-base text-[#4D5A52]">Add the hall or lawn so guests can see the address, and so we can check the parking.</p>}
      <ul className="grid gap-4 md:grid-cols-2">
        {venues.map((v) => (
          <li key={v.venueId}>
            <Card>
              <h3 className="text-2xl font-semibold">{v.name}</h3>
              <p className="mt-1 text-base text-[#4D5A52]">{v.address || 'No address yet'}</p>
              <p className="mt-2 mb-4 text-base">{{ indoor: 'Indoors', outdoor: 'Open air', hybrid: 'Part indoors, part open air' }[v.classification]}. Holds {v.seatingCapacity} people and {count(v.parkingCapacity.car, 'car')}.</p>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setVenue({ ...v })}><Pencil className="h-4 w-4" aria-hidden />Change</Button>
                <Button size="sm" variant="ghost" busy={busy === `del-${v.venueId}`} onClick={() => removeVenue(v)}><Trash2 className="h-4 w-4" aria-hidden />Delete</Button>
              </div>
            </Card>
          </li>
        ))}
      </ul>

      <Modal open={event !== null} onClose={() => setEvent(null)} title={event?.eventId ? 'Change event' : 'Add an event'}>
        {event && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void saveEvent(); }}>
            {!event.eventId && <Choice label="What is it?" value={event.eventType} options={KINDS.map((k) => ({ value: k, label: k }))} onChange={(eventType) => set({ eventType })} />}
            <Input label="Name" placeholder={event.eventType} required={event.eventType === 'Other' || !!event.eventId} minLength={2} maxLength={100} value={event.name} onChange={(e) => set({ name: e.target.value })} />
            <Input label="Date" type="date" required value={event.date} onChange={(e) => set({ date: e.target.value })} />
            <div className="grid grid-cols-2 gap-4">
              <Input label="Starts" type="time" required value={event.startTime} onChange={(e) => set({ startTime: e.target.value })} />
              <Input label="Ends" type="time" required value={event.endTime} onChange={(e) => set({ endTime: e.target.value })} />
            </div>
            <Select label="Venue" value={event.venueId ?? ''} onChange={(e) => set({ venueId: e.target.value || null })} hint={venues.length ? undefined : 'You can add a venue after saving.'}>
              <option value="">Not decided yet</option>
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
