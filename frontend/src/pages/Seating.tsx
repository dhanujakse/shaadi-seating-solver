import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Box, Check as Tick, History, Loader2, Map as MapIcon, Pencil, Printer, Undo2 } from 'lucide-react';
import { api, ApiError } from '../api';
import { EventTabs, useEventRow, useWorkspace } from '../components/AppShell';
import RoomMap from '../components/RoomMap';
import RoomTools from '../components/RoomTools';
import { Badge, Button, Card, Check, Input, Loading, Modal, Notice, PageTitle, Select, useTalk } from '../components/ui';
import { ANSWERS, count, messageOf, niceMoment, simpleAnswer, useAction, useLoad } from '../lib';
import type { EventRow, Guest, Level, PlanResult, PlanStatus, Priorities, Room, TemplateType } from '../types';

const Room3D = lazy(() => import('../components/Room3D'));

const STYLES: { value: TemplateType; name: string; text: string; image: string }[] = [
  { value: 'round_table', name: 'Round tables', text: 'Best for families and dinner', image: 'ref-4' },
  { value: 'long_table', name: 'Long tables', text: 'Good for a sadhya or a banquet', image: 'ref-3' },
  { value: 'two_block', name: 'Rows with an aisle', text: 'Classic for a ceremony', image: 'ref-8' },
  { value: 'semi_circular', name: 'Curved rows', text: 'Everyone faces the mandap', image: 'ref-2' },
  { value: 'u_shape', name: 'U shape', text: 'Long tables around the stage', image: 'ref-7' },
  { value: 'lounge', name: 'Sofas', text: 'Relaxed, for smaller evenings', image: 'ref-5' },
  { value: 'mixed', name: 'A mix', text: 'Round and long tables together', image: 'ref-6' },
];

export default function Seating() {
  const row = useEventRow();
  const { overview } = useWorkspace();
  if (!row) return <Navigate to={`/app/weddings/${overview.wedding.weddingId}/events`} replace />;
  return <EventSeating key={row.event.eventId} row={row} />;
}

/** Keeps the room on screen and on the server the same: every change is saved by itself. */
function useRoom(eventId: string, onSaved: () => void) {
  const { say } = useTalk();
  const [room, setRoom] = useState<Room | null>(null);
  const [saving, setSaving] = useState(false);
  const [past, setPast] = useState<Room[]>([]);
  const latest = useRef<Room | null>(null);
  const version = useRef(0);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef<Promise<void> | null>(null);

  const adopt = useCallback((r: Room) => {
    latest.current = r;
    version.current = r.version;
    setRoom(r);
  }, []);

  /** Sends what has not been saved yet, and waits until it has arrived. */
  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    if (!running.current && !dirty.current) return Promise.resolve();
    running.current ??= (async () => {
      try {
        while (dirty.current) {
          dirty.current = false;
          const { objects, assignments } = latest.current!;
          const saved = await api.saveRoom(eventId, { objects, assignments, baseVersion: version.current });
          version.current = saved.version;
          if (!dirty.current) adopt(saved);
        }
        onSaved();
      } catch (err) {
        say(messageOf(err), 'bad');
        if (err instanceof ApiError && err.status > 0 && err.status < 500) {
          dirty.current = false; // the server refused this change, so show what it has
          setPast([]);
          adopt(await api.room(eventId));
        } else {
          dirty.current = true;
          timer.current = setTimeout(() => void flush().catch(() => {}), 5000); // offline: keep the change and try again
        }
        throw err;
      } finally {
        running.current = null;
        setSaving(dirty.current);
      }
    })();
    return running.current;
  }, [adopt, eventId, onSaved, say]);

  const change = useCallback((next: Room, remember = true) => {
    const before = latest.current;
    if (remember && before) setPast((p) => [...p.slice(-29), before]);
    latest.current = next;
    dirty.current = true;
    setSaving(true);
    setRoom(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush().catch(() => {}), 500);
  }, [flush]);

  const undo = useCallback(() => {
    setPast((p) => p.slice(0, -1));
    const last = past[past.length - 1];
    if (last) change({ ...latest.current!, objects: last.objects, assignments: last.assignments }, false);
  }, [past, change]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (dirty.current) void flush().catch(() => {});
    };
  }, [flush]);

  return { room, adopt, change, undo: past.length ? undo : null, forget: () => setPast([]), remember: () => latest.current && setPast((p) => [...p.slice(-29), latest.current!]), flush, saving };
}

