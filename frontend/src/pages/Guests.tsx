import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Check as Tick, MessageCircle, Pencil, Plus, Upload, X } from 'lucide-react';
import { api, ApiError, type Answers, type GuestInput } from '../api';
import AddList from '../components/AddList';
import { useWorkspace } from '../components/AppShell';
import { Badge, Button, Check, Choice, Empty, Input, Loading, Modal, Notice, PageTitle, Select, useTalk } from '../components/kit';
import Character from '../components/Character';
import { HowMuch } from '../components/Importance';
import ListedTwice from '../components/ListedTwice';
import SeatsBar from '../components/SeatsBar';
import { AGES, ANSWERS, GENDERS, count, niceDate, niceDays, niceTime, shareOrigin, simpleAnswer, useAction, useLoad } from '../lib';
import { kindOf, uid } from '../room';
import type { Age, Answer, CustomConstraint, Gender, Guest, Importance, Room } from '../types';

function formatWhatsAppNumber(raw: string): string | null {
  const digits = raw.replace(/\D/g, '').replace(/^00/, '');
  if (!digits) return null;
  if (/^[6-9]\d{9}$/.test(digits)) return `91${digits}`;
  if (/^0\d{10}$/.test(digits)) return `91${digits.slice(1)}`;
  if (digits.length >= 10 && digits.length <= 15) return digits;
  return null;
}

type Form = {
  guestId?: string; name: string; familyGroupName: string; category: string; ageCategory: Age; gender: Gender | null; closeFamily: boolean; phone: string; requiresAccessibleSeat: boolean;
  warm: boolean; restroom: boolean; entrance: boolean; stage: boolean; quiet: boolean; importance: Record<string, Importance>; apart: string[]; together: string[]; answers: Answers;
  preferFamilyGroup: boolean; familyMembers: string[]; customConstraints: CustomConstraint[];
};

