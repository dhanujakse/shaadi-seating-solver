import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { ArrowRightLeft, Box, Check as Tick, Footprints, History, Loader2, Map as MapIcon, Pencil, Plus, Printer, Route, TriangleAlert, Undo2, X } from 'lucide-react';
import { api, ApiError } from '../api';
import { EventTabs, useEventRow, useWorkspace } from '../components/AppShell';
import Character from '../components/Character';
import RoomMap from '../components/RoomMap';
import RoomTools from '../components/RoomTools';
import SeatingRules, { OwnRules } from '../components/SeatingRules';
import { ChangeList } from '../components/SeatsBar';
import { Badge, Button, Card, Check, Input, Loading, Modal, Notice, PageTitle, Select, useTalk } from '../components/kit';
import { ANSWERS, count, messageOf, niceMoment, simpleAnswer, useAction, useLoad } from '../lib';
import { COUPLE, familyOf, hostFamilies, kindOf, newPiece, withObjects } from '../room';
import type { EventRow, Guest, PlanResult, PlanStatus, Room, RoomObject, TemplateType } from '../types';
import { useWalks, wayToRestroom, type Focus } from '../walks';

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
  const [piece, setPiece] = useState<string | null>(null);
  const [seat, setSeat] = useState<string | null>(null);
  const [guest, setGuest] = useState<string | null>(null);
  const [moving, setMoving] = useState(false); // the next chair that is tapped is for this guest
  const [focus, setFocus] = useState<Focus | null>(null);
  const [showWay, setShowWay] = useState(false); // from the chosen guest to the nearest restroom
  const [choosingStyle, setChoosingStyle] = useState(false);
  const [showVersions, setShowVersions] = useState(false);
  const [params, setParams] = useSearchParams();
  const [rulesFor, setRulesFor] = useState<'look' | 'plan' | null>(params.has('rules') ? 'look' : null);
  const [fresh, setFresh] = useState(false);
  const [keepForAll, setKeepForAll] = useState(event.seatUnconfirmed);

  useEffect(() => { if (row.plan) setStatus(row.plan); }, [row.plan]); // a reply may have come in meanwhile

  const guests = useMemo(() => new Map((guestList ?? []).map((g) => [g.guestId, g])), [guestList]);
  const seats = useMemo(() => new Map((room?.objects ?? []).flatMap((o) => o.seats.map((s) => [s.seatId, { seat: s, table: o }] as const))), [room]);
  const hosts = useMemo(() => hostFamilies(guestList ?? []), [guestList]);
  const { walks, replay, stop } = useWalks(room, guests);
  const seatOf = useMemo(() => new Map(Object.entries(room?.assignments ?? {}).map(([s, g]) => [g, s])), [room]);
  const toRestroom = useMemo(() => { const s = guest && seatOf.get(guest); return room && s ? wayToRestroom(room, s, !!guests.get(guest)?.requiresAccessibleSeat) : null; }, [room, guest, seatOf, guests]);
  const way = showWay ? toRestroom?.path ?? null : null;

  // The chatbot links straight to the rules, or to changing the room. An empty room starts with a style instead
  const wantsRules = params.has('rules'), wantsRoom = params.has('room'), hasTables = room?.objects.some((o) => o.seats.length);
  useEffect(() => { if (wantsRules) setRulesFor('look'); }, [wantsRules]);
  useEffect(() => {
    if (!wantsRoom || hasTables === undefined) return;
    setEditing(hasTables);
    setIn3D(false);
    setParams({}, { replace: true });
  }, [wantsRoom, hasTables, setParams]);

  if (error && !guestList) return <Notice tone="bad" action={<Button size="sm" variant="secondary" onClick={again}>Try again</Button>}>{error}</Notice>;
  if (!room || !guestList || !status) return <Loading />;
  const tables = room.objects.filter((o) => o.seats.length);
  const chairs = tables.reduce((n, t) => n + t.seats.length, 0);
  const planning = step !== null;
  /** Chooses a guest to read about. `show` also brings the view to the family. */
  const pick = (id: string | null, show = false) => {
    setGuest(id);
    setSeat(null);
    setMoving(false);
    setShowWay(false);
    const who = id && guests.get(id);
    if (who && show) setFocus((f) => ({ who: new Set(guestList.filter((g) => familyOf(g) === familyOf(who) && seatOf.has(g.guestId)).map((g) => g.guestId)), n: (f?.n ?? 0) + 1 }));
  };

  const makePlan = (everyone = fresh) => run('plan', async () => {
    setStep('Getting ready');
    setEditing(false);
    try {
      await flush();
      const r = await api.makePlan(id, !everyone, undefined, setStep);
      setResult(r);
      if (r.status === 'OPTIMAL' || r.status === 'FEASIBLE') {
        remember();
        pick(null);
        await again(); // the guests too: someone may have replied since this page was opened
        say(`${count(r.assignedCount, 'guest')} now ${r.assignedCount === 1 ? 'has' : 'have'} a seat.`);
      }
      refresh();
    } finally {
      setStep(null);
    }
  });

  // With a finished list nobody is asked anything else, so this is the moment to look through the rules, once
  const firstPlan = () => (overview.wedding.guestSource === 'list' && !event.rulesCheckedAt ? setRulesFor('plan') : void makePlan());
  const closeRules = () => { setRulesFor(null); if (params.has('rules')) setParams({}, { replace: true }); };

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
      const broken = conflicts.find((c) => c.severity === 'hard');
      setGuest(guestId);
      setSeat(null);
      setMoving(false);
      if (broken) return say(`Not moved. ${broken.message}`, 'bad');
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
  const addRestroom = () => {
    const wc = newPiece('restroom', room);
    change(withObjects(room, [...room.objects, wc]));
    pick(null);
    stop();
    setIn3D(false);
    setEditing(true);
    setPiece(wc.objectId);
  };
  const standUp = (guestId: string) => {
    const next = { ...room.assignments };
    delete next[seatOf.get(guestId) ?? ''];
    change({ ...room, assignments: next });
  };
  const pickSeat = (seatId: string, objectId: string) => {
    if (editing) { setPiece(objectId); setSeat(seatId); return; }
    const there = room.assignments[seatId];
    if (guest && moving && guest !== there) void seatGuest(guest, seatId);
    else { pick(there ?? null); if (!there) setSeat(seatId); }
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
  const changes = status.changes ?? [];
  // Once people have seats, everything that is out of date is shown as one list, with one button
  const problems = changes.length ? status.problems.filter((p) => p.canAutoFix || p.code === 'CAPACITY_EXCEEDED') : status.problems;
  const done = result && (result.status === 'OPTIMAL' || result.status === 'FEASIBLE');

  return (
    <>
      <PageTitle title="Seating" hint={`${count(status.toSeat, 'guest')} to seat, ${count(chairs, 'chair')} in the room.`}>
        {status.seated > 0 && <Link to={`/app/weddings/${overview.wedding.weddingId}/events/${id}/plan`} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#CFC7B2] bg-white px-4 py-2.5 font-medium hover:bg-[#F2ECE0]"><Printer className="h-5 w-5" aria-hidden />Print or download</Link>}
        <Button variant={status.canPublish && (status.changedSincePublish || !event.publishedVersion) ? 'secondary' : 'primary'} disabled={planning || status.toSeat === 0} busy={planning} onClick={firstPlan}>{status.seated ? 'Update the seating plan' : 'Make the seating plan'}</Button>
        {status.canPublish && (status.changedSincePublish || !event.publishedVersion) && <Button variant="gold" busy={busy === 'publish'} disabled={planning || saving} onClick={publish}>{event.publishedVersion ? 'Publish the changes' : 'Publish'}</Button>}
      </PageTitle>
      <EventTabs page="seating" />

      <div className="mb-5 space-y-3" aria-live="polite">
        {planning && <Notice tone="info" title={step!}>This usually takes a few seconds. Please keep this page open.</Notice>}
        {!planning && changes.length > 0 && (
          <Notice tone="wait" title={`${count(status.changeCount ?? changes.length, 'seat needs', 'seats need')} to change`} action={!problems.some((p) => p.canAutoFix) && <Button size="sm" className="blink" onClick={() => makePlan()}>Rearrange the seats</Button>}>
            <ChangeList changes={changes} total={status.changeCount ?? changes.length} first={3} />
          </Notice>
        )}
        {!planning && (status.warnings ?? []).map((w) => <Notice key={w} tone="wait">{w}</Notice>)}
        {!planning && problems.map((p) => (
          <Notice key={p.code + p.message} tone={p.code === 'NO_GUESTS' || p.code === 'GUESTS_WITHOUT_SEAT' ? 'wait' : 'bad'}
            action={p.canAutoFix ? <Button size="sm" busy={busy === 'fix'} onClick={fixRoom}>Fix it for me</Button> : p.code === 'GUESTS_WITHOUT_SEAT' ? <Button size="sm" onClick={firstPlan}>Give {left === 1 ? 'them' : 'everyone'} a seat</Button> : undefined}>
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
            {result.stillOpen.length > 0 && <><p className="mt-2 font-semibold">Not possible without moving other people:</p><ul>{result.stillOpen.map((s) => <li key={s}>{s}</li>)}</ul><Button size="sm" variant="secondary" className="mt-2" onClick={() => makePlan(true)}>Let everyone move</Button></>}
          </Notice>
        )}
        {!planning && status.canPublish && event.publishedVersion > 0 && !status.changedSincePublish && <Notice tone="good">This plan is published. The couple can see it.</Notice>}
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <Button size="sm" variant={editing ? 'primary' : 'secondary'} disabled={planning} onClick={() => { setEditing(!editing); setIn3D(false); setPiece(null); pick(null); stop(); }}>{editing ? <><Tick className="h-4 w-4" aria-hidden />Finish changing the room</> : <><Pencil className="h-4 w-4" aria-hidden />Change the room</>}</Button>
            {!editing && <Button size="sm" variant="secondary" onClick={() => setIn3D(!in3D)}>{in3D ? <><MapIcon className="h-4 w-4" aria-hidden />See from above</> : <><Box className="h-4 w-4" aria-hidden />See in 3D</>}</Button>}
            {!editing && seatOf.size > 0 && (walks
              ? <Button size="sm" variant="secondary" onClick={stop}><X className="h-4 w-4" aria-hidden />Stop walking</Button>
              : <Button size="sm" variant="secondary" disabled={planning} onClick={() => replay(guest ? guestList.filter((g) => familyOf(g) === familyOf(guests.get(guest)!)).map((g) => g.guestId) : undefined)}><Footprints className="h-4 w-4" aria-hidden />See them arrive</Button>)}
            {!editing && !room.objects.some((o) => o.type === 'restroom') && <Button size="sm" variant="secondary" disabled={planning} onClick={addRestroom}><Plus className="h-4 w-4" aria-hidden />Mark the restroom</Button>}
            <Button size="sm" variant="ghost" disabled={!undo || planning} onClick={() => undo?.()}><Undo2 className="h-4 w-4" aria-hidden />Undo</Button>
            <Button size="sm" variant="ghost" disabled={planning} onClick={() => setShowVersions(true)}><History className="h-4 w-4" aria-hidden />Earlier versions</Button>
            <span className="ml-auto flex items-center gap-1.5 text-sm text-[#5C6860]" role="status">{saving ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Saving…</> : <><Tick className="h-4 w-4" aria-hidden />Saved</>}</span>
          </div>
          <div className={planning ? 'pointer-events-none opacity-60' : ''}>
            {in3D ? <Suspense fallback={<Loading text="Building the 3D room…" />}><Room3D room={room} guests={guests} hosts={hosts} walks={walks} focus={focus} way={way} selectedGuest={guest} onPickGuest={(g) => pick(g)} /></Suspense> : (
              <RoomMap
                room={room} guests={guests} hosts={hosts} editing={editing} choosing={moving} walks={walks} focus={focus} way={way} selectedPiece={piece} selectedSeat={seat} selectedGuest={guest}
                onPickPiece={(p) => { setPiece(p); setSeat(null); if (!p) pick(null); }} onPickSeat={pickSeat} onDropGuest={(g, s) => void seatGuest(g, s)}
                onPickGuest={(g) => { const s = seatOf.get(g); if (guest && moving && guest !== g && s) void seatGuest(guest, s); else pick(guest === g ? null : g); }}
                onMovePiece={(p, x, y) => change({ ...room, objects: room.objects.map((o) => (o.objectId === p ? { ...o, x, y } : o)) })}
              />
            )}
          </div>
          <p className="mt-2 text-sm text-[#4D5A52]">{editing ? 'Drag a piece to move it. Tap a piece or a chair to change it.' : in3D ? 'Tap a person to see why they sit there. Drag to look around. Scroll or pinch to zoom.' : 'Tap a person to see their family and why they sit there.'}</p>
          {!editing && <Legend />}
        </div>

        {editing ? (
          <RoomTools room={room} guests={guests} pieceId={piece} seatId={seat} onPick={setPiece} onChange={change} onNewStyle={() => setChoosingStyle(true)} />
        ) : (
          <div className="space-y-5">
            {guest && guests.has(guest) && (
              <PersonCard
                key={guest} eventId={id} person={guests.get(guest)!} family={guestList.filter((g) => familyOf(g) === familyOf(guests.get(guest)!))} host={hosts.has(familyOf(guests.get(guest)!))} version={saving ? -1 : room.version}
                tables={tables.map((t) => ({ id: t.objectId, label: t.label, free: t.seats.filter((s) => !room.assignments[s.seatId]).length }))} tableOf={(g) => seats.get(seatOf.get(g) ?? '')?.table}
                restroom={toRestroom?.restroom} showWay={showWay} onShowWay={setShowWay}
                canMoveOnMap={!in3D} moving={moving} disabled={planning || busy === 'move'} onMoving={setMoving} onPick={pick} onTable={seatAtTable} onStandUp={standUp}
              />
            )}
            <People
              eventId={id} all={guestList} waiting={waiting} seatOf={seatOf} selected={guest}
              tableOf={(g) => seats.get(seatOf.get(g) ?? '')?.table.label} onPick={(g) => pick(g, true)}
            />
            {seatOf.size > 0 && <RuleCheck eventId={id} version={saving || planning ? -1 : room.version} onPick={(g) => pick(g, true)} />}
            <Card>
              <h2 className="text-lg font-semibold">Your seating rules</h2>
              <p className="text-base text-[#4D5A52]">{event.rules?.length ? `${count(event.rules.length, 'rule')} of your own, on top of ours.` : 'See what we take care of, and add rules of your own.'}</p>
              <OwnRules event={event} guests={guestList} labels={overview.wedding.customGroupLabels} room={room} />
              <Button size="sm" variant="secondary" className="mt-3" onClick={() => setRulesFor('look')}>Check or change the rules</Button>
              <details className="mt-4 border-t border-[#EFE9DB] pt-3">
                <summary className="cursor-pointer text-base font-semibold">For the next plan</summary>
                <div className="mt-2">
                  <Check label="Start again from an empty room" hint="Ignores where people sit now." checked={fresh} onChange={(e) => setFresh(e.target.checked)} />
                  <Check label="Keep chairs for guests who have not replied" hint={`${status.waitingForReply} have not replied.`} checked={keepForAll} disabled={busy === 'unconfirmed'} onChange={(e) => { const yes = e.target.checked; setKeepForAll(yes); void run('unconfirmed', async () => { await api.updateEvent(id, { seatUnconfirmed: yes }); await reload(); setStatus(await api.planStatus(id)); }, yes ? 'They will get a chair in the next plan.' : 'Only guests who are coming will get a chair.').then((ok) => { if (!ok) setKeepForAll(!yes); }); }} />
                </div>
              </details>
            </Card>
          </div>
        )}
      </div>

      <SeatingRules
        open={rulesFor !== null} thenPlan={rulesFor === 'plan'} event={event} others={overview.events.map((r) => r.event).filter((e) => e.eventId !== id)} guests={guestList} labels={overview.wedding.customGroupLabels} room={room} onClose={closeRules}
        onSaved={async (plan) => { await reload(); closeRules(); if (plan) void makePlan(); else refresh(); }}
      />
      <Versions open={showVersions} eventId={id} onClose={() => setShowVersions(false)} onUse={(v) => run('restore', async () => { await flush(); adopt(await api.restoreRoom(id, v)); forget(); setResult(null); refresh(); setShowVersions(false); }, 'The earlier version is back.')} busy={busy === 'restore'} />
    </>
  );
}

const isInvited = (g: Guest, withUnconfirmed: boolean, eventId: string) => {
  const a = g.attendance[eventId]?.attendingStatus;
  return a === 'confirmed' || (withUnconfirmed && a !== 'declined');
};

const LEGEND: { name: string; guest: Parameters<typeof Character>[0]['guest'] }[] = [
  ['Senior woman', 'elderly', 'female'], ['Senior man', 'elderly', 'male'], ['Woman', 'adult', 'female'], ['Man', 'adult', 'male'], ['Girl', 'child', 'female'], ['Boy', 'child', 'male'],
  ['Wheelchair', 'adult', 'male', true], ['Close family', 'adult', 'female', false, true],
].map(([name, age, gender, wheelchair = false, host = false], i) => ({ name: name as string, guest: { guestId: `legend${i}`, ageCategory: age as Guest['ageCategory'], gender: gender as Guest['gender'], requiresAccessibleSeat: wheelchair as boolean, isCloseFamily: host as boolean } }));

function Legend() {
  return (
    <ul className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-[#36463D]">
      {LEGEND.map((l) => <li key={l.name} className="flex items-center gap-1"><Character guest={l.guest} size={34} />{l.name}</li>)}
      <li className="flex items-center gap-1.5"><span className="flex">{COUPLE.map((c) => <span key={c.clothes} className="h-3.5 w-2" style={{ background: c.clothes }} />)}</span>Same clothes colour at a table: same family</li>
      <li className="flex items-center gap-1.5"><span className="rounded bg-[#2F4F8F] px-1 text-xs font-bold text-white">WC</span>Restroom</li>
    </ul>
  );
}

/** Who this is, whether the family sits together, and why this is (or is not) a good place. */
function PersonCard({ eventId, person, family, host, version, tables, tableOf, restroom, showWay, onShowWay, canMoveOnMap, moving, disabled, onMoving, onPick, onTable, onStandUp }: {
  eventId: string; person: Guest; family: Guest[]; host: boolean; version: number; tables: { id: string; label: string; free: number }[]; tableOf: (guestId: string) => { objectId: string; label: string } | undefined;
  restroom: RoomObject | undefined; showWay: boolean; onShowWay: (show: boolean) => void;
  canMoveOnMap: boolean; moving: boolean; disabled: boolean; onMoving: (m: boolean) => void; onPick: (id: string | null) => void; onTable: (guestId: string, tableId: string) => void; onStandUp: (guestId: string) => void;
}) {
  const table = tableOf(person.guestId);
  const waiting = version < 0; // a change is still being saved, so the answer would be about the old place
  const { data, error } = useLoad(async () => (waiting ? null : api.why(eventId, person.guestId)), [eventId, person.guestId, version]);
  const places = new Map<string, number>();
  for (const g of family) { const t = tableOf(g.guestId); if (t) places.set(t.label, (places.get(t.label) ?? 0) + 1); }
  const seated = [...places.values()].reduce((n, k) => n + k, 0);
  return (
    <section aria-label={`About ${person.name}`} className="rounded-2xl border border-[#CBD8C6] bg-[#F3F7F1] p-4 max-lg:fixed max-lg:inset-x-2 max-lg:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-lg:z-30 max-lg:max-h-[38dvh] max-lg:overflow-y-auto max-lg:shadow-2xl">
      <div className={`flex items-start gap-3 ${canMoveOnMap && !disabled ? 'cursor-grab' : ''}`} data-drag draggable={canMoveOnMap && !disabled} title={canMoveOnMap ? 'Drag to a chair to move' : undefined} onDragStart={(e) => e.dataTransfer.setData('text/plain', person.guestId)}>
        <Character guest={{ ...person, isCloseFamily: host }} size={60} />
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold">{person.name}</h2>
          <p className="text-base text-[#36463D]">{kindOf(person)}, <span className="whitespace-nowrap">{table ? table.label : 'no seat yet'}</span></p>
          <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">{person.requiresAccessibleSeat && <Badge tone="info">Wheelchair</Badge>}{host && <Badge>{person.category.toLowerCase() === 'vip' ? 'VIP' : 'Close family'}</Badge>}</div>
        </div>
        <button type="button" aria-label="Close" className="cursor-pointer rounded-full p-2 hover:bg-white" onClick={() => onPick(null)}><X className="h-5 w-5" /></button>
      </div>

      {moving ? (
        <div className="mt-3"><Notice tone="info" title={`Where should ${person.name.split(' ')[0]} sit?`} action={<Button size="sm" variant="secondary" onClick={() => onMoving(false)}>Cancel</Button>}>Tap a green chair, or tap a person to change places.</Notice></div>
      ) : (
        <>
          {/* On a phone the card covers the map, so it makes space while the way is shown */}
          <div className={showWay ? 'max-lg:hidden' : ''}>
            <h3 className="mt-4 text-lg font-semibold">Why this place?</h3>
            <div aria-live="polite">
              {error ? <p className="text-base text-[#8A2F24]">{error}</p> : !data || waiting ? <p className="text-base text-[#5C6860]">Looking at the rules…</p> : (
                <>
                  <p className="text-base">{data.summary}</p>
                  <ul className="mt-2 space-y-1.5">{data.reasons.map((r) => <li key={r.rule + r.text} className="flex gap-2 text-base" data-ok={r.ok}>{r.ok ? <Tick className="mt-1 h-4 w-4 shrink-0 text-[#2F6B4F]" aria-label="Good" /> : <TriangleAlert className="mt-1 h-4 w-4 shrink-0 text-[#B3541E]" aria-label="Not ideal" />}<span>{r.text}</span></li>)}</ul>
                </>
              )}
            </div>
          </div>

          {restroom && (
            <div className="mt-4">
              <h3 className="text-lg font-semibold">Nearest restroom</h3>
              <p className="text-base">{restroom.label}{person.requiresAccessibleSeat && (restroom.wheelchairFriendly ? ', wheelchair-friendly' : '. It is not marked as wheelchair-friendly')}.</p>
              <Button size="sm" variant="secondary" className="mt-2" aria-pressed={showWay} onClick={() => onShowWay(!showWay)}><Route className="h-4 w-4" aria-hidden />{showWay ? 'Hide the way' : 'Show the way'}</Button>
            </div>
          )}

          <div className={showWay ? 'max-lg:hidden' : ''}>
            {family.length > 1 && (
              <>
                <h3 className="mt-4 text-lg font-semibold">{person.familyGroupName ?? 'Family'}</h3>
                <p className="text-base">{seated === 0 ? 'Nobody in this family has a seat yet.' : places.size === 1 ? `${seated === family.length ? `All ${seated}` : `${seated} of ${family.length}`} sit together at ${[...places.keys()][0]}.` : `They are at ${places.size} tables: ${[...places].map(([t, n]) => `${n} at ${t}`).join(', ')}.`}</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {family.map((g) => <li key={g.guestId}><button type="button" aria-pressed={g === person} title={`${g.name}, ${kindOf(g)}`} onClick={() => onPick(g.guestId)} className={`flex cursor-pointer items-center gap-1 rounded-full border bg-white py-0.5 pr-3 pl-1 text-sm ${g === person ? 'border-[#9F7B38] font-semibold' : 'border-[#DFD9C9] hover:border-[#9F7B38]'}`}><Character guest={{ ...g, isCloseFamily: host }} size={28} />{g.name.split(' ')[0]}</button></li>)}
                </ul>
              </>
            )}

            {(table || simpleAnswer(person.attendance[eventId]?.attendingStatus) !== 'declined') && (
              <div className="mt-4 space-y-3 border-t border-[#DCE5D9] pt-4">
                {canMoveOnMap && <Button size="sm" disabled={disabled} onClick={() => onMoving(true)}><ArrowRightLeft className="h-4 w-4" aria-hidden />{table ? 'Move to another chair' : 'Choose a chair'}</Button>}
                <Select label={table ? 'Move to a table' : 'Give a seat at'} value="" disabled={disabled} onChange={(e) => onTable(person.guestId, e.target.value)}>
                  <option value="">Choose a table</option>
                  {tables.filter((t) => t.free > 0 && t.id !== table?.objectId).map((t) => <option key={t.id} value={t.id}>{t.label} ({t.free} free)</option>)}
                </Select>
                {table && <Button size="sm" variant="ghost" disabled={disabled} onClick={() => onStandUp(person.guestId)}>Take off this chair</Button>}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}

/** Every hall rule, how often it is met, and the people it is not met for. */
function RuleCheck({ eventId, version, onPick }: { eventId: string; version: number; onPick: (guestId: string) => void }) {
  const { data, error } = useLoad(async () => (version < 0 ? null : api.ruleCheck(eventId)), [eventId, version]);
  const missed = (data ?? []).reduce((n, r) => n + r.missed.length, 0);
  return (
    <Card>
      <details>
        <summary className="cursor-pointer text-lg font-semibold">Check the seating rules<span className="block text-base font-normal text-[#4D5A52]" role="status">{error ?? (!data ? 'Checking…' : missed ? `${count(missed, 'thing')} could be better` : 'Every rule is met')}</span></summary>
        <ul className="mt-4 space-y-3">
          {data?.map((r) => (
            <li key={r.rule} className="flex gap-2 text-base">
              {r.missed.length ? <TriangleAlert className="mt-1 h-4 w-4 shrink-0 text-[#B3541E]" aria-label="Not fully met" /> : <Tick className="mt-1 h-4 w-4 shrink-0 text-[#2F6B4F]" aria-label="Met" />}
              <div>
                <strong>{r.met} of {r.total}</strong> {r.text}
                {r.missed.length > 0 && <div className="mt-1 flex flex-wrap gap-1.5">{r.missed.slice(0, 12).map((m) => <button key={m.guestId} type="button" title={m.text} onClick={() => onPick(m.guestId)} className="cursor-pointer rounded-full border border-[#E3CE9E] bg-[#F8EFD9] px-2.5 py-0.5 text-sm hover:border-[#9F7B38]">{m.name}, {m.table}</button>)}{r.missed.length > 12 && <span className="text-sm">and {r.missed.length - 12} more</span>}</div>}
              </div>
            </li>
          ))}
        </ul>
        {missed > 0 && <p className="mt-4 text-sm text-[#4D5A52]">Tap a name to see the reason and move the person. Or choose “Start again from an empty room” below and update the plan.</p>}
      </details>
    </Card>
  );
}

function People({ eventId, all, waiting, seatOf, selected, tableOf, onPick }: {
  eventId: string; all: Guest[]; waiting: Guest[]; seatOf: Map<string, string>; selected: string | null; tableOf: (guestId: string) => string | undefined; onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  const answer = (g: Guest) => simpleAnswer(g.attendance[eventId]?.attendingStatus);
  /** Where the guest sits or, without a chair, the reason if it is their answer. */
  const place = (g: Guest) => (seatOf.has(g.guestId) ? tableOf(g.guestId) : answer(g) !== 'confirmed' && ANSWERS[answer(g)]);
  const needle = search.trim().toLowerCase();
  const list = needle ? all.filter((g) => `${g.name} ${g.familyGroupName ?? ''}`.toLowerCase().includes(needle)) : waiting;
  return (
    <Card>
      <Input type="search" label="Find a guest or a family" placeholder="Type a name" value={search} onChange={(e) => setSearch(e.target.value)} />
      <h2 className="mt-4 text-xl font-semibold">{needle ? count(list.length, 'match', 'matches') : waiting.length ? `${count(waiting.length, 'guest')} without a seat` : 'Everyone has a seat'}</h2>
      <ul className="mt-2 max-h-96 space-y-1 overflow-y-auto">
        {list.slice(0, 80).map((g) => (
          <li key={g.guestId}>
            <button type="button" draggable onDragStart={(e) => e.dataTransfer.setData('text/plain', g.guestId)} onClick={() => onPick(g.guestId)} className={`flex w-full cursor-pointer items-center gap-2 rounded-xl px-2 py-1.5 text-left hover:bg-[#E9F0E6] ${selected === g.guestId ? 'bg-[#E9F0E6]' : ''}`}>
              <Character guest={g} size={38} />
              <span><span className="block text-base font-medium">{g.name}</span>
              <span className="text-sm text-[#5C6860]">{[g.familyGroupName, place(g)].filter(Boolean).join(', ')}</span></span>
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