function EventSeating({ row }: { row: EventRow }) {
  const { overview, reload } = useWorkspace();
  const { event } = row;
  const id = event.eventId;
  const { say, ask } = useTalk();
  const { busy, run } = useAction();
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const [result, setResult] = useState<PlanResult | null>(null);
  const refresh = useCallback(() => { void api.planStatus(id).then(setStatus).catch(() => {}); void reload(); }, [id, reload]);
  const { room, adopt, change, undo, forget, remember, flush, saving } = useRoom(id, refresh);
  const { data: guestList, error, reload: again } = useLoad(async () => {
    const [r, g, s] = await Promise.all([api.room(id), api.guests(overview.wedding.weddingId), api.planStatus(id)]);
    adopt(r);
    setStatus(s);
    return g;
  }, [id]);

  const [step, setStep] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [in3D, setIn3D] = useState(false);
  const [animate, setAnimate] = useState(false);
  const [piece, setPiece] = useState<string | null>(null);
  const [seat, setSeat] = useState<string | null>(null);
  const [guest, setGuest] = useState<string | null>(null);
  const [choosingStyle, setChoosingStyle] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [priorities, setPriorities] = useState<Priorities>({ familyTogether: 'normal', warmSeats: 'normal', shortWalk: 'normal', keepSeats: 'normal' });
  const [fresh, setFresh] = useState(false);
  const [keepForAll, setKeepForAll] = useState(event.seatUnconfirmed);

  const guests = useMemo(() => new Map((guestList ?? []).map((g) => [g.guestId, g])), [guestList]);
  const seats = useMemo(() => new Map((room?.objects ?? []).flatMap((o) => o.seats.map((s) => [s.seatId, { seat: s, table: o }] as const))), [room]);
  const seatOf = useMemo(() => new Map(Object.entries(room?.assignments ?? {}).map(([s, g]) => [g, s])), [room]);

  if (error && !guestList) return <Notice tone="bad" action={<Button size="sm" variant="secondary" onClick={again}>Try again</Button>}>{error}</Notice>;
  if (!room || !guestList || !status) return <Loading />;
  const tables = room.objects.filter((o) => o.seats.length);
  const chairs = tables.reduce((n, t) => n + t.seats.length, 0);
  const planning = step !== null;

  const makePlan = () => run('plan', async () => {
    setStep('Getting ready');
    setEditing(false);
    try {
      await flush();
      const r = await api.makePlan(id, !fresh, priorities, setStep);
      setResult(r);
      if (r.status === 'OPTIMAL' || r.status === 'FEASIBLE') {
        remember();
        setAnimate(true);
        adopt(await api.room(id));
        say(`${count(r.assignedCount, 'guest')} now ${r.assignedCount === 1 ? 'has' : 'have'} a seat.`);
      }
      refresh();
    } finally {
      setStep(null);
    }
  });

  const fixRoom = () => run('fix', async () => { await flush(); remember(); adopt(await api.fixRoom(id)); setResult(null); refresh(); }, 'Added what was missing. Now make the seating plan.');

  /** Sits a guest on a chair. If someone is already there, the two guests change places. */
  const seatGuest = async (guestId: string, seatId: string) => {
    if (planning || seatOf.get(guestId) === seatId) return;
    const who = guests.get(guestId);
    const other = room.assignments[seatId];
    const old = seatOf.get(guestId);
    const next = { ...room.assignments, [seatId]: guestId };
    if (old) { if (other) next[old] = other; else delete next[old]; }
    await run('move', async () => {
      const checks = await Promise.all([guestId, ...(old && other ? [other] : [])].map((g) => api.checkMove(id, g, next)));
      const conflicts = checks.flatMap((c) => c.conflicts);
      const stop = conflicts.find((c) => c.severity === 'hard');
      setGuest(guestId);
      setSeat(null);
      if (stop) return say(`Not moved. ${stop.message}`, 'bad');
      setAnimate(false);
      change({ ...room, assignments: next });
      const note = conflicts[0]?.message;
      const table = seats.get(seatId)?.table.label;
      say(note ? `Moved. Please note: ${note}` : other && old ? `${who?.name} and ${guests.get(other)?.name} changed places.` : `${who?.name} now sits at ${table}.${other ? ` ${guests.get(other)?.name} needs a new seat.` : ''}`);
    });
  };
  const seatAtTable = (guestId: string, tableId: string) => {
    const table = tables.find((t) => t.objectId === tableId);
    const who = guests.get(guestId);
    const free = table?.seats.filter((s) => !room.assignments[s.seatId] && (!s.reservedForGuestId || s.reservedForGuestId === guestId)) ?? [];
    const best = free.find((s) => s.isAccessible === !!who?.requiresAccessibleSeat) ?? free[0];
    if (best) void seatGuest(guestId, best.seatId);
  };
  const standUp = (guestId: string) => {
    const next = { ...room.assignments };
    delete next[seatOf.get(guestId) ?? ''];
    change({ ...room, assignments: next });
  };
  const pickSeat = (seatId: string, objectId: string) => {
    if (editing) { setPiece(objectId); setSeat(seatId); return; }
    const there = room.assignments[seatId];
    if (guest && guest !== there) void seatGuest(guest, seatId);
    else { setSeat(seatId); setGuest(there ?? null); }
  };
  const publish = async () => {
    if (await ask({ title: 'Publish this seating plan?', text: 'The couple will be able to see it. You can still make changes later and publish again.', yes: 'Publish' }))
      await run('publish', async () => { await flush(); await api.publish(id); refresh(); }, 'Published. The couple can see it now.');
  };

  if (!tables.length && !editing || choosingStyle) {
    return (
      <>
        <PageTitle title="Seating" hint={`Set up the room for ${event.name}.`}>{choosingStyle && <Button variant="secondary" onClick={() => setChoosingStyle(false)}>Go back</Button>}</PageTitle>
        {!choosingStyle && <EventTabs page="seating" />}
        <StylePicker
          people={Math.max(status.toSeat, event.expectedAttendance)} busy={busy === 'style'}
          onEmpty={choosingStyle ? undefined : () => setEditing(true)}
          onUse={async (style, people, perTable) => {
            if (tables.length && !(await ask({ title: 'Replace the whole room?', text: 'The tables and the seating plan for this event will be replaced. You can go back with “Earlier versions”.', yes: 'Replace room' }))) return;
            await run('style', async () => { await flush(); adopt(await api.applyTemplate(id, style, people, perTable)); forget(); setResult(null); setChoosingStyle(false); setEditing(false); refresh(); }, 'Your room is ready.');
          }}
        />
      </>
    );
  }

  const left = status.toSeat - Math.min(status.seated, status.toSeat);
  const waiting = guestList.filter((g) => !seatOf.has(g.guestId) && isInvited(g, event.seatUnconfirmed, id));
  const done = result && (result.status === 'OPTIMAL' || result.status === 'FEASIBLE');

  return (
    <>
      <PageTitle title="Seating" hint={`${count(status.toSeat, 'guest')} to seat, ${count(chairs, 'chair')} in the room.`}>
        {status.seated > 0 && <Link to={`/app/weddings/${overview.wedding.weddingId}/events/${id}/plan`} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#CFC7B2] bg-white px-4 py-2.5 font-medium hover:bg-[#F2ECE0]"><Printer className="h-5 w-5" aria-hidden />Print or download</Link>}
        <Button variant={status.canPublish && (status.changedSincePublish || !event.publishedVersion) ? 'secondary' : 'primary'} disabled={planning || status.toSeat === 0} busy={planning} onClick={makePlan}>{status.seated ? 'Update the seating plan' : 'Make the seating plan'}</Button>
        {status.canPublish && (status.changedSincePublish || !event.publishedVersion) && <Button variant="gold" busy={busy === 'publish'} disabled={planning || saving} onClick={publish}>{event.publishedVersion ? 'Publish the changes' : 'Publish'}</Button>}
      </PageTitle>
      <EventTabs page="seating" />

      <div className="mb-5 space-y-3" aria-live="polite">
        {planning && <Notice tone="info" title={step!}>This usually takes a few seconds. Please keep this page open.</Notice>}
        {!planning && status.problems.map((p) => (
          <Notice key={p.code + p.message} tone={p.code === 'NO_GUESTS' || p.code === 'GUESTS_WITHOUT_SEAT' ? 'wait' : 'bad'}
            action={p.canAutoFix ? <Button size="sm" busy={busy === 'fix'} onClick={fixRoom}>Fix it for me</Button> : p.code === 'GUESTS_WITHOUT_SEAT' ? <Button size="sm" onClick={makePlan}>Give {left === 1 ? 'them' : 'everyone'} a seat</Button> : undefined}>
            {p.message}{p.guests.length > 0 && p.guests.length <= 8 && <span className="block text-sm">{p.guests.join(', ')}</span>}
          </Notice>
        ))}
        {!planning && result && !done && result.problems.filter((p) => !status.problems.some((s) => s.code === p.code)).map((p) => (
          <Notice key={p.code} tone="bad" title="A plan could not be made" action={p.canAutoFix ? <Button size="sm" busy={busy === 'fix'} onClick={fixRoom}>Fix it for me</Button> : undefined}>{p.message}{p.guests.length > 0 && <span className="block text-sm">{p.guests.slice(0, 8).join(', ')}{p.guests.length > 8 ? '…' : ''}</span>}</Notice>
        ))}
        {!planning && result && done && (
          <Notice tone="good" title={result.status === 'OPTIMAL' ? 'This is the best possible plan for your guests.' : 'Every rule is met. This is the best plan we found in the time allowed.'}>
            <details className="mt-1">
              <summary className="cursor-pointer underline underline-offset-4">See how it went{result.movedGuests.length > 0 ? `, and who moved (${result.movedGuests.length})` : ''}</summary>
              <ul className="mt-2 list-disc space-y-1 pl-5">{result.explanations.map((e) => <li key={e}>{e}</li>)}</ul>
              {result.movedGuests.length > 0 && <ul className="mt-3 space-y-1">{result.movedGuests.map((m) => <li key={m.guestId}><strong>{m.name}</strong> moved from {m.fromTable} to {m.toTable}</li>)}</ul>}
            </details>
          </Notice>
        )}
        {!planning && status.canPublish && event.publishedVersion > 0 && !status.changedSincePublish && <Notice tone="good">This plan is published. The couple can see it.</Notice>}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant={editing ? 'primary' : 'secondary'} disabled={planning} onClick={() => { setEditing(!editing); setIn3D(false); setPiece(null); setSeat(null); setGuest(null); }}>{editing ? <><Tick className="h-4 w-4" aria-hidden />Finish changing the room</> : <><Pencil className="h-4 w-4" aria-hidden />Change the room</>}</Button>
            {!editing && <Button size="sm" variant="secondary" onClick={() => setIn3D(!in3D)}>{in3D ? <><MapIcon className="h-4 w-4" aria-hidden />See from above</> : <><Box className="h-4 w-4" aria-hidden />See in 3D</>}</Button>}
            <Button size="sm" variant="ghost" disabled={!undo || planning} onClick={() => undo?.()}><Undo2 className="h-4 w-4" aria-hidden />Undo</Button>
            <Button size="sm" variant="ghost" disabled={planning} onClick={() => setShowVersions(true)}><History className="h-4 w-4" aria-hidden />Earlier versions</Button>
            <span className="ml-auto flex items-center gap-1.5 text-sm text-[#5C6860]" role="status">{saving ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Saving…</> : <><Tick className="h-4 w-4" aria-hidden />Saved</>}</span>
          </div>
          <div className={planning ? 'pointer-events-none opacity-60' : ''}>
            {in3D ? <Suspense fallback={<Loading text="Building the 3D room…" />}><Room3D room={room} guests={guests} /></Suspense> : (
              <RoomMap
                room={room} guests={guests} editing={editing} animate={animate} selectedPiece={piece} selectedSeat={seat} selectedGuest={guest}
                onPickPiece={(p) => { setPiece(p); setSeat(null); if (!p) setGuest(null); }} onPickSeat={pickSeat} onDropGuest={(g, s) => void seatGuest(g, s)}
                onPickGuest={(g) => { const s = seatOf.get(g); if (guest && guest !== g && s) void seatGuest(guest, s); else { setGuest(guest === g ? null : g); setSeat(null); } }}
                onMovePiece={(p, x, y) => change({ ...room, objects: room.objects.map((o) => (o.objectId === p ? { ...o, x, y } : o)) })}
              />
            )}
          </div>
          <p className="mt-2 text-sm text-[#4D5A52]">{editing ? 'Drag a piece to move it. Tap a piece or a chair to change it.' : in3D ? 'Drag to look around. Scroll or pinch to zoom.' : 'Same colour means same family. ♿︎ marks a wheelchair-friendly chair. Tap a guest, then tap a chair to move them.'}</p>
        </div>

        {editing ? (
          <RoomTools room={room} guests={guests} pieceId={piece} seatId={seat} onPick={setPiece} onChange={change} onNewStyle={() => setChoosingStyle(true)} />
        ) : (
          <div className="space-y-5">
            <People
              eventId={id} all={guestList} waiting={waiting} seatOf={seatOf} selected={guest} tables={tables.map((t) => ({ id: t.objectId, label: t.label, free: t.seats.filter((s) => !room.assignments[s.seatId]).length, guests: t.seats.flatMap((s) => guests.get(room.assignments[s.seatId]) ?? []) }))}
              tableOf={(g) => seats.get(seatOf.get(g) ?? '')?.table.label} disabled={planning || busy === 'move'} onPick={setGuest} onTable={seatAtTable} onStandUp={standUp}
            />
            <Card>
              <details>
                <summary className="cursor-pointer text-lg font-semibold">What matters most?</summary>
                <div className="mt-4 space-y-4">
                  {([['familyTogether', 'Families sit together'], ['warmSeats', 'Warm seats for seniors'], ['shortWalk', 'Short walk for seniors'], ['keepSeats', 'People keep the seat they have']] as const).map(([key, label]) => (
                    <Select key={key} label={label} value={priorities[key]} onChange={(e) => setPriorities({ ...priorities, [key]: e.target.value as Level })}><option value="high">Very important</option><option value="normal">Important</option><option value="low">Nice to have</option><option value="off">Does not matter</option></Select>
                  ))}
                  <Check label="Start again from an empty room" hint="Ignores where people sit now." checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
                  <Check label="Keep chairs for guests who have not replied" hint={`${status.waitingForReply} have not replied.`} checked={keepForAll} disabled={busy === 'unconfirmed'} onChange={(e) => { const yes = e.target.checked; setKeepForAll(yes); void run('unconfirmed', async () => { await api.updateEvent(id, { seatUnconfirmed: yes }); await reload(); setStatus(await api.planStatus(id)); }, yes ? 'They will get a chair in the next plan.' : 'Only guests who are coming will get a chair.').then((ok) => { if (!ok) setKeepForAll(!yes); }); }} />
                  <p className="text-sm text-[#4D5A52]">These are always respected: one chair each, wheelchair-friendly chairs, reserved chairs, and people who must not share a table.</p>
                </div>
              </details>
            </Card>
          </div>
        )}
      </div>

      <Versions open={showVersions} eventId={id} onClose={() => setShowVersions(false)} onUse={(v) => run('restore', async () => { await flush(); adopt(await api.restoreRoom(id, v)); forget(); setResult(null); refresh(); setShowVersions(false); }, 'The earlier version is back.')} busy={busy === 'restore'} />
    </>
  );
}

const isInvited = (g: Guest, withUnconfirmed: boolean, eventId: string) => {
  const a = g.attendance[eventId]?.attendingStatus;
  return a === 'confirmed' || (withUnconfirmed && a !== 'declined');
};

function People({ eventId, all, waiting, seatOf, selected, tables, tableOf, disabled, onPick, onTable, onStandUp }: {
  eventId: string; all: Guest[]; waiting: Guest[]; seatOf: Map<string, string>; selected: string | null; tables: { id: string; label: string; free: number; guests: Guest[] }[]; disabled: boolean;
  tableOf: (guestId: string) => string | undefined; onPick: (id: string | null) => void; onTable: (guestId: string, tableId: string) => void; onStandUp: (guestId: string) => void;
}) {
  const [search, setSearch] = useState('');
  const person = all.find((g) => g.guestId === selected);
  const answer = (g: Guest) => simpleAnswer(g.attendance[eventId]?.attendingStatus);
  /** Where the guest sits or, without a chair, the reason if it is their answer. */
  const place = (g: Guest) => (seatOf.has(g.guestId) ? tableOf(g.guestId) : answer(g) !== 'confirmed' && ANSWERS[answer(g)]);
  const table = person && tables.find((t) => t.guests.includes(person));
  const needle = search.trim().toLowerCase();
  const list = needle ? all.filter((g) => `${g.name} ${g.familyGroupName ?? ''}`.toLowerCase().includes(needle)) : waiting;
  return (
    <Card>
      {person && (
        <div className="mb-5 rounded-xl bg-[#E9F0E6] p-4">
          <p className="text-xl font-semibold">{person.name}</p>
          <p className="text-base text-[#36463D]">{[person.familyGroupName, table ? `at ${table.label}` : place(person) || 'No seat yet'].filter(Boolean).join(', ')}</p>
          {person.requiresAccessibleSeat && <p className="mt-1"><Badge tone="info">Needs a wheelchair-friendly chair</Badge></p>}
          {table && table.guests.length > 1 && <p className="mt-2 text-base">Sitting with {table.guests.filter((g) => g !== person).map((g) => g.name).join(', ')}.</p>}
          <div className="mt-3 space-y-3">
            {(table || answer(person) !== 'declined') && <Select label={table ? 'Move to' : 'Give a seat at'} value="" disabled={disabled} onChange={(e) => onTable(person.guestId, e.target.value)}>
              <option value="">Choose a table</option>
              {tables.filter((t) => t.free > 0 && t !== table).map((t) => <option key={t.id} value={t.id}>{t.label} ({t.free} free)</option>)}
            </Select>}
            <div className="flex flex-wrap gap-2">
              {table && <Button size="sm" variant="secondary" disabled={disabled} onClick={() => onStandUp(person.guestId)}>Take off this chair</Button>}
              <Button size="sm" variant="ghost" onClick={() => onPick(null)}>Done</Button>
            </div>
          </div>
        </div>
      )}
      <Input type="search" label="Find a guest" placeholder="Type a name" value={search} onChange={(e) => setSearch(e.target.value)} />
      <h2 className="mt-4 text-xl font-semibold">{needle ? count(list.length, 'match', 'matches') : waiting.length ? `${count(waiting.length, 'guest')} without a seat` : 'Everyone has a seat'}</h2>
      <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto">
        {list.slice(0, 80).map((g) => (
          <li key={g.guestId}>
            <button type="button" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', g.guestId)} onClick={() => onPick(g.guestId)} className={`w-full cursor-pointer rounded-xl px-3 py-2 text-left hover:bg-[#E9F0E6] ${selected === g.guestId ? 'bg-[#E9F0E6]' : ''}`}>
              <span className="block text-base font-medium">{g.name}</span>
              <span className="text-sm text-[#5C6860]">{[g.familyGroupName, place(g)].filter(Boolean).join(', ')}</span>
            </button>
          </li>
        ))}
      </ul>
      {list.length > 80 && <p className="mt-2 text-sm text-[#5C6860]">And {list.length - 80} more. Type a name to find someone.</p>}
    </Card>
  );
}

function StylePicker({ people, busy, onUse, onEmpty }: { people: number; busy: boolean; onUse: (style: TemplateType, people: number, perTable: number) => void; onEmpty?: () => void }) {
  const [style, setStyle] = useState<TemplateType>('round_table');
  const [guests, setGuests] = useState(String(Math.min(1200, Math.max(10, Math.ceil(people * 1.05)))));
  const [perTable, setPerTable] = useState(10);
  const rows = style === 'two_block' || style === 'semi_circular' || style === 'lounge';
  return (
    <form onSubmit={(e) => { e.preventDefault(); onUse(style, Number(guests), perTable); }}>
      <fieldset>
        <legend className="mb-3 text-2xl font-semibold">Choose a style</legend>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {STYLES.map((s) => (
            <label key={s.value} className={`cursor-pointer overflow-hidden rounded-2xl border-2 bg-white has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#9F7B38] ${style === s.value ? 'border-[#193B2D]' : 'border-transparent hover:border-[#CFC7B2]'}`}>
              <input type="radio" name="style" className="sr-only" checked={style === s.value} onChange={() => setStyle(s.value)} />
              <img src={`/assets/seating/${s.image}.webp`} alt="" loading="lazy" className="aspect-4/3 w-full object-cover" />
              <span className="block p-3"><span className="flex items-center gap-1.5 text-lg font-semibold">{style === s.value && <Tick className="h-5 w-5" aria-hidden />}{s.name}</span><span className="text-sm text-[#4D5A52]">{s.text}</span></span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="mt-6 grid max-w-xl gap-4 sm:grid-cols-2">
        <Input label="How many chairs do you need?" type="number" min={1} max={1200} required value={guests} onChange={(e) => setGuests(e.target.value)} hint="We suggest a few spare chairs." />
        {!rows && <Select label="Chairs at each table" value={perTable} onChange={(e) => setPerTable(Number(e.target.value))}>{[4, 6, 8, 10, 12, 14].map((n) => <option key={n}>{n}</option>)}</Select>}
      </div>
      <div className="mt-6 flex flex-wrap gap-3">
        <Button type="submit" size="lg" busy={busy}>Set up this room</Button>
        {onEmpty && <Button size="lg" variant="ghost" onClick={onEmpty}>I want to place every table myself</Button>}
      </div>
    </form>
  );
}

function Versions({ open, eventId, onClose, onUse, busy }: { open: boolean; eventId: string; onClose: () => void; onUse: (id: string) => void; busy: boolean }) {
  const { data, error } = useLoad(async () => (open ? api.roomVersions(eventId) : null), [open, eventId]);
  return (
    <Modal open={open} onClose={onClose} title="Earlier versions">
      <p className="mb-3 text-base text-[#4D5A52]">We keep a copy each time you make a plan or a new room.</p>
      {error && <Notice tone="bad">{error}</Notice>}
      {!data && !error && <Loading />}
      {data?.length === 0 && <p className="text-base">There are no earlier versions yet.</p>}
      <ul className="divide-y divide-[#EFE9DB]">
        {data?.map((v) => (
          <li key={v.versionId} className="flex items-center justify-between gap-3 py-3">
            <span><span className="block text-base font-semibold">{v.note}</span><span className="text-sm text-[#5C6860]">{niceMoment(v.createdAt)}, {v.seated} seated, {count(v.seats, 'chair')}</span></span>
            <Button size="sm" variant="secondary" disabled={busy} onClick={() => onUse(v.versionId)}>Use this</Button>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