export default function Guests() {
  const { overview, reload } = useWorkspace();
  const { wedding, events, venues } = overview;
  const { busy, run } = useAction();
  const { ask } = useTalk();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { data, error, reload: reloadHere, setData } = useLoad(() => api.guests(wedding.weddingId), [wedding.weddingId]);
  const { data: inviteData } = useLoad(() => api.invitation(wedding.weddingId), [wedding.weddingId]);
  const [eventId, setEventId] = useState(events[0]?.event.eventId ?? '');
  const [search, setSearch] = useState('');
  const [answer, setAnswer] = useState('');
  const [shown, setShown] = useState(50);
  const [draft, setDraft] = useState<Form | null>(null);
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [showCustomInput, setShowCustomInput] = useState(false);
  const [customDraft, setCustomDraft] = useState('');
  const [editingConstraintId, setEditingConstraintId] = useState<string | null>(null);
  const [editingConstraintText, setEditingConstraintText] = useState('');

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

  const emptyForm = (): Form => ({
    name: '', familyGroupName: '', category: 'Family', ageCategory: 'adult', gender: null, closeFamily: false, phone: '',
    requiresAccessibleSeat: false, warm: false, restroom: false, entrance: false, stage: false, quiet: false, importance: {}, apart: [], together: [],
    answers: Object.fromEntries(events.map(({ event }) => [event.eventId, 'confirmed'])),
    preferFamilyGroup: false, familyMembers: [], customConstraints: [],
  });
  const byId = useMemo(() => new Map((data ?? []).map((g) => [g.guestId, g])), [data]);
  const asForm = (g: Guest): Form => ({
    guestId: g.guestId, name: g.name, familyGroupName: g.familyGroupName ?? '', category: g.category, ageCategory: g.ageCategory ?? 'adult', gender: g.gender, closeFamily: g.isCloseFamily, phone: g.phone ?? '',
    requiresAccessibleSeat: g.requiresAccessibleSeat, warm: g.comfortPreferences.preferSheltered, restroom: !!g.comfortPreferences.preferNearRestroom,
    entrance: !!g.comfortPreferences.preferNearEntrance || (g.comfortPreferences.preferShortWalk && g.ageCategory !== 'elderly'), stage: !!g.comfortPreferences.preferNearStage, quiet: !!g.comfortPreferences.preferQuiet,
    // What was said on the other person's card about the two of them counts as well
    importance: { ...Object.fromEntries((data ?? []).flatMap((o) => ['with', 'apart'].flatMap((w) => (o.importance?.[`${w}:${g.guestId}`] ? [[`${w}:${o.guestId}`, o.importance[`${w}:${g.guestId}`]]] : [])))), ...g.importance },
    // The rule counts whichever of the two people it was written on, so show both
    apart: (data ?? []).filter((o) => g.incompatibleGuestIds.includes(o.guestId) || o.incompatibleGuestIds.includes(g.guestId)).map((o) => o.guestId),
    together: (data ?? []).filter((o) => g.preferredCompanionIds.includes(o.guestId) || o.preferredCompanionIds.includes(g.guestId)).map((o) => o.guestId),
    answers: Object.fromEntries(events.map(({ event }) => [event.eventId, simpleAnswer(g.attendance[event.eventId]?.attendingStatus)])),
    preferFamilyGroup: Boolean(g.familyGroupId),
    familyMembers: g.familyGroupId ? (data ?? []).filter((o) => o.guestId !== g.guestId && o.familyGroupId === g.familyGroupId).map((o) => o.guestId) : [],
    customConstraints: g.customConstraints ?? [],
  });
  const linked = byId.get(params.get('guest') ?? '');
  const form = draft ?? (linked ? asForm(linked) : null);
  const close = () => { setDraft(null); setSavedNotice(null); setShowCustomInput(false); setCustomDraft(''); setEditingConstraintId(null); if (params.has('guest')) setParams({}, { replace: true }); };
  const set = (changes: Partial<Form>) => form && (setSavedNotice(null), setDraft({ ...form, ...changes }));

  const matter = (key: string, about: string, unset?: string) => form && (
    <HowMuch about={about} unset={unset} value={form.importance[key]} onChange={(v) => { const { [key]: _, ...rest } = form.importance; set({ importance: v ? { ...rest, [key]: v } : rest }); }} />
  );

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
    // Family grouping is strictly explicit: never infer familyGroupId from shared familyGroupName
    let nextGroupId: string | null = null;
    if (form.preferFamilyGroup && form.familyMembers.length > 0) {
      if (old?.familyGroupId) nextGroupId = old.familyGroupId;
      else {
        const memberGroup = form.familyMembers.map((mid) => byId.get(mid)?.familyGroupId).find(Boolean);
        nextGroupId = memberGroup ?? `fg_${uid()}`;
      }
    }
    const body: GuestInput = {
      name: form.name.trim(), familyGroupId: nextGroupId, familyGroupName: form.familyGroupName.trim() || null, category: form.category, ageCategory: form.ageCategory, gender: form.gender, isCloseFamily: form.closeFamily, phone: form.phone.trim() || null,
      requiresAccessibleSeat: form.requiresAccessibleSeat, incompatibleGuestIds: form.apart, preferredCompanionIds: form.together, customConstraints: form.customConstraints,
      comfortPreferences: { preferNearIndoor: false, ...old?.comfortPreferences, preferSheltered: form.warm, preferShortWalk: form.ageCategory === 'elderly' && !!old?.comfortPreferences.preferShortWalk, preferNearRestroom: form.restroom, preferNearEntrance: form.entrance, preferNearStage: form.stage, preferQuiet: form.quiet },
      importance: form.importance,
    };
    let allowDuplicate = false;
    let created: Guest | null = null;
    if (!old) {
      const res = await api.createGuest(wedding.weddingId, { ...body, answers: form.answers }).then((g) => ({ g, err: null as unknown }), (err: unknown) => ({ g: null, err }));
      if (res.err instanceof ApiError && res.err.code === 'DUPLICATE') {
        if (!(await ask({ title: 'Is this somebody else?', text: `${res.err.message} Add another person with the same name?`, yes: 'Yes, add them' }))) return;
        allowDuplicate = true;
      } else if (res.err) {
        return void run('save', () => Promise.reject(res.err));
      } else {
        created = res.g;
      }
    }
    const ok = await run('save', async () => {
      if (!old) {
        if (allowDuplicate) {
          created = await api.createGuest(wedding.weddingId, { ...body, answers: form.answers, allowDuplicate });
        }
        if (created && nextGroupId && form.familyMembers.length > 0) {
          for (const mid of form.familyMembers) {
            await api.updateGuest(mid, { familyGroupId: nextGroupId });
          }
        }
      } else {
        await api.updateGuest(old.guestId, body);
        // Sync explicit family group membership cleanly when organiser changed selection
        if (nextGroupId) {
          for (const mid of form.familyMembers) {
            if (byId.get(mid)?.familyGroupId !== nextGroupId) {
              await api.updateGuest(mid, { familyGroupId: nextGroupId });
            }
          }
          if (old.familyGroupId) {
            for (const o of data) {
              if (o.guestId !== old.guestId && o.familyGroupId === old.familyGroupId && !form.familyMembers.includes(o.guestId)) {
                await api.updateGuest(o.guestId, { familyGroupId: null });
              }
            }
          }
        }
        // A rule written on the other person must also be removed there
        const not = (ids: string[]) => ids.filter((i) => i !== old.guestId);
        for (const o of data) {
          const apart = o.incompatibleGuestIds.includes(old.guestId) && !form.apart.includes(o.guestId);
          const together = o.preferredCompanionIds.includes(old.guestId) && !form.together.includes(o.guestId);
          const about = [`with:${old.guestId}`, `apart:${old.guestId}`];
          const said = about.some((k) => o.importance?.[k]); // how much it matters is kept on this card from now on
          if (apart || together || said) await api.updateGuest(o.guestId, { ...(apart && { incompatibleGuestIds: not(o.incompatibleGuestIds) }), ...(together && { preferredCompanionIds: not(o.preferredCompanionIds) }), ...(said && { importance: Object.fromEntries(Object.entries(o.importance ?? {}).filter(([k]) => !about.includes(k))) }) });
        }
        for (const [event, status] of Object.entries(form.answers)) if (status !== simpleAnswer(old.attendance[event]?.attendingStatus)) await api.setAnswers(event, [old.guestId], status);
      }
      await refresh();
    }, old ? 'Guest saved.' : `${form.name.trim()} was added.`);
    if (ok) {
      if (!old && created) {
        setDraft(asForm(created));
        setSavedNotice(`${created.name} is saved. You can now send their WhatsApp invitation below.`);
      } else {
        close();
      }
    }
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

  const savedGuestObj = form?.guestId ? byId.get(form.guestId) : undefined;
  const effectivePhone = (form?.guestId ? (savedGuestObj?.phone ?? form.phone) : form?.phone) ?? '';
  const phoneUnsaved = Boolean(form?.guestId && form.phone.trim() !== (savedGuestObj?.phone ?? ''));
  const waNumber = formatWhatsAppNumber(effectivePhone);
  const invitedEvents = events
    .filter(({ event }) => !form || form.answers[event.eventId] !== 'declined')
    .map(({ event }) => {
      const venue = venues.find((v) => v.venueId === event.venueId);
      return `${event.name} on ${niceDate(event.date)} at ${niceTime(event.startTime)}${venue ? ` (${venue.name}${venue.address ? `, ${venue.address}` : ''})` : ''}`;
    });
  const waEventLabel = invitedEvents.length === 1
    ? invitedEvents[0]
    : events.length > 0
      ? `${wedding.coupleOrFamilyNames || wedding.name} celebrations (${niceDays(wedding.startDate, wedding.endDate)})`
      : wedding.coupleOrFamilyNames || wedding.name;
  const waDetails = [
    invitedEvents.length > 1 ? `Events:\n${invitedEvents.map((line) => `• ${line}`).join('\n')}` : '',
    wedding.inviteMessage ? wedding.inviteMessage.trim() : '',
    inviteData?.open ? `RSVP / Event details: ${shareOrigin()}/invite/${inviteData.token}` : '',
  ].filter(Boolean).join('\n\n');
  const waMessage = form
    ? `Hello ${form.name.trim() || 'there'},\n\nYou are warmly invited to celebrate with us at ${waEventLabel}.\n\nWe look forward to having you with us!${waDetails ? `\n\n${waDetails}` : ''}`
    : '';
  const waUrl = waNumber ? `https://wa.me/${waNumber}?text=${encodeURIComponent(waMessage)}` : null;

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
                      {g.familyGroupId && <Badge tone="good">{g.partyId ? 'QR family group' : 'Grouped together'}</Badge>}
                      {g.ageCategory && g.ageCategory !== 'adult' && <Badge>{kindOf(g)}</Badge>}
                      {g.isCloseFamily && <Badge>Close family</Badge>}
                      {g.requiresAccessibleSeat && <Badge tone="info">Wheelchair seat</Badge>}
                      {(g.customConstraints ?? []).map((cc) => <Badge key={cc.constraintId} tone={cc.resolved || cc.action ? 'good' : 'wait'}>{cc.text}</Badge>)}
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
            {savedNotice && <Notice tone="good">{savedNotice}</Notice>}
            <Input label="Name" required maxLength={120} value={form.name} onChange={(e) => set({ name: e.target.value })} />
            <Input label="Family label (optional)" list="families" maxLength={120} placeholder="For example: Sharma family" value={form.familyGroupName} onChange={(e) => set({ familyGroupName: e.target.value })} hint="Label only. Guests sharing a family name are never automatically seated together unless grouped below." />
            <datalist id="families">{[...new Set(data.map((g) => g.familyGroupName).filter(Boolean))].map((f) => <option key={f} value={f!} />)}</datalist>
            <div className="rounded-xl border border-[#E4DEC9] bg-[#FBF8F1] p-3">
              <Check
                label="Prefer to sit together with selected family members"
                hint="Explicitly select the people who should sit together as one group."
                checked={form.preferFamilyGroup}
                onChange={(e) => set({ preferFamilyGroup: e.target.checked, familyMembers: e.target.checked ? form.familyMembers : [] })}
              />
              {form.preferFamilyGroup && (
                <div className="mt-2">
                  <Pick
                    label="Select family members to group together"
                    hint="Only these explicitly selected people will be treated as a group."
                    guests={data}
                    me={form.guestId}
                    chosen={form.familyMembers}
                    not={form.apart}
                    onChange={(familyMembers) => set({ familyMembers })}
                  />
                  {form.familyMembers.length > 0 && <div className="mt-2 flex items-center gap-2 text-sm">How important is it? {matter('family', 'sitting with the family')}</div>}
                </div>
              )}
            </div>
            <Choice label="Age" value={form.ageCategory} options={(Object.keys(AGES) as Age[]).map((value) => ({ value, label: AGES[value] }))} onChange={(ageCategory) => set({ ageCategory })} />
            <Choice label="Shown in the room as (optional)" value={form.gender} options={(['female', 'male'] as Gender[]).map((value) => ({ value, label: GENDERS[form.ageCategory][value] }))} onChange={(gender) => set({ gender })} />
            {events.map(({ event }) => <Choice key={event.eventId} label={`Coming to ${event.name}?`} value={form.answers[event.eventId]} options={Object.entries(ANSWERS).map(([value, label]) => ({ value: value as Answer, label }))} onChange={(a) => set({ answers: { ...form.answers, [event.eventId]: a } })} />)}
            <div>
              <Check label="Needs a wheelchair-friendly seat" checked={form.requiresAccessibleSeat} onChange={(e) => set({ requiresAccessibleSeat: e.target.checked })} />
              <Check label="Close family of the couple" hint="Their whole family sits near the stage." checked={form.closeFamily} onChange={(e) => set({ closeFamily: e.target.checked })} />
              {([
                ['warm', 'warm', 'Would like a warm seat'], ['restroom', 'nearRestroom', 'Should sit near a restroom', 'Not needed for wheelchair users: it already counts for them.'],
                ['entrance', 'nearEntrance', 'Should sit near the entrance'], ['stage', 'nearStage', 'Should sit near the stage'], ['quiet', 'quiet', 'Would like a quiet table', 'Away from the stage, the doors and the food.'],
              ] as const).map(([field, key, label, hint]) => (
                <div key={key} className="flex flex-wrap items-center justify-between gap-x-3">
                  <Check label={label} hint={hint} checked={form[field]} onChange={(e) => set({ [field]: e.target.checked })} />
                  {form[field] && matter(key, label)}
                </div>
              ))}
              <Check
                label="Something else"
                hint="A table they should sit at or stay away from, or a note for yourself."
                checked={showCustomInput || form.customConstraints.length > 0}
                onChange={(e) => setShowCustomInput(e.target.checked)}
              />
            </div>
            {(showCustomInput || form.customConstraints.length > 0) && (
              <div className="space-y-3 rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] p-3.5">
                <TableWish events={events.map((r) => r.event)} onAdd={(c) => set({ customConstraints: [...form.customConstraints, c] })} />
                <div className="flex flex-wrap items-end gap-2">
                  <div className="min-w-48 flex-1">
                    <Input
                      label="A note for yourself"
                      hint="The planner cannot follow words. It shows you the note each time."
                      placeholder="For example: brings a nurse"
                      maxLength={200}
                      value={customDraft}
                      onChange={(e) => setCustomDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          const txt = customDraft.trim();
                          if (txt.length >= 2) {
                            set({ customConstraints: [...form.customConstraints, { constraintId: `cc_${uid()}`, text: txt, resolved: false }] });
                            setCustomDraft('');
                          }
                        }
                      }}
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={customDraft.trim().length < 2}
                    onClick={() => {
                      const txt = customDraft.trim();
                      if (txt.length < 2) return;
                      set({ customConstraints: [...form.customConstraints, { constraintId: `cc_${uid()}`, text: txt, resolved: false }] });
                      setCustomDraft('');
                    }}
                  >
                    <Plus className="h-4 w-4" aria-hidden />Add
                  </Button>
                </div>
                {form.customConstraints.length > 0 && (
                  <ul className="space-y-2">
                    {form.customConstraints.map((cc) => (
                      <li key={cc.constraintId} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#E4DEC9] bg-white px-3 py-2 text-sm">
                        {editingConstraintId === cc.constraintId ? (
                          <div className="flex w-full items-center gap-2">
                            <input
                              type="text"
                              maxLength={200}
                              value={editingConstraintText}
                              onChange={(e) => setEditingConstraintText(e.target.value)}
                              className="min-h-9 flex-1 rounded-lg border border-[#CFC7B2] px-2.5 text-sm"
                            />
                            <Button
                              size="sm"
                              onClick={() => {
                                const nextTxt = editingConstraintText.trim();
                                if (nextTxt.length >= 2) {
                                  set({
                                    customConstraints: form.customConstraints.map((item) =>
                                      item.constraintId === cc.constraintId ? { ...item, text: nextTxt, resolved: false } : item,
                                    ),
                                  });
                                }
                                setEditingConstraintId(null);
                              }}
                            >
                              Save
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditingConstraintId(null)}>Cancel</Button>
                          </div>
                        ) : (
                          <>
                            <span className="min-w-0 flex-1">
                              <span className="font-medium text-[#10291F]">{cc.text}</span>
                              {cc.action ? <span className="ml-2"><HowMuch about={cc.text} value={cc.importance ?? ''} onChange={(v) => set({ customConstraints: form.customConstraints.map((x) => (x.constraintId === cc.constraintId ? { ...x, importance: v ?? null } : x)) })} /></span> : <span className="ml-2 text-xs text-[#8A4B16]">(only a note)</span>}
                            </span>
                            <div className="flex items-center gap-1">
                              {!cc.action && <button
                                type="button"
                                aria-label={`Edit constraint: ${cc.text}`}
                                className="cursor-pointer rounded p-1 text-[#4D5A52] hover:bg-[#F2ECE0]"
                                onClick={() => { setEditingConstraintId(cc.constraintId); setEditingConstraintText(cc.text); }}
                              >
                                <Pencil className="h-3.5 w-3.5" />
                              </button>}
                              <button
                                type="button"
                                aria-label={`Remove constraint: ${cc.text}`}
                                className="cursor-pointer rounded p-1 text-[#7D2E28] hover:bg-[#F9ECEA]"
                                onClick={() => set({ customConstraints: form.customConstraints.filter((item) => item.constraintId !== cc.constraintId) })}
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            <Pick label="Would like to sit with" hint="For friends, or relatives who are not grouped above." guests={data} me={form.guestId} chosen={form.together} not={form.apart} onChange={(together) => set({ together })} matter={(id, name) => matter(`with:${id}`, `sitting with ${name}`)} />
            <Pick label="Must not share a table with" guests={data} me={form.guestId} chosen={form.apart} not={form.together} apart onChange={(apart) => set({ apart })} matter={(id, name) => matter(`apart:${id}`, `staying away from ${name}`, 'Must')} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Who are they to the couple?" value={form.category} onChange={(e) => set({ category: e.target.value })}>{[...new Set(['Family', ...wedding.customGroupLabels, form.category])].map((c) => <option key={c} value={c}>{c === 'Family' ? 'Not said yet' : c}</option>)}</Select>
              <Input label="Phone" type="tel" placeholder="+91 98765 43210" maxLength={30} value={form.phone} onChange={(e) => set({ phone: e.target.value })} hint="Include country code for WhatsApp invitations." />
            </div>
            <Button type="submit" size="lg" className="w-full" busy={busy === 'save'}>{form.guestId ? 'Save' : 'Add guest'}</Button>
            {form.guestId && (
              <div className="space-y-3 border-t border-[#EFE9DB] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {waUrl && !phoneUnsaved ? (
                    <a
                      href={waUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#1C7C45] px-4 py-2 text-sm font-semibold text-white hover:bg-[#166539]"
                    >
                      <MessageCircle className="h-4 w-4" aria-hidden />
                      Send Invitation via WhatsApp
                    </a>
                  ) : (
                    <div className="flex-1 text-sm text-[#5C6860]">
                      <Button size="sm" variant="secondary" disabled>
                        <MessageCircle className="h-4 w-4" aria-hidden />
                        Send Invitation via WhatsApp
                      </Button>
                      <span className="mt-1 block text-xs">
                        {phoneUnsaved
                          ? 'Save changes above to use the updated phone number for WhatsApp.'
                          : 'Add a phone number with country code above and save to enable WhatsApp invitation.'}
                      </span>
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    {savedNotice && <Button size="sm" variant="secondary" onClick={close}>Done</Button>}
                    <Button size="sm" variant="danger" busy={busy === 'remove'} onClick={remove}>Remove guest</Button>
                  </div>
                </div>
              </div>
            )}
          </form>
        )}
      </Modal>
      <AddList open={importing} wedding={wedding} events={events.map((r) => r.event)} onClose={() => setImporting(false)} onAdded={async (fromFile) => { await refresh(); if (fromFile) navigate('about'); }} />
    </>
  );
}

/** Asks for one table, or to stay away from it. Tables belong to the room of one event, so they are looked up when needed. */
function TableWish({ events, onAdd }: { events: { eventId: string; name: string }[]; onAdd: (c: CustomConstraint) => void }) {
  const { data } = useLoad(() => Promise.all(events.map((e) => api.room(e.eventId).catch((): Room | null => null))), [events.map((e) => e.eventId).join()]);
  const [action, setAction] = useState<'sit_at_table' | 'avoid_table'>('sit_at_table');
  const [table, setTable] = useState('');
  const rooms = events.map((e, i) => ({ ...e, tables: (data?.[i]?.objects ?? []).filter((o) => o.seats.length) })).filter((e) => e.tables.length);
  if (!rooms.length) return null;
  const [eventId, tableId] = table.split('|');
  const room = rooms.find((r) => r.eventId === eventId);
  const label = room?.tables.find((t) => t.objectId === tableId)?.label;
  return (
    <div className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]">
      <Select label="A table" value={action} onChange={(e) => setAction(e.target.value as typeof action)}><option value="sit_at_table">They should sit at</option><option value="avoid_table">They should not sit at</option></Select>
      <Select label="Which one?" value={table} onChange={(e) => setTable(e.target.value)}>
        <option value="">Choose</option>
        {rooms.map((r) => <optgroup key={r.eventId} label={r.name}>{r.tables.map((t) => <option key={t.objectId} value={`${r.eventId}|${t.objectId}`}>{t.label}</option>)}</optgroup>)}
      </Select>
      <Button size="sm" variant="secondary" disabled={!label} onClick={() => { onAdd({ constraintId: `cc_${uid()}`, text: `${action === 'sit_at_table' ? 'Sit at' : 'Not at'} ${label}${events.length > 1 ? ` (${room!.name})` : ''}`, resolved: false, action, targetId: tableId, eventId }); setTable(''); }}><Plus className="h-4 w-4" aria-hidden />Add</Button>
    </div>
  );
}

function Highlight({ text, query }: { text: string; query: string }) {
  const q = query.trim();
  if (!q) return <>{text}</>;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'ig'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === q.toLowerCase() ? (
          <mark key={i} className="rounded bg-[#F3D98F] px-0.5 text-[#10291F]">
            {part}
          </mark>
        ) : (
          part
        ),
      )}
    </>
  );
}

