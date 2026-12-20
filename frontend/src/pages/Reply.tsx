import { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { CalendarPlus, Copy, MapPin, Plus, X } from 'lucide-react';
import { api } from '../api';
import { Button, Card, Check, Choice, Input, Loading, Notice, TextArea } from '../components/kit';
import { Wish, Wishes, withKey, without } from '../components/Importance';
import { AGES, GENDERS, copyText, messageOf, niceDate, niceDays, niceTime, useAction } from '../lib';
import { uid } from '../room';
import type { Age, Attendee, FamilyReply, Gender, PublicEvent, PublicWedding, Receipt, VehicleMode } from '../types';

const person = (): Attendee => ({ name: '', ageCategory: 'adult', requiresAccessibleSeat: false });
const EMPTY: FamilyReply = {
  attending: true, eventIds: [], contactPhone: null, attendees: [person()], vehicle: { mode: 'none', count: 1, parkingRequired: true, accessibleTransport: false },
  preferences: { warmZone: false, familyTogether: true }, separationRequest: null,
};
const TRAVEL: { value: VehicleMode; label: string }[] = [
  { value: 'car', label: 'Car' }, { value: 'two_wheeler', label: 'Two-wheeler' }, { value: 'bus', label: 'Bus or van' }, { value: 'taxi', label: 'Taxi' }, { value: 'none', label: 'Other / not sure' },
];
const savedKey = (token: string) => `vivahsthan.reply.${token.slice(-24)}`;

/** The one page a guest sees. With `change`, it opens a reply that was already sent. */
export default function Reply({ change = false }: { change?: boolean }) {
  const { token = '' } = useParams();
  const navigate = useNavigate();
  const [page, setPage] = useState<{ wedding: PublicWedding; events: PublicEvent[] } | null>(null);
  const [problem, setProblem] = useState('');
  const [form, setForm] = useState<FamilyReply>(EMPTY);
  const [answered, setAnswered] = useState(change);
  const [submissionId, setSubmissionId] = useState(uid() + uid()); // the same for every retry, so nobody is counted twice
  const [receipt, setReceipt] = useState<Receipt | null>(null);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const { run } = useAction();
  const earlier = change ? null : localStorage.getItem(savedKey(token));

  useEffect(() => {
    let live = true;
    (async () => {
      if (change) {
        const r = await api.openReply(token);
        if (!live) return;
        if (!r.open) setProblem('Replies are closed now. Please contact the family directly.');
        setPage(r);
        if (r.reply) setForm({ ...r.reply, vehicle: { ...r.reply.vehicle, mode: r.reply.vehicle.mode === 'other' ? 'none' : r.reply.vehicle.mode } });
      } else {
        const r = await api.openInvite(token);
        if (!live) return;
        setPage(r);
        if (!r.events.length) setProblem('The family is still preparing this invitation. Please look again in a few days.');
        if (r.events.length === 1) setForm((f) => ({ ...f, eventIds: [r.events[0].eventId] }));
      }
    })().catch((err) => live && setProblem(messageOf(err)));
    return () => { live = false; };
  }, [token, change]);

  const set = (changes: Partial<FamilyReply>) => setForm((f) => ({ ...f, ...changes }));
  const setPerson = (i: number, changes: Partial<Attendee>) => set({ attendees: form.attendees.map((a, j) => (j === i ? { ...a, ...changes } : a)) });

  async function submit() {
    setError('');
    if (form.attending && !form.eventIds.length) return setError('Please choose at least one event.');
    setSending(true);
    try {
      const body: FamilyReply = { ...form, eventIds: form.attending ? form.eventIds : [], attendees: (form.attending ? form.attendees : form.attendees.slice(0, 1)).map((a) => ({ ...a, name: a.name.trim() })), contactPhone: form.contactPhone?.trim() || null, separationRequest: form.separationRequest?.trim() || null };
      const r = change ? await api.changeReply(token, body) : await api.sendReply(token, { ...body, submissionId });
      if (!change) { try { localStorage.setItem(savedKey(token), r.editToken); } catch { /* private browsing: the link on the next screen still works */ } }
      setReceipt(r);
      window.scrollTo(0, 0);
    } catch (err) {
      setError(messageOf(err));
    } finally {
      setSending(false);
    }
  }

  if (!page && !problem) return <Loading text="Opening your invitation…" />;
  const editLink = receipt && `${window.location.origin}/reply/${receipt.editToken}`;

  return (
    <div className="min-h-dvh bg-[#F8F5ED] pb-12">
      <header className="relative isolate overflow-hidden px-5 pt-14 pb-10 text-center">
        <img src="/assets/hero-courtyard.webp" alt="" className="absolute inset-0 -z-20 h-full w-full object-cover object-[70%_40%]" />
        <div className="absolute inset-0 -z-10 bg-linear-to-b from-[#F8F5ED]/75 to-[#F8F5ED]" />
        {page && <><p className="font-display text-2xl italic">{page.wedding.greeting?.trim() || 'Warm greetings!'}</p><h1 className="rise mt-2 text-5xl font-semibold">{page.wedding.coupleNames}</h1><p className="mt-3 text-lg">{niceDays(page.wedding.startDate, page.wedding.endDate)}</p></>}
      </header>

      <main className="mx-auto max-w-xl space-y-5 px-4">
        {problem && <Notice tone="wait" title="Sorry">{problem}</Notice>}

        {page && !problem && receipt && (
          <Card className="text-center sm:p-8">
            <h2 className="text-4xl font-semibold">{receipt.attending ? `Thank you, ${receipt.primaryGuest}!` : `We will miss you, ${receipt.primaryGuest}.`}</h2>
            <p className="mt-2 text-lg">{receipt.attending ? `${receipt.attendeeCount === 1 ? 'Your seat is' : `Seats for all ${receipt.attendeeCount} of you are`} being arranged. See you at the wedding!` : 'Thank you for letting the family know.'}</p>
            <p className="mt-5 text-base text-[#4D5A52]">Your reply number is <strong>{receipt.reference}</strong></p>
            <div className="mt-5 flex flex-col gap-3">
              <Button variant="secondary" onClick={() => { if (change) setReceipt(null); else navigate(`/reply/${receipt.editToken}`); }}>Change my reply</Button>
              <Button variant="ghost" onClick={() => run('copy', () => copyText(editLink!), 'Link copied. Keep it private.')}><Copy className="h-4 w-4" aria-hidden />Copy my private link, to change it later</Button>
              {!change && <Button variant="ghost" onClick={() => { setForm({ ...EMPTY, eventIds: page.events.length === 1 ? [page.events[0].eventId] : [] }); setAnswered(false); setSubmissionId(uid() + uid()); setReceipt(null); }}>Reply for another family</Button>}
            </div>
          </Card>
        )}

        {page && !problem && !receipt && (
          <>
            {page.wedding.message && !change && <p className="text-center text-lg leading-relaxed whitespace-pre-line">{page.wedding.message}</p>}
            {earlier && !answered && <Notice tone="info" title="You have already replied from this phone" action={<Button size="sm" onClick={() => navigate(`/reply/${earlier}`)}>Change my reply</Button>}>You can also reply for another family below.</Notice>}
            <ul className="space-y-3">
              {page.events.map((e) => (
                <li key={e.eventId}><Card>
                  <h2 className="text-2xl font-semibold">{e.name}</h2>
                  <p className="mt-1 text-base">{niceDate(e.date)}, {niceTime(e.startTime)} to {niceTime(e.endTime)}</p>
                  {e.venue && <a className="mt-2 flex items-start gap-2 text-base underline decoration-[#C6A66A] underline-offset-4" target="_blank" rel="noreferrer" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${e.venue.name} ${e.venue.address ?? ''}`)}`}><MapPin className="mt-1 h-4 w-4 shrink-0" aria-hidden />{[e.venue.name, e.venue.address].filter(Boolean).join(', ')}</a>}
                  <button type="button" className="mt-2 flex cursor-pointer items-center gap-2 text-base underline decoration-[#C6A66A] underline-offset-4" onClick={() => addToCalendar(e, page.wedding.coupleNames)}><CalendarPlus className="h-4 w-4" aria-hidden />Add to my calendar</button>
                </Card></li>
              ))}
            </ul>

            <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
              <Card>
                <h2 className="mb-3 text-3xl font-semibold">Will you come?</h2>
                <div className="grid grid-cols-2 gap-3">
                  <Button size="lg" variant={answered && form.attending ? 'primary' : 'secondary'} aria-pressed={answered && form.attending} onClick={() => { set({ attending: true }); setAnswered(true); }}>Yes, we will</Button>
                  <Button size="lg" variant={answered && !form.attending ? 'primary' : 'secondary'} aria-pressed={answered && !form.attending} onClick={() => { set({ attending: false }); setAnswered(true); }}>Sorry, no</Button>
                </div>
              </Card>

              {answered && !form.attending && <Card><Input label="Your name" autoComplete="name" required maxLength={120} value={form.attendees[0].name} onChange={(e) => setPerson(0, { name: e.target.value })} /></Card>}

              {answered && form.attending && (
                <>
                  {page.events.length > 1 && (
                    <Card>
                      <h2 className="mb-2 text-2xl font-semibold">Which events?</h2>
                      {page.events.map((e) => <Check key={e.eventId} label={e.name} hint={niceDate(e.date, false)} checked={form.eventIds.includes(e.eventId)} onChange={(x) => set({ eventIds: x.target.checked ? [...form.eventIds, e.eventId] : form.eventIds.filter((i) => i !== e.eventId) })} />)}
                    </Card>
                  )}
                  <Card>
                    <h2 className="text-2xl font-semibold">Who is coming?</h2>
                    <p className="mb-4 text-base text-[#4D5A52]">Add everyone in your family, including yourself.</p>
                    <ol className="space-y-4">
                      {form.attendees.map((a, i) => (
                        <li key={a.guestId ?? i} className="space-y-3 rounded-xl border border-[#E4DEC9] bg-[#FBF8F1] p-4">
                          <div className="flex items-end gap-2">
                            <div className="flex-1"><Input label={i === 0 ? 'Your name' : `Person ${i + 1}`} autoComplete={i === 0 ? 'name' : 'off'} required maxLength={120} value={a.name} onChange={(e) => setPerson(i, { name: e.target.value })} /></div>
                            {i > 0 && <Button variant="ghost" aria-label={`Remove ${a.name || `person ${i + 1}`}`} onClick={() => set({ attendees: form.attendees.filter((_, j) => j !== i) })}><X className="h-5 w-5" /></Button>}
                          </div>
                          <Choice value={a.ageCategory} options={(Object.keys(AGES) as Age[]).map((value) => ({ value, label: AGES[value] }))} onChange={(ageCategory) => setPerson(i, { ageCategory })} />
                          <Choice label="For the seating picture (optional)" value={a.gender ?? null} options={(['female', 'male'] as Gender[]).map((value) => ({ value, label: GENDERS[a.ageCategory][value] }))} onChange={(gender) => setPerson(i, { gender })} />
                          <Check label="Uses a wheelchair or cannot manage steps" checked={a.requiresAccessibleSeat} onChange={(e) => setPerson(i, { requiresAccessibleSeat: e.target.checked })} />
                        </li>
                      ))}
                    </ol>
                    {form.attendees.length < 20 && <Button variant="secondary" className="mt-4 w-full" onClick={() => set({ attendees: [...form.attendees, person()] })}><Plus className="h-5 w-5" aria-hidden />Add another person</Button>}
                  </Card>
                  <Card className="space-y-4">
                    <h2 className="text-2xl font-semibold">How will you travel?</h2>
                    <Choice value={form.vehicle.mode} options={TRAVEL} onChange={(mode) => set({ vehicle: { ...form.vehicle, mode } })} />
                    {['car', 'two_wheeler', 'bus'].includes(form.vehicle.mode) && (
                      <>
                        <Input label="How many vehicles?" type="number" inputMode="numeric" min={1} max={20} required value={form.vehicle.count || ''} onChange={(e) => set({ vehicle: { ...form.vehicle, count: e.target.valueAsNumber || 0 } })} />
                        <Check label="We need a parking space" checked={form.vehicle.parkingRequired} onChange={(e) => set({ vehicle: { ...form.vehicle, parkingRequired: e.target.checked } })} />
                        {form.vehicle.parkingRequired && <Check label="Wheelchair-friendly parking, please" checked={form.vehicle.accessibleTransport} onChange={(e) => set({ vehicle: { ...form.vehicle, accessibleTransport: e.target.checked } })} />}
                      </>
                    )}
                  </Card>
                  <Card className="space-y-3">
                    <h2 className="text-2xl font-semibold">Anything else?</h2>
                    <Wish about="our family together" label="Seat our family together" hint={form.attendees.length > 1 ? `All ${form.attendees.length} of you at one table.` : undefined}
                      checked={form.preferences.familyTogether} matters={form.preferences.importance?.family}
                      onCheck={(yes) => set({ preferences: { ...form.preferences, familyTogether: yes, importance: without(form.preferences.importance, 'family') } })}
                      onMatters={(v) => set({ preferences: { ...form.preferences, importance: withKey(form.preferences.importance, 'family', v) } })} />
                    <Wish about="a warm seat" label="We would like a warm seat, away from the wind" checked={form.preferences.warmZone} matters={form.preferences.importance?.warm}
                      onCheck={(yes) => set({ preferences: { ...form.preferences, warmZone: yes, importance: without(form.preferences.importance, 'warm') } })}
                      onMatters={(v) => set({ preferences: { ...form.preferences, importance: withKey(form.preferences.importance, 'warm', v) } })} />
                    <Wishes value={form.preferences} onChange={(w) => set({ preferences: { ...form.preferences, ...w } })} />
                    <Input label="Phone number, if you like" type="tel" autoComplete="tel" maxLength={30} value={form.contactPhone ?? ''} onChange={(e) => set({ contactPhone: e.target.value })} />
                    <TextArea label="Is there anyone you would rather not sit with?" maxLength={300} value={form.separationRequest ?? ''} onChange={(e) => set({ separationRequest: e.target.value })} hint="Only the wedding organizer will see this." />
                  </Card>
                </>
              )}
              {error && <Notice tone="bad">{error}</Notice>}
              {answered && <Button type="submit" size="lg" className="w-full" busy={sending}>{change ? 'Save my changes' : 'Send my reply'}</Button>}
            </form>
          </>
        )}
      </main>
    </div>
  );
}

function addToCalendar(e: PublicEvent, couple: string) {
  const stamp = (day: string, clock: string) => `${day.replace(/-/g, '')}T${clock.replace(':', '')}00`;
  const nextDay = new Date(`${e.date}T12:00:00Z`);
  nextDay.setUTCDate(nextDay.getUTCDate() + 1);
  const endDay = e.endTime > e.startTime ? e.date : nextDay.toISOString().slice(0, 10);
  const safe = (t: string) => t.replace(/[\\;,]/g, '\\$&').replace(/\n/g, ' ');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//VivahSthan//EN', 'BEGIN:VEVENT', `UID:${e.eventId}@vivahsthan`, `DTSTAMP:${new Date().toISOString().replace(/[-:]|\.\d+/g, '')}`, `DTSTART:${stamp(e.date, e.startTime)}`, `DTEND:${stamp(endDay, e.endTime)}`, `SUMMARY:${safe(`${e.name}: ${couple}`)}`, ...(e.venue ? [`LOCATION:${safe([e.venue.name, e.venue.address].filter(Boolean).join(', '))}`] : []), 'END:VEVENT', 'END:VCALENDAR'];
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'wedding.ics';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
