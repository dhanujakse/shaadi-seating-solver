import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Link2, Pencil, Plus, Upload, X } from 'lucide-react';
import { api, ApiError, type Answers, type GuestInput } from '../api';
import AddList from '../components/AddList';
import { useWorkspace } from '../components/AppShell';
import { Badge, Button, Check, Choice, Empty, Input, Loading, Modal, Notice, PageTitle, Select, useTalk } from '../components/kit';
import Character from '../components/Character';
import ListedTwice from '../components/ListedTwice';
import SeatsBar from '../components/SeatsBar';
import { AGES, ANSWERS, GENDERS, copyText, count, shareOrigin, simpleAnswer, useAction, useLoad } from '../lib';
import { kindOf } from '../room';
import type { Age, Answer, Gender, Guest } from '../types';

type Form = {
  guestId?: string; name: string; familyGroupName: string; category: string; ageCategory: Age; gender: Gender | null; closeFamily: boolean; phone: string; requiresAccessibleSeat: boolean;
  warm: boolean; restroom: boolean; entrance: boolean; stage: boolean; apart: string[]; together: string[]; answers: Answers;
};

export default function Guests() {
  const { overview, reload } = useWorkspace();
  const { wedding, events } = overview;
  const { busy, run } = useAction();
  const { ask } = useTalk();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, error, reload: reloadHere, setData } = useLoad(() => api.guests(wedding.weddingId), [wedding.weddingId]);
  const [eventId, setEventId] = useState(events[0]?.event.eventId ?? '');
  const [search, setSearch] = useState('');
  const [answer, setAnswer] = useState('');
  const [shown, setShown] = useState(50);
  const [draft, setDraft] = useState<Form | null>(null);
  const [importing, setImporting] = useState(false);

  // Replies also come in from guests' phones: fetch the list again when the numbers change
  const numbers = JSON.stringify([overview.totalGuests, events.map((r) => [r.people, r.plan?.changeCount])]);
  const seen = useRef(numbers);
  useEffect(() => {
    if (seen.current !== numbers) void reloadHere();
    seen.current = numbers;
  }, [numbers, reloadHere]);
  const opening = params.get('add'); // the chatbot links straight to these two
  useEffect(() => {
    if (!opening || !data) return;
    if (opening === 'list') setImporting(true); else setDraft(emptyForm());
    setParams({}, { replace: true });
  }, [opening, data]); // eslint-disable-line react-hooks/exhaustive-deps
  const seatChange = new Map((events.find((r) => r.event.eventId === eventId)?.plan?.changes ?? []).map((c) => [c.guestId, c.text]));

  const emptyForm = (): Form => ({ name: '', familyGroupName: '', category: 'Family', ageCategory: 'adult', gender: null, closeFamily: false, phone: '', requiresAccessibleSeat: false, warm: false, restroom: false, entrance: false, stage: false, apart: [], together: [], answers: Object.fromEntries(events.map(({ event }) => [event.eventId, 'confirmed'])) });
  const byId = useMemo(() => new Map((data ?? []).map((g) => [g.guestId, g])), [data]);
  const asForm = (g: Guest): Form => ({
    guestId: g.guestId, name: g.name, familyGroupName: g.familyGroupName ?? '', category: g.category, ageCategory: g.ageCategory ?? 'adult', gender: g.gender, closeFamily: g.isCloseFamily, phone: g.phone ?? '',
    requiresAccessibleSeat: g.requiresAccessibleSeat, warm: g.comfortPreferences.preferSheltered, restroom: !!g.comfortPreferences.preferNearRestroom,
    entrance: !!g.comfortPreferences.preferNearEntrance || (g.comfortPreferences.preferShortWalk && g.ageCategory !== 'elderly'), stage: !!g.comfortPreferences.preferNearStage,
    // The rule counts whichever of the two people it was written on, so show both
    apart: (data ?? []).filter((o) => g.incompatibleGuestIds.includes(o.guestId) || o.incompatibleGuestIds.includes(g.guestId)).map((o) => o.guestId),
    together: (data ?? []).filter((o) => g.preferredCompanionIds.includes(o.guestId) || o.preferredCompanionIds.includes(g.guestId)).map((o) => o.guestId),
    answers: Object.fromEntries(events.map(({ event }) => [event.eventId, simpleAnswer(g.attendance[event.eventId]?.attendingStatus)])),
  });
  const linked = byId.get(params.get('guest') ?? '');
  const form = draft ?? (linked ? asForm(linked) : null);
  const close = () => { setDraft(null); if (params.has('guest')) setParams({}, { replace: true }); };
  const set = (changes: Partial<Form>) => form && setDraft({ ...form, ...changes });

  if (error && !data) return <Notice tone="bad" action={<Button size="sm" variant="secondary" onClick={reloadHere}>Try again</Button>}>{error}</Notice>;
  if (!data) return <Loading />;

  const needle = search.trim().toLowerCase();
  const found = data.filter((g) =>
    (!needle || g.name.toLowerCase().includes(needle) || (g.familyGroupName ?? '').toLowerCase().includes(needle) || (g.phone ?? '').includes(needle)) &&
    (!answer || simpleAnswer(g.attendance[eventId]?.attendingStatus) === answer));
  const add = () => setDraft(emptyForm());
  const refresh = () => Promise.all([reloadHere(), reload()]);

  const save = async () => {
    if (!form) return;
    const old = form.guestId ? byId.get(form.guestId) : undefined;
    const body: GuestInput = {
      name: form.name.trim(), familyGroupName: form.familyGroupName.trim() || null, category: form.category, ageCategory: form.ageCategory, gender: form.gender, isCloseFamily: form.closeFamily, phone: form.phone.trim() || null,
      requiresAccessibleSeat: form.requiresAccessibleSeat, incompatibleGuestIds: form.apart, preferredCompanionIds: form.together,
      comfortPreferences: { preferNearIndoor: false, ...old?.comfortPreferences, preferSheltered: form.warm, preferShortWalk: form.ageCategory === 'elderly' && !!old?.comfortPreferences.preferShortWalk, preferNearRestroom: form.restroom, preferNearEntrance: form.entrance, preferNearStage: form.stage },
    };
    // Someone moved to a family typed by hand no longer belongs with the family they replied with
    if (old && body.familyGroupName !== old.familyGroupName) body.familyGroupId = data.find((g) => g.familyGroupName === body.familyGroupName && g.familyGroupId)?.familyGroupId ?? null;
    if (!old && body.familyGroupName) body.familyGroupId = data.find((g) => g.familyGroupName === body.familyGroupName && g.familyGroupId)?.familyGroupId ?? null;
    let allowDuplicate = false;
    if (!old) {
      const twin = await api.createGuest(wedding.weddingId, { ...body, answers: form.answers }).then(() => null, (err: unknown) => err);
      if (twin instanceof ApiError && twin.code === 'DUPLICATE') {
        if (!(await ask({ title: 'Is this somebody else?', text: `${twin.message} Add another person with the same name?`, yes: 'Yes, add them' }))) return;
        allowDuplicate = true;
      } else if (twin) return void run('save', () => Promise.reject(twin));
    }
    const ok = await run('save', async () => {
      if (!old) { if (allowDuplicate) await api.createGuest(wedding.weddingId, { ...body, answers: form.answers, allowDuplicate }); }
      else {
        await api.updateGuest(old.guestId, body);
        // A rule written on the other person must also be removed there
        const not = (ids: string[]) => ids.filter((i) => i !== old.guestId);
        for (const o of data) {
          const apart = o.incompatibleGuestIds.includes(old.guestId) && !form.apart.includes(o.guestId);
          const together = o.preferredCompanionIds.includes(old.guestId) && !form.together.includes(o.guestId);
          if (apart || together) await api.updateGuest(o.guestId, { ...(apart && { incompatibleGuestIds: not(o.incompatibleGuestIds) }), ...(together && { preferredCompanionIds: not(o.preferredCompanionIds) }) });
        }
        for (const [event, status] of Object.entries(form.answers)) if (status !== simpleAnswer(old.attendance[event]?.attendingStatus)) await api.setAnswers(event, [old.guestId], status);
      }
      await refresh();
    }, old ? 'Guest saved.' : `${form.name.trim()} was added.`);
    if (ok) close();
  };
  const remove = async () => {
    if (form?.guestId && await ask({ title: `Remove ${form.name}?`, text: 'They will be taken off the guest list for every event and lose their seat.', yes: 'Remove guest' })) {
      if (await run('remove', async () => { await api.deleteGuest(form.guestId!); await refresh(); }, 'Guest removed.')) close();
    }
  };
  const reply = (g: Guest, status: Answer) => run(`a-${g.guestId}`, async () => {
    await api.setAnswers(eventId, [g.guestId], status);
    setData(data.map((x) => (x.guestId === g.guestId ? { ...x, attendance: { ...x.attendance, [eventId]: { ...(x.attendance[eventId] ?? { vehicleMode: null, seatingNotes: null }), attendingStatus: status } } } : x)));
    await reload();
  });
  const personalLink = () => run('link', async () => {
    const mine = (await api.personalLinks(eventId)).find((l) => l.guestId === form?.guestId);
    await copyText(`${shareOrigin()}/rsvp/${mine!.rsvpToken}`);
  }, 'Link copied. Send it to this guest only.');

  return (
    <>
      <PageTitle title="Guests" hint={data.length ? `${count(data.length, 'person', 'people')} on your list.` : undefined}>
        <Button variant="secondary" onClick={() => setImporting(true)}><Upload className="h-5 w-5" aria-hidden />Add a list</Button>
        <Button onClick={add}><Plus className="h-5 w-5" aria-hidden />Add a guest</Button>
      </PageTitle>

      <SeatsBar first={eventId} />
      <ListedTwice onChanged={refresh} />
      {!!overview.untoldFamilies && data.length > 0 && (
        <div className="mb-4"><Notice tone="info" title={`Who are they? ${count(overview.untoldFamilies, 'family', 'families')} to go`} action={<Link to="about" className="inline-flex min-h-9 items-center rounded-xl bg-[#193B2D] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#10291F]">Tell us about them</Link>}>Relative, friend or VIP, and where they would like to sit.</Notice></div>
      )}

      {data.length === 0 ? (
        <Empty title="Your guest list is empty" hint={wedding.guestSource === 'list' ? 'Download our Excel file, fill in your guests, and upload it here.' : 'The easiest way is to share your QR code and let families add themselves. You can also type names here or add a whole list.'}><Button onClick={() => setImporting(true)}><Upload className="h-5 w-5" aria-hidden />Add a list</Button></Empty>
      ) : (
        <>
          <div className="mb-4 grid gap-3 sm:grid-cols-[1fr_auto_auto]">
            <Input type="search" aria-label="Search guests" placeholder="Search by name, family or phone" value={search} onChange={(e) => { setSearch(e.target.value); setShown(50); }} />
            {events.length > 1 && <Select aria-label="Event" value={eventId} onChange={(e) => setEventId(e.target.value)}>{events.map(({ event }) => <option key={event.eventId} value={event.eventId}>{event.name}</option>)}</Select>}
            {events.length > 0 && <Select aria-label="Reply" value={answer} onChange={(e) => { setAnswer(e.target.value); setShown(50); }}><option value="">Everyone</option>{Object.entries(ANSWERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>}
          </div>
          <ul className="divide-y divide-[#EFE9DB] rounded-2xl border border-[#E4DEC9] bg-white empty:hidden">
            {found.slice(0, shown).map((g) => {
              const a = simpleAnswer(g.attendance[eventId]?.attendingStatus);
              return (
                <li key={g.guestId} className="flex flex-wrap items-center gap-x-4 gap-y-2 p-3 sm:px-4">
                  <Character guest={g} size={48} />
                  <div className="min-w-0 flex-1 basis-44">
                    <p className="text-lg font-semibold">{g.name}</p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base text-[#4D5A52]">
                      {[g.familyGroupName, g.category !== 'Family' && g.category].filter(Boolean).join(', ')}
                      {g.ageCategory && g.ageCategory !== 'adult' && <Badge>{kindOf(g)}</Badge>}
                      {g.isCloseFamily && <Badge>Close family</Badge>}
                      {g.requiresAccessibleSeat && <Badge tone="info">Wheelchair seat</Badge>}
                      {seatChange.has(g.guestId) && <span title={seatChange.get(g.guestId)}><Badge tone="wait">Seat needs to change</Badge></span>}
                    </p>
                  </div>
                  {eventId && (
                    <select aria-label={`Reply from ${g.name}`} value={a} disabled={busy === `a-${g.guestId}`} onChange={(e) => reply(g, e.target.value as Answer)}
                      className={`min-h-11 cursor-pointer rounded-xl border px-3 text-base font-medium ${a === 'confirmed' ? 'border-[#CBD8C6] bg-[#E9F0E6]' : a === 'declined' ? 'border-[#E5C6C0] bg-[#F9ECEA]' : 'border-[#E3CE9E] bg-[#F8EFD9]'}`}>
                      {Object.entries(ANSWERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  )}
                  <Button size="sm" variant="ghost" aria-label={`Change ${g.name}`} onClick={() => setDraft(asForm(g))}><Pencil className="h-4 w-4" aria-hidden /><span className="max-sm:sr-only">Change</span></Button>
                </li>
              );
            })}
          </ul>
          {found.length === 0 && <p className="py-8 text-center text-base">Nobody matches. Try another name or choose “Everyone”.</p>}
          {found.length > shown && <Button variant="secondary" className="mt-4" onClick={() => setShown(shown + 100)}>Show more ({found.length - shown} left)</Button>}
        </>
      )}

      <Modal open={form !== null} onClose={close} title={form?.guestId ? 'Change guest' : 'Add a guest'}>
        {form && (
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void save(); }}>
            <Input label="Name" required maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
            <Input label="Family" list="families" maxLength={120} placeholder="For example: Sharma family" value={form.familyGroupName} onChange={(e) => set({ familyGroupName: e.target.value })} hint="People with the same family name here sit together." />
            <datalist id="families">{[...new Set(data.map((g) => g.familyGroupName).filter(Boolean))].map((f) => <option key={f} value={f!} />)}</datalist>
            <Choice label="Age" value={form.ageCategory} options={(Object.keys(AGES) as Age[]).map((value) => ({ value, label: AGES[value] }))} onChange={(ageCategory) => set({ ageCategory })} />
            <Choice label="Shown in the room as (optional)" value={form.gender} options={(['female', 'male'] as Gender[]).map((value) => ({ value, label: GENDERS[form.ageCategory][value] }))} onChange={(gender) => set({ gender })} />
            {events.map(({ event }) => <Choice key={event.eventId} label={`Coming to ${event.name}?`} value={form.answers[event.eventId]} options={Object.entries(ANSWERS).map(([value, label]) => ({ value: value as Answer, label }))} onChange={(a) => set({ answers: { ...form.answers, [event.eventId]: a } })} />)}
            <div>
              <Check label="Needs a wheelchair-friendly seat" checked={form.requiresAccessibleSeat} onChange={(e) => set({ requiresAccessibleSeat: e.target.checked })} />
              <Check label="Close family of the couple" hint="Their whole family sits near the stage." checked={form.closeFamily} onChange={(e) => set({ closeFamily: e.target.checked })} />
              <Check label="Would like a warm seat" checked={form.warm} onChange={(e) => set({ warm: e.target.checked })} />
              <Check label="Should sit near a restroom" hint="Not needed for wheelchair users: it already counts for them." checked={form.restroom} onChange={(e) => set({ restroom: e.target.checked })} />
              <Check label="Should sit near the entrance" checked={form.entrance} onChange={(e) => set({ entrance: e.target.checked })} />
              <Check label="Should sit near the stage" checked={form.stage} onChange={(e) => set({ stage: e.target.checked })} />
            </div>
            <Pick label="Would like to sit with" hint="For friends. Families already sit together." guests={data} me={form.guestId} chosen={form.together} not={form.apart} onChange={(together) => set({ together })} />
            <Pick label="Must not share a table with" guests={data} me={form.guestId} chosen={form.apart} not={form.together} apart onChange={(apart) => set({ apart })} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Who are they to the couple?" value={form.category} onChange={(e) => set({ category: e.target.value })}>{[...new Set(['Family', ...wedding.customGroupLabels, form.category])].map((c) => <option key={c} value={c}>{c === 'Family' ? 'Not said yet' : c}</option>)}</Select>
              <Input label="Phone" type="tel" maxLength={30} value={form.phone} onChange={(e) => set({ phone: e.target.value })} />
            </div>
            <Button type="submit" size="lg" className="w-full" busy={busy === 'save'}>{form.guestId ? 'Save' : 'Add guest'}</Button>
            {form.guestId && (
              <div className="flex flex-wrap justify-between gap-2">
                {eventId && <Button size="sm" variant="ghost" busy={busy === 'link'} onClick={personalLink}><Link2 className="h-4 w-4" aria-hidden />Copy a personal reply link</Button>}
                <Button size="sm" variant="danger" busy={busy === 'remove'} onClick={remove}>Remove guest</Button>
              </div>
            )}
          </form>
        )}
      </Modal>
      <AddList open={importing} wedding={wedding} events={events.map((r) => r.event)} onClose={() => setImporting(false)} onAdded={async (fromFile) => { await refresh(); if (fromFile) navigate('about'); }} />
    </>
  );
}

/** Chooses other guests by typing their names. */
function Pick({ label, hint, guests, me, chosen, not, apart = false, onChange }: { label: string; hint?: string; guests: Guest[]; me?: string; chosen: string[]; not: string[]; apart?: boolean; onChange: (ids: string[]) => void }) {
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const matches = needle ? guests.filter((g) => g.guestId !== me && !chosen.includes(g.guestId) && !not.includes(g.guestId) && `${g.name} ${g.familyGroupName ?? ''}`.toLowerCase().includes(needle)).sort((a, b) => Number(b.name.toLowerCase().includes(needle)) - Number(a.name.toLowerCase().includes(needle))).slice(0, 6) : [];
  return (
    <div>
      <Input label={label} hint={hint} type="search" placeholder="Type a name" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      {matches.length > 0 && (
        <ul className="mt-1 overflow-hidden rounded-xl border border-[#CFC7B2] bg-white">
          {matches.map((g) => <li key={g.guestId}><button type="button" className="w-full cursor-pointer px-4 py-2.5 text-left hover:bg-[#E9F0E6]" onClick={() => { onChange([...chosen, g.guestId]); setSearch(''); }}>{g.name} <span className="text-sm text-[#5C6860]">{g.familyGroupName}</span></button></li>)}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
        {chosen.map((id) => {
          const name = guests.find((g) => g.guestId === id)?.name;
          return <span key={id} className={`inline-flex items-center gap-1 rounded-full border py-1 pr-1.5 pl-3 ${apart ? 'border-[#E5C6C0] bg-[#F9ECEA]' : 'border-[#CBD8C6] bg-[#E9F0E6]'}`}>{name}<button type="button" aria-label={apart ? `Allow ${name} again` : `Not with ${name}`} className="cursor-pointer rounded-full p-1 hover:bg-white" onClick={() => onChange(chosen.filter((c) => c !== id))}><X className="h-4 w-4" /></button></span>;
        })}
      </div>
    </div>
  );
}
