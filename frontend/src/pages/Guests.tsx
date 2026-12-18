import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Link2, Pencil, Plus, Upload, X } from 'lucide-react';
import { api, type GuestInput } from '../api';
import { useWorkspace } from '../components/AppShell';
import { Badge, Button, Check, Choice, Empty, Input, Loading, Modal, Notice, PageTitle, Select, TextArea, useTalk } from '../components/ui';
import { AGES, ANSWERS, copyText, count, shareOrigin, simpleAnswer, useAction, useLoad } from '../lib';
import type { Age, Answer, Guest } from '../types';

type Form = {
  guestId?: string; name: string; familyGroupName: string; category: string; ageCategory: Age; phone: string; requiresAccessibleSeat: boolean;
  warm: boolean; shortWalk: boolean; apart: string[]; answer: Answer;
};

export default function Guests() {
  const { overview, reload } = useWorkspace();
  const { wedding, events } = overview;
  const { busy, run } = useAction();
  const { ask } = useTalk();
  const [params, setParams] = useSearchParams();
  const { data, error, reload: reloadHere, setData } = useLoad(() => api.guests(wedding.weddingId), [wedding.weddingId]);
  const [eventId, setEventId] = useState(events[0]?.event.eventId ?? '');
  const [search, setSearch] = useState('');
  const [answer, setAnswer] = useState('');
  const [shown, setShown] = useState(50);
  const [draft, setDraft] = useState<Form | null>(null);
  const [importing, setImporting] = useState(false);

  const byId = useMemo(() => new Map((data ?? []).map((g) => [g.guestId, g])), [data]);
  const asForm = (g: Guest): Form => ({
    guestId: g.guestId, name: g.name, familyGroupName: g.familyGroupName ?? '', category: g.category, ageCategory: g.ageCategory ?? 'adult', phone: g.phone ?? '',
    requiresAccessibleSeat: g.requiresAccessibleSeat, warm: g.comfortPreferences.preferSheltered, shortWalk: g.comfortPreferences.preferShortWalk,
    // The rule counts whichever of the two people it was written on, so show both
    apart: (data ?? []).filter((o) => g.incompatibleGuestIds.includes(o.guestId) || o.incompatibleGuestIds.includes(g.guestId)).map((o) => o.guestId),
    answer: simpleAnswer(g.attendance[eventId]?.attendingStatus),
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
  const add = () => setDraft({ name: '', familyGroupName: '', category: wedding.customGroupLabels[0] ?? 'Family', ageCategory: 'adult', phone: '', requiresAccessibleSeat: false, warm: false, shortWalk: false, apart: [], answer: 'confirmed' });
  const refresh = () => Promise.all([reloadHere(), reload()]);

  const save = async () => {
    if (!form) return;
    const old = form.guestId ? byId.get(form.guestId) : undefined;
    const body: GuestInput = {
      name: form.name.trim(), familyGroupName: form.familyGroupName.trim() || null, category: form.category, ageCategory: form.ageCategory, phone: form.phone.trim() || null,
      requiresAccessibleSeat: form.requiresAccessibleSeat, incompatibleGuestIds: form.apart,
      comfortPreferences: { preferNearIndoor: false, ...old?.comfortPreferences, preferSheltered: form.warm, preferShortWalk: form.shortWalk },
    };
    // Someone moved to a family typed by hand no longer belongs with the family they replied with
    if (old && body.familyGroupName !== old.familyGroupName) body.familyGroupId = data.find((g) => g.familyGroupName === body.familyGroupName && g.familyGroupId)?.familyGroupId ?? null;
    if (!old && body.familyGroupName) body.familyGroupId = data.find((g) => g.familyGroupName === body.familyGroupName && g.familyGroupId)?.familyGroupId ?? null;
    const ok = await run('save', async () => {
      if (!old) await api.createGuest(wedding.weddingId, { ...body, attendingStatus: form.answer });
      else {
        await api.updateGuest(old.guestId, body);
        // A rule written on the other person must also be removed there
        for (const other of data.filter((g) => g.incompatibleGuestIds.includes(old.guestId) && !form.apart.includes(g.guestId))) await api.updateGuest(other.guestId, { incompatibleGuestIds: other.incompatibleGuestIds.filter((i) => i !== old.guestId) });
        if (eventId && form.answer !== simpleAnswer(old.attendance[eventId]?.attendingStatus)) await api.setAnswers(eventId, [old.guestId], form.answer);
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
    void reload();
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

      {data.length === 0 ? (
        <Empty title="Your guest list is empty" hint="The easiest way is to share your QR code and let families add themselves. You can also type names here or add a whole list." />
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
                  <div className="min-w-0 flex-1 basis-52">
                    <p className="text-lg font-semibold">{g.name}</p>
                    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-base text-[#4D5A52]">
                      {[g.familyGroupName, g.category].filter(Boolean).join(', ')}
                      {g.ageCategory && g.ageCategory !== 'adult' && <Badge>{AGES[g.ageCategory]}</Badge>}
                      {g.requiresAccessibleSeat && <Badge tone="info">Wheelchair seat</Badge>}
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
            {eventId && <Choice label={`Coming to ${events.find((r) => r.event.eventId === eventId)?.event.name}?`} value={form.answer} options={Object.entries(ANSWERS).map(([value, label]) => ({ value: value as Answer, label }))} onChange={(a) => set({ answer: a })} />}
            <div>
              <Check label="Needs a wheelchair-friendly seat" checked={form.requiresAccessibleSeat} onChange={(e) => set({ requiresAccessibleSeat: e.target.checked })} />
              <Check label="Would like a warm seat" checked={form.warm} onChange={(e) => set({ warm: e.target.checked })} />
              <Check label="Should not have to walk far" checked={form.shortWalk} onChange={(e) => set({ shortWalk: e.target.checked })} />
            </div>
            <Apart guests={data} me={form.guestId} chosen={form.apart} onChange={(apart) => set({ apart })} />
            <div className="grid gap-4 sm:grid-cols-2">
              <Select label="Group" value={form.category} onChange={(e) => set({ category: e.target.value })}>{[...new Set([form.category, ...wedding.customGroupLabels, 'Family'])].map((c) => <option key={c}>{c}</option>)}</Select>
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
      <ImportList open={importing} onClose={() => setImporting(false)} onAdd={(guests, status) => run('import', async () => { await api.importGuests(wedding.weddingId, guests, status); await refresh(); }, `${count(guests.length, 'guest')} added.`)} busy={busy === 'import'} />
    </>
  );
}

function Apart({ guests, me, chosen, onChange }: { guests: Guest[]; me?: string; chosen: string[]; onChange: (ids: string[]) => void }) {
  const [search, setSearch] = useState('');
  const needle = search.trim().toLowerCase();
  const matches = needle ? guests.filter((g) => g.guestId !== me && !chosen.includes(g.guestId) && `${g.name} ${g.familyGroupName ?? ''}`.toLowerCase().includes(needle)).sort((a, b) => Number(b.name.toLowerCase().includes(needle)) - Number(a.name.toLowerCase().includes(needle))).slice(0, 6) : [];
  return (
    <div>
      <Input label="Must not share a table with" type="search" placeholder="Type a name" value={search} onChange={(e) => setSearch(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault(); }} />
      {matches.length > 0 && (
        <ul className="mt-1 overflow-hidden rounded-xl border border-[#CFC7B2] bg-white">
          {matches.map((g) => <li key={g.guestId}><button type="button" className="w-full cursor-pointer px-4 py-2.5 text-left hover:bg-[#E9F0E6]" onClick={() => { onChange([...chosen, g.guestId]); setSearch(''); }}>{g.name} <span className="text-sm text-[#5C6860]">{g.familyGroupName}</span></button></li>)}
        </ul>
      )}
      <div className="mt-2 flex flex-wrap gap-2 empty:hidden">
        {chosen.map((id) => {
          const name = guests.find((g) => g.guestId === id)?.name;
          return <span key={id} className="inline-flex items-center gap-1 rounded-full border border-[#E5C6C0] bg-[#F9ECEA] py-1 pr-1.5 pl-3">{name}<button type="button" aria-label={`Allow ${name} again`} className="cursor-pointer rounded-full p-1 hover:bg-white" onClick={() => onChange(chosen.filter((c) => c !== id))}><X className="h-4 w-4" /></button></span>;
        })}
      </div>
    </div>
  );
}

/** Reads names typed one per line, or rows copied from Excel or saved as CSV. */
export function readList(text: string): GuestInput[] {
  const rows: string[][] = [];
  let [cell, row, quoted] = ['', [] as string[], false];
  const split = text.includes('\t') ? '\t' : ',';
  for (const ch of `${text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')}\n`) {
    if (quoted) { if (ch === '"') quoted = false; else cell += ch; continue; }
    if (ch === '"' && cell.trim() === '') { quoted = true; cell = ''; } else if (ch === split) { row.push(cell.trim()); cell = ''; } else if (ch === '\n') { row.push(cell.trim()); if (row.some(Boolean)) rows.push(row); row = []; cell = ''; } else cell += ch;
  }
  let columns = ['name', 'family', 'age', 'phone'];
  const heading = rows[0]?.map((h) => h.toLowerCase()) ?? [];
  if (heading.some((h) => ['name', 'guest', 'guest name', 'full name'].includes(h))) {
    const known = ['phone', 'mobile', 'family', 'age', 'group', 'wheelchair', 'name', 'guest'];
    columns = heading.map((h) => known.find((k) => h.includes(k)) ?? '').map((k) => ({ mobile: 'phone', guest: 'name' })[k] ?? k);
    if (heading.some((h) => h.includes('family') && h.includes('name'))) columns = columns.map((c, i) => (heading[i].includes('family') ? 'family' : c));
    rows.shift();
  }
  const at = (r: string[], c: string) => r[columns.indexOf(c)]?.trim() || '';
  return rows.map((r): GuestInput => {
    const age = at(r, 'age').toLowerCase();
    const years = parseInt(age, 10);
    return {
      name: at(r, 'name').slice(0, 120), familyGroupName: at(r, 'family').slice(0, 120) || null, phone: at(r, 'phone').slice(0, 30) || null,
      ...(at(r, 'group') && { category: at(r, 'group').slice(0, 120) }), requiresAccessibleSeat: /^(y|true|1)/i.test(at(r, 'wheelchair')),
      ageCategory: /^(child|kid|baby|infant)/.test(age) || years < 13 ? 'child' : /^(senior|elder|old)/.test(age) || years >= 60 ? 'elderly' : 'adult',
    };
  }).filter((g) => g.name);
}

function ImportList({ open, onClose, onAdd, busy }: { open: boolean; onClose: () => void; onAdd: (g: GuestInput[], status: Answer) => Promise<boolean>; busy: boolean }) {
  const [text, setText] = useState('');
  const [status, setStatus] = useState<Answer>('confirmed');
  const guests = useMemo(() => readList(text), [text]);
  return (
    <Modal open={open} onClose={onClose} title="Add a list of guests" wide>
      <div className="space-y-4">
        <TextArea label="Type or paste names, one per line" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Meera Iyer, Iyer family, Senior\nArjun Iyer, Iyer family\nDiya Iyer, Iyer family, Child'} hint="After each name you can add the family, then Adult, Senior or Child, then a phone number. You can also paste straight from Excel." />
        <label className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-[#CFC7B2] bg-white px-4 py-2.5 font-medium hover:bg-[#F2ECE0]">
          <Upload className="h-4 w-4" aria-hidden />Or choose a CSV file
          <input type="file" accept=".csv,.txt,text/csv,text/plain" className="sr-only" onChange={async (e) => { const file = e.target.files?.[0]; e.target.value = ''; if (file) setText(await file.text()); }} />
        </label>
        <Choice label="Are these guests coming?" value={status} options={[{ value: 'confirmed' as Answer, label: 'Yes, they are coming' }, { value: 'expected' as Answer, label: 'Not sure yet' }]} onChange={setStatus} />
        {guests.length > 0 && <Notice tone={guests.length > 1000 ? 'bad' : 'good'}>{guests.length > 1000 ? 'Please add at most 1,000 guests at a time.' : `Found ${count(guests.length, 'guest')}: ${guests.slice(0, 4).map((g) => g.name).join(', ')}${guests.length > 4 ? '…' : ''}`}</Notice>}
        <Button size="lg" className="w-full" disabled={!guests.length || guests.length > 1000} busy={busy} onClick={async () => { if (await onAdd(guests, status)) { setText(''); onClose(); } }}>{guests.length ? `Add ${count(guests.length, 'guest')}` : 'Add guests'}</Button>
      </div>
    </Modal>
  );
}