/** Chooses other guests by typing their names, with highlighted matches, family details, and removable tags. */
function Pick({ label, hint, guests, me, chosen, not, apart = false, onChange, matter }: { label: string; hint?: string; guests: Guest[]; me?: string; chosen: string[]; not: string[]; apart?: boolean; onChange: (ids: string[]) => void; matter?: (id: string, name: string) => React.ReactNode }) {
  const [search, setSearch] = useState('');
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const needle = search.trim().toLowerCase();
  const matches = needle
    ? guests
        .filter((g) => g.guestId !== me && !chosen.includes(g.guestId) && !not.includes(g.guestId) && `${g.name} ${g.familyGroupName ?? ''} ${g.category ?? ''}`.toLowerCase().includes(needle))
        .sort((a, b) => Number(b.name.toLowerCase().startsWith(needle)) - Number(a.name.toLowerCase().startsWith(needle)) || Number(b.name.toLowerCase().includes(needle)) - Number(a.name.toLowerCase().includes(needle)))
        .slice(0, 8)
    : [];

  const selectGuest = (g: Guest) => {
    if (chosen.includes(g.guestId)) return;
    onChange([...chosen, g.guestId]);
    setJustAdded(g.name);
    setSearch('');
  };

  return (
    <div>
      <Input
        label={label}
        hint={hint}
        type="search"
        placeholder="Type a guest name to search"
        value={search}
        onChange={(e) => { setSearch(e.target.value); setJustAdded(null); }}
        onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }}
      />
      {justAdded && (
        <p role="status" className="mt-1.5 flex items-center gap-1.5 text-sm font-medium text-[#1C7C45]">
          <Tick className="h-4 w-4" aria-hidden />
          Added {justAdded}
        </p>
      )}
      {needle && matches.length === 0 && (
        <p className="mt-1.5 rounded-xl border border-dashed border-[#DFD9C9] bg-[#FBF8F1] px-3 py-2 text-sm text-[#5C6860]">
          No matching guest found for “{search.trim()}”.
        </p>
      )}
      {matches.length > 0 && (
        <ul className="mt-1.5 max-h-56 divide-y divide-[#F2ECE0] overflow-y-auto rounded-xl border border-[#CFC7B2] bg-white shadow-sm">
          {matches.map((g) => {
            const meta = [g.familyGroupName, g.category !== 'Family' ? g.category : null, g.ageCategory && g.ageCategory !== 'adult' ? AGES[g.ageCategory] : null].filter(Boolean).join(' · ');
            return (
              <li key={g.guestId}>
                <button
                  type="button"
                  className="flex w-full cursor-pointer items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-[#E9F0E6]"
                  onClick={() => selectGuest(g)}
                >
                  <span>
                    <span className="block font-medium text-[#10291F]">
                      <Highlight text={g.name} query={search} />
                    </span>
                    {meta && (
                      <span className="block text-xs text-[#5C6860]">
                        <Highlight text={meta} query={search} />
                      </span>
                    )}
                  </span>
                  <span className="text-xs font-semibold text-[#193B2D]">+ Select</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {chosen.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {chosen.map((id) => {
            const g = guests.find((item) => item.guestId === id);
            const name = g?.name ?? 'Guest';
            const family = g?.familyGroupName;
            return (
              <span
                key={id}
                className={`inline-flex items-center gap-1.5 rounded-full border py-1 pr-1.5 pl-3 text-sm font-medium ${
                  apart ? 'border-[#E5C6C0] bg-[#F9ECEA] text-[#7D2E28]' : 'border-[#CBD8C6] bg-[#E9F0E6] text-[#10291F]'
                }`}
              >
                <span>
                  {name}
                  {family && <span className="ml-1 text-xs font-normal opacity-75">({family})</span>}
                </span>
                {matter?.(id, name)}
                <button
                  type="button"
                  aria-label={apart ? `Allow ${name} again` : `Remove ${name}`}
                  className="cursor-pointer rounded-full p-1 hover:bg-white"
                  onClick={() => onChange(chosen.filter((c) => c !== id))}
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
}
