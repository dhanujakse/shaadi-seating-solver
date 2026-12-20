import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, ArrowRightLeft, Box, Check as Tick, Eye, Footprints, History, Loader2, Map as MapIcon, Pencil, Plus, Printer, Redo2, RotateCcw, Route, Trash2, TriangleAlert, Undo2, X } from 'lucide-react';
import { api, ApiError } from '../api';
import { EventTabs, useEventRow, useWorkspace } from '../components/AppShell';
import Character from '../components/Character';
import PlanReport from '../components/PlanReport';
import Requirements from '../components/Requirements';
import RoomMap from '../components/RoomMap';
import RoomTools from '../components/RoomTools';
import SeatingRules, { OwnRules } from '../components/SeatingRules';
import { ChangeList } from '../components/SeatsBar';
import WheelchairPlacementModal from '../components/WheelchairPlacementModal';
import { Badge, Button, Card, Check, Input, Loading, Modal, Notice, PageTitle, Select, WheelchairIcon, useTalk } from '../components/kit';
import { ANSWERS, count, messageOf, niceMoment, simpleAnswer, useAction, useLoad } from '../lib';
import { COUPLE, PIECES, familyOf, hostFamilies, kindOf, newPiece, withObjects } from '../room';
import type { EventRow, Guest, PlanResult, PlanStatus, Room, RoomObject, Seat, TemplateType } from '../types';
import { useWalks, wayToRestroom, type Focus } from '../walks';

const Room3D = lazy(() => import('../components/Room3D'));

type StyleInfo = {
  value: TemplateType;
  name: string;
  text: string;
  image: string;
  description: string;
  pattern: string;
  suitableFor: string;
  tradeoffs: string;
  hasPerTable: boolean;
};

const STYLES: StyleInfo[] = [
  {
    value: 'round_table',
    name: 'Round Table Arrangement',
    text: 'Best for families and dinner',
    image: 'ref-4',
    description: 'Guests are seated around circular tables so everyone at each table can see and talk with one another comfortably.',
    pattern: 'Circular tables spaced in balanced grid rows with wide walkways facing the stage.',
    suitableFor: 'Wedding receptions, family gatherings, and dinner events.',
    tradeoffs: 'Advantage: encourages natural family conversation. Consideration: uses slightly more floor space per guest.',
    hasPerTable: true,
  },
  {
    value: 'long_table',
    name: 'Long Table Arrangement',
    text: 'Good for a sadhya or a banquet',
    image: 'ref-3',
    description: 'Rectangular banquet tables with guests seated along both long sides in clean dining lines.',
    pattern: 'Parallel banquet lines creating clear aisles for serving and guest movement.',
    suitableFor: 'Traditional feasts, community dining, and large banquet halls.',
    tradeoffs: 'Advantage: maximizes guest capacity in narrow halls. Consideration: conversation is mainly with adjacent neighbours.',
    hasPerTable: true,
  },
  {
    value: 'two_block',
    name: 'Two-Block Aisle Seating',
    text: 'Classic for a ceremony',
    image: 'ref-8',
    description: 'Two symmetrical blocks of front-facing chairs divided by a central processional aisle.',
    pattern: 'Straight theatre-style rows angled toward the mandap or focal stage with a central walkway.',
    suitableFor: 'Wedding ceremonies, vows, blessings, and stage rituals.',
    tradeoffs: 'Advantage: clear sightlines and processional entry. Consideration: designed for ceremony viewing rather than table dining.',
    hasPerTable: false,
  },
  {
    value: 'semi_circular',
    name: 'Semi-Circular Lawn Arcs',
    text: 'Everyone faces the mandap',
    image: 'ref-2',
    description: 'Curved concentric arcs of chairs wrapping gracefully around a central focal area.',
    pattern: 'Semi-circular seat arcs grouped into family-sized blocks all turned inward.',
    suitableFor: 'Outdoor ceremonies, engagements, and intimate garden celebrations.',
    tradeoffs: 'Advantage: warm, inclusive sightlines from every seat. Consideration: needs wider curved depth in the venue.',
    hasPerTable: false,
  },
  {
    value: 'u_shape',
    name: 'U-Shaped Arrangement',
    text: 'Tables around an open floor',
    image: 'ref-7',
    description: 'Banquet tables arranged in a three-sided U formation, leaving a wide central open space.',
    pattern: 'Left wing, right wing, and connecting centre tables surrounding an open middle court.',
    suitableFor: 'Smaller gatherings, performances, sangeet evenings, and interactive ceremonies.',
    tradeoffs: 'Advantage: keeps the centre open for rituals or dance. Consideration: accommodates fewer guests than full grids.',
    hasPerTable: true,
  },
  {
    value: 'lounge',
    name: 'Sofa Lounge Clusters',
    text: 'Relaxed, for smaller evenings',
    image: 'ref-5',
    description: 'Comfortable sofa groupings around low coffee tables for casual mingling and relaxed seating.',
    pattern: 'Three-sofa clusters arranged in social pockets with generous walking space.',
    suitableFor: 'Mehendi, haldi, welcome cocktails, and informal family evenings.',
    tradeoffs: 'Advantage: relaxed and welcoming atmosphere. Consideration: lower total guest capacity per square foot.',
    hasPerTable: false,
  },
  {
    value: 'mixed',
    name: 'Mixed Heritage Layout',
    text: 'Round and long tables together',
    image: 'ref-6',
    description: 'Combines circular family tables with rectangular banquet tables in one coordinated hall layout.',
    pattern: 'Alternating round conversation tables and long dining tables across covered and open zones.',
    suitableFor: 'Multi-generational receptions and hybrid indoor-outdoor venues.',
    tradeoffs: 'Advantage: balances intimate family tables and high-capacity dining. Consideration: varied table footprints.',
    hasPerTable: true,
  },
];

export default function Seating() {
  const row = useEventRow();
  const { overview } = useWorkspace();
  if (!row) return <Navigate to={`/app/weddings/${overview.wedding.weddingId}/events`} replace />;
  return <EventSeating key={row.event.eventId} row={row} />;
}

const BASELINE_KEY = (eventId: string) => `vivah_seating_baseline_${eventId}`;

function readBaseline(eventId: string): Room | null {
  try {
    const raw = sessionStorage.getItem(BASELINE_KEY(eventId));
    return raw ? (JSON.parse(raw) as Room) : null;
  } catch {
    return null;
  }
}

function writeBaseline(eventId: string, room: Room | null) {
  try {
    if (room) sessionStorage.setItem(BASELINE_KEY(eventId), JSON.stringify(room));
    else sessionStorage.removeItem(BASELINE_KEY(eventId));
  } catch { /* ignore storage quota errors */ }
}

/** Keeps the room on screen and on the server in sync, with full Undo / Redo / Undo All history. */
function useRoom(eventId: string, onSaved: () => void) {
  const { say } = useTalk();
  const [room, setRoom] = useState<Room | null>(null);
  const [saving, setSaving] = useState(false);
  const [hasPending, setHasPending] = useState(false);
  const [past, setPast] = useState<Room[]>([]);
  const [future, setFuture] = useState<Room[]>([]);
  const [baseline, setBaseline] = useState<Room | null>(() => readBaseline(eventId));
  const pastRef = useRef<Room[]>([]);
  const futureRef = useRef<Room[]>([]);
  const latest = useRef<Room | null>(null);
  const version = useRef(0);
  const dirty = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef<Promise<void> | null>(null);

  const syncHistory = (nextPast: Room[], nextFuture: Room[]) => {
    pastRef.current = nextPast;
    futureRef.current = nextFuture;
    setPast(nextPast);
    setFuture(nextFuture);
  };

  const adopt = useCallback((r: Room, asBaseline = false) => {
    latest.current = r;
    version.current = r.version;
    setRoom(r);
    if (asBaseline) {
      setBaseline(r);
      writeBaseline(eventId, r);
      syncHistory([], []);
    } else if (!readBaseline(eventId) && r.objects.some((o) => o.seats.length > 0)) {
      setBaseline((prev) => {
        if (prev) return prev;
        writeBaseline(eventId, r);
        return r;
      });
    }
  }, [eventId]);

  /** Sends what has not been saved yet, and waits until it has arrived. */
  const flush = useCallback((): Promise<void> => {
    clearTimeout(timer.current);
    if (!running.current && !dirty.current) return Promise.resolve();
    running.current ??= (async () => {
      try {
        while (dirty.current) {
          dirty.current = false;
          setHasPending(false);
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
          setHasPending(false);
          syncHistory([], []);
          adopt(await api.room(eventId));
        } else {
          dirty.current = true;
          setHasPending(true);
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

  const scheduleSave = useCallback((next: Room) => {
    latest.current = next;
    dirty.current = true;
    setHasPending(true);
    setSaving(true);
    setRoom(next);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush().catch(() => {}), 500);
  }, [flush]);

  const change = useCallback((next: Room, remember = true) => {
    const before = latest.current;
    if (remember && before) {
      const nextPast = [...pastRef.current.slice(-49), before];
      syncHistory(nextPast, []); // any new modification clears redo history
    }
    scheduleSave(next);
  }, [scheduleSave]);

  const undo = useCallback(() => {
    const current = latest.current;
    if (!current || pastRef.current.length === 0) return;
    const prev = pastRef.current[pastRef.current.length - 1];
    const nextPast = pastRef.current.slice(0, -1);
    const nextFuture = [current, ...futureRef.current.slice(0, 49)];
    syncHistory(nextPast, nextFuture);
    scheduleSave({ ...current, objects: prev.objects, assignments: prev.assignments, canvasWidth: prev.canvasWidth, canvasHeight: prev.canvasHeight });
  }, [scheduleSave]);

  const redo = useCallback(() => {
    const current = latest.current;
    if (!current || futureRef.current.length === 0) return;
    const next = futureRef.current[0];
    const nextPast = [...pastRef.current.slice(-49), current];
    const nextFuture = futureRef.current.slice(1);
    syncHistory(nextPast, nextFuture);
    scheduleSave({ ...current, objects: next.objects, assignments: next.assignments, canvasWidth: next.canvasWidth, canvasHeight: next.canvasHeight });
  }, [scheduleSave]);

  const undoAll = useCallback(() => {
    const current = latest.current;
    if (!current || !baseline) return;
    const nextPast = [...pastRef.current.slice(-49), current];
    syncHistory(nextPast, []);
    scheduleSave({
      ...current,
      objects: baseline.objects,
      assignments: baseline.assignments,
      canvasWidth: baseline.canvasWidth,
      canvasHeight: baseline.canvasHeight,
    });
  }, [baseline, scheduleSave]);

  const discardPending = useCallback(() => {
    clearTimeout(timer.current);
    dirty.current = false;
    setHasPending(false);
    setSaving(false);
  }, []);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (dirty.current) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => {
      window.removeEventListener('beforeunload', warn);
      if (dirty.current) void flush().catch(() => {});
    };
  }, [flush]);

  const canUndoAll = Boolean(
    baseline &&
    room &&
    (JSON.stringify(baseline.objects) !== JSON.stringify(room.objects) ||
      JSON.stringify(baseline.assignments) !== JSON.stringify(room.assignments)),
  );

  return {
    room,
    adopt,
    change,
    undo: past.length > 0 ? undo : null,
    redo: future.length > 0 ? redo : null,
    undoAll: canUndoAll ? undoAll : null,
    forget: () => syncHistory([], []),
    remember: () => {
      if (latest.current) syncHistory([...pastRef.current.slice(-49), latest.current], []);
    },
    flush,
    discardPending,
    saving,
    hasPending,
  };
}

function EventSeating({ row }: { row: EventRow }) {
  const { overview, reload } = useWorkspace();
  const { event } = row;
  const id = event.eventId;
  const base = `/app/weddings/${overview.wedding.weddingId}`;
  const navigate = useNavigate();
  const { say, ask } = useTalk();
  const { busy, run } = useAction();
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const [result, setResult] = useState<PlanResult | null>(null);
  const refresh = useCallback(() => { void api.planStatus(id).then(setStatus).catch(() => {}); void reload(); }, [id, reload]);
  const { room, adopt, change, undo, redo, undoAll, forget, remember, flush, discardPending, saving, hasPending } = useRoom(id, refresh);
  const { data: guestList, error, reload: again } = useLoad(async () => {
    const [r, g, s, p] = await Promise.all([api.room(id), api.guests(overview.wedding.weddingId), api.planStatus(id), api.proposal(id)]);
    adopt(r);
    setProposed(p);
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
  const [params, setParams] = useSearchParams();
  const [choosingStyle, setChoosingStyle] = useState(params.has('chooseStyle'));
  const [showVersions, setShowVersions] = useState(false);
  const [wheelchairOpen, setWheelchairOpen] = useState(false);
  const [pendingPlanAfterWheelchair, setPendingPlanAfterWheelchair] = useState<boolean | null>(null);
  const [leaveOpen, setLeaveOpen] = useState(false);
  const [rulesFor, setRulesFor] = useState<'look' | 'plan' | null>(params.has('rules') ? 'look' : null);
  const [fresh, setFresh] = useState(false);
  const [keepForAll, setKeepForAll] = useState(event.seatUnconfirmed);
  const [reviewChangesOpen, setReviewChangesOpen] = useState(false);
  const [proposed, setProposed] = useState<PlanResult | null>(null);
  const [showProposal, setShowProposal] = useState(false); // a proposal waits on the server, so it is still there tomorrow
  const [proposalApplying, setProposalApplying] = useState(false);

  useEffect(() => { if (row.plan) setStatus(row.plan); }, [row.plan]); // a reply may have come in meanwhile

  const guests = useMemo(() => new Map((guestList ?? []).map((g) => [g.guestId, g])), [guestList]);
  const seats = useMemo(() => new Map((room?.objects ?? []).flatMap((o) => o.seats.map((s) => [s.seatId, { seat: s, table: o }] as const))), [room]);
  const hosts = useMemo(() => hostFamilies(guestList ?? []), [guestList]);
  const { walks, replay, stop } = useWalks(room, guests);
  const seatOf = useMemo(() => new Map(Object.entries(room?.assignments ?? {}).map(([s, g]) => [g, s])), [room]);
  const toRestroom = useMemo(() => { const s = guest && seatOf.get(guest); return room && s ? wayToRestroom(room, s, !!guests.get(guest)?.requiresAccessibleSeat) : null; }, [room, guest, seatOf, guests]);
  const way = showWay ? toRestroom?.path ?? null : null;

  // The chatbot links straight to the rules, or to changing the room. An empty room starts with a style instead
  const wantsRules = params.has('rules'), wantsRoom = params.has('room'), wantsChooseStyle = params.has('chooseStyle'), hasTables = room?.objects.some((o) => o.seats.length);
  useEffect(() => { if (wantsRules) setRulesFor('look'); }, [wantsRules]);
  useEffect(() => {
    if (!wantsChooseStyle) return;
    setChoosingStyle(true);
    setParams({}, { replace: true });
  }, [wantsChooseStyle, setParams]);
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
  const wheelchairGuests = guestList.filter((g) => isInvited(g, keepForAll, id) && g.requiresAccessibleSeat);
  const wheelchairSeatsCount = tables.reduce((n, t) => n + t.seats.filter((s) => s.isAccessible).length, 0);
  const needsWheelchairInput = wheelchairGuests.length > 0 && wheelchairSeatsCount < wheelchairGuests.length;
  const eventVenue = overview.venues.find((v) => v.venueId === event.venueId);

  const handleBackToOverview = () => {
    if (hasPending || saving) {
      setLeaveOpen(true);
      return;
    }
    navigate(`${base}/seating`);
  };

  /** Chooses a guest to read about. `show` also brings the view to the family. */
  const pick = (id: string | null, show = false) => {
    setGuest(id);
    setSeat(null);
    setMoving(false);
    setShowWay(false);
    const who = id && guests.get(id);
    if (who && show) setFocus((f) => ({ who: new Set(guestList.filter((g) => familyOf(g) === familyOf(who) && seatOf.has(g.guestId)).map((g) => g.guestId)), n: (f?.n ?? 0) + 1 }));
  };

  const makePlan = (everyone = fresh, preview = seatOf.size > 0, chairsConfirmed = false) => {
    if (tables.length > 0 && needsWheelchairInput && !chairsConfirmed) {
      setPendingPlanAfterWheelchair(everyone);
      setWheelchairOpen(true);
      say('Please confirm where wheelchair-accessible seating should be placed first.', 'bad');
      return Promise.resolve(false);
    }
    return run('plan', async () => {
      setStep(preview ? 'Preparing proposed seating arrangement' : 'Getting ready');
      setEditing(false);
      try {
        await flush();
        const r = await api.makePlan(id, !everyone, undefined, setStep, preview);
        if (preview) {
          if (r.status === 'INFEASIBLE' && (r.assignments?.length ?? 0) === 0) {
            setResult(r);
            say('Could not find a valid arrangement for these rules. Your existing seating was kept intact.', 'bad');
            return false;
          }
          setProposed(r);
          setShowProposal(true);
          return true;
        }
        setResult(r);
        const complete = (r.status === 'OPTIMAL' || r.status === 'FEASIBLE') && (r.unassignedGuests?.length ?? 0) === 0;
        if (r.status === 'OPTIMAL' || r.status === 'FEASIBLE') {
          remember();
          pick(null);
          await again(); // the guests too: someone may have replied since this page was opened
        }
        if (complete) {
          say(`${count(r.assignedCount, 'guest')} now ${r.assignedCount === 1 ? 'has' : 'have'} a seat.`);
        } else {
          say('Seating update could not be completed. Review the details shown above.', 'bad');
        }
        refresh();
      } finally {
        setStep(null);
      }
    });
  };

  const applyProposed = async () => {
    if (!proposed) return;
    setProposalApplying(true);
    try {
      await flush(); // a change that was still being saved makes the proposal out of date, and the server says so
      const next = await api.applyProposal(id, proposed.resultId);
      remember(); // so that Undo brings the old seats back
      adopt(next);
      pick(null);
      setResult(proposed);
      setProposed(null);
      setReviewChangesOpen(false);
      await again();
      refresh();
      say(`Applied updated seating arrangement (${count(proposed.assignedCount, 'guest')} seated).`);
    } catch (err) {
      say(messageOf(err), 'bad');
      if (err instanceof ApiError && err.code === 'STALE') setShowProposal(false);
    } finally {
      setProposalApplying(false);
    }
  };
  const keepCurrent = () => run('keep', async () => { await api.dismissProposal(id); setProposed(null); setShowProposal(false); }, 'Your seats stay as they are.');

  const handleReminder = async (action: 'dismiss' | 'delete') => {
    if (action === 'delete') {
      const ok = await ask({
        title: 'Delete seating reminder?',
        text: 'This removes the reminder until new guest constraints or seating rules are updated.',
        yes: 'Delete reminder',
      });
      if (!ok) return;
    }
    await run('reminder', async () => {
      const updated = await api.updateReminder(id, action);
      setStatus(updated);
      setReviewChangesOpen(false);
      await reload();
    }, action === 'dismiss'
      ? 'Existing seating kept intact. Unapplied constraints remain noted.'
      : 'Seating update reminder removed.');
  };

  // With a finished list nobody is asked anything else, so this is the moment to look through the rules, once
  const firstPlan = () => {
    if (tables.length > 0 && needsWheelchairInput) {
      setPendingPlanAfterWheelchair(fresh);
      setWheelchairOpen(true);
      return;
    }
    if (overview.wedding.guestSource === 'list' && !event.rulesCheckedAt) setRulesFor('plan');
    else void makePlan();
  };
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
  const deletePiece = async (objectId: string) => {
    const target = room.objects.find((o) => o.objectId === objectId);
    if (!target) return;
    const seatIds = new Set(target.seats.map((s) => s.seatId));
    const seatedNames = target.seats
      .map((s) => guests.get(room.assignments[s.seatId])?.name)
      .filter((n): n is string => Boolean(n));
    const label = target.label || PIECES.find((p) => p.type === target.type)?.name || 'this element';
    if (seatedNames.length > 0) {
      const confirmed = await ask({
        title: `Delete ${label}?`,
        text: `${count(seatedNames.length, 'guest')} (${seatedNames.slice(0, 3).join(', ')}${seatedNames.length > 3 ? ', …' : ''}) will lose their assigned seats and return to the unseated list.`,
        yes: 'Delete',
      });
      if (!confirmed) return;
    }
    const nextObjects = room.objects.filter((o) => o.objectId !== objectId);
    const nextAssignments = Object.fromEntries(
      Object.entries(room.assignments).filter(([sId]) => !seatIds.has(sId)),
    );
    change({ ...withObjects(room, nextObjects), assignments: nextAssignments });
    if (piece === objectId) {
      setPiece(null);
      setSeat(null);
    }
    say(
      seatedNames.length > 0
        ? `${label} deleted. ${count(seatedNames.length, 'guest')} returned to unseated.`
        : `${label} deleted.`,
    );
  };
  const publish = async () => {
    if (await ask({ title: 'Publish this seating plan?', text: 'The couple will be able to see it. You can still make changes later and publish again.', yes: 'Publish' }))
      await run('publish', async () => { await flush(); await api.publish(id); refresh(); }, 'Published. The couple can see it now.');
  };

  const handleUndoAll = async () => {
    if (!undoAll) return;
    if (await ask({
      title: 'Restore initial seating template?',
      text: 'This will undo all table moves, additions, deletions, and guest seat changes back to the fresh template arrangement.',
      yes: 'Undo All',
    })) {
      undoAll();
      setPiece(null);
      setSeat(null);
      pick(null);
      say('Restored the initial fresh seating arrangement.');
    }
  };

  if (!tables.length && !editing || choosingStyle) {
    return (
      <>
        <div className="mb-3">
          <Button variant="ghost" size="sm" onClick={handleBackToOverview}>
            <ArrowLeft className="h-4 w-4" aria-hidden />
            Back to Seating Overview
          </Button>
        </div>
        <PageTitle title={`${event.name} · Seating`} hint={`Set up the room for ${event.name}.`}>
          <Button variant="secondary" onClick={() => setRulesFor('look')}>Review Global &amp; Custom Seating Rules</Button>
          {choosingStyle && <Button variant="secondary" onClick={() => setChoosingStyle(false)}>Cancel replace</Button>}
        </PageTitle>
        <StylePicker
          people={Math.max(status.toSeat, event.expectedAttendance)}
          venueCapacity={eventVenue?.seatingCapacity}
          busy={busy === 'style'}
          onEmpty={choosingStyle ? undefined : () => setEditing(true)}
          onUse={async (style, people, perTable) => {
            if (tables.length && !(await ask({ title: 'Replace the whole room?', text: 'The tables and the seating plan for this event will be replaced. You can go back with “Earlier versions”.', yes: 'Replace room' }))) return;
            await run('style', async () => {
              await flush();
              adopt(await api.applyTemplate(id, style, people, perTable ?? 10), true);
              setResult(null);
              setChoosingStyle(false);
              setEditing(false);
              refresh();
            }, 'Your room is ready.');
          }}
        />
        <SeatingRules
          open={rulesFor !== null}
          thenPlan={false}
          event={event}
          others={overview.events.map((r) => r.event).filter((e) => e.eventId !== id)}
          guests={guestList}
          labels={overview.wedding.customGroupLabels}
          room={room}
          onClose={closeRules}
          onSaved={async () => { await reload(); closeRules(); refresh(); }}
        />
      </>
    );
  }

  const left = status.toSeat - Math.min(status.seated, status.toSeat);
  const waiting = guestList.filter((g) => !seatOf.has(g.guestId) && isInvited(g, event.seatUnconfirmed, id));
  const changes = status.changes ?? [];
  // Once people have seats, everything that is out of date is shown as one list, with one button
  const problems = changes.length ? status.problems.filter((p) => p.canAutoFix || p.code === 'CAPACITY_EXCEEDED') : status.problems;
  const done = Boolean(result && (result.status === 'OPTIMAL' || result.status === 'FEASIBLE') && (result.unassignedGuests?.length ?? 0) === 0);
  const fullTables = result?.tableOccupancy ? result.tableOccupancy.filter((t) => t.seated >= t.capacity) : [];
  const unassigned = result?.unassignedGuests ?? [];
  const selectedObj = piece ? room.objects.find((o) => o.objectId === piece) ?? null : null;
  const selectedSeated = selectedObj ? selectedObj.seats.filter((s) => room.assignments[s.seatId]).length : 0;
  const selectedName = selectedObj ? (selectedObj.label || PIECES.find((p) => p.type === selectedObj.type)?.name || 'Element') : '';

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <Button variant="ghost" size="sm" onClick={handleBackToOverview}>
          <ArrowLeft className="h-4 w-4" aria-hidden />
          Back to Seating Overview
        </Button>
        <span className="text-sm font-medium text-[#5C6860]">{event.name}</span>
      </div>
      <PageTitle title={`${event.name} · Seating`} hint={`${count(status.toSeat, 'guest')} to seat, ${count(chairs, 'chair')} in the room.`}>
        {status.seated > 0 && <Link to={`/app/weddings/${overview.wedding.weddingId}/events/${id}/plan`} className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#CFC7B2] bg-white px-4 py-2.5 font-medium hover:bg-[#F2ECE0]"><Printer className="h-5 w-5" aria-hidden />Print or download</Link>}
        <Button variant={status.canPublish && (status.changedSincePublish || !event.publishedVersion) ? 'secondary' : 'primary'} disabled={planning || status.toSeat === 0} busy={planning} onClick={firstPlan}>{status.seated ? 'Update the seating plan' : 'Make the seating plan'}</Button>
        {status.canPublish && (status.changedSincePublish || !event.publishedVersion) && <Button variant="gold" busy={busy === 'publish'} disabled={planning || saving} onClick={publish}>{event.publishedVersion ? 'Publish the changes' : 'Publish'}</Button>}
      </PageTitle>
      <EventTabs page="seating" />

      <div className="mb-5 space-y-3" aria-live="polite">
        {planning && <Notice tone="info" title={step!}>This usually takes a few seconds. Please keep this page open.</Notice>}
        {!planning && needsWheelchairInput && (
          <Notice
            tone="wait"
            title={`Wheelchair seating location needed (${wheelchairSeatsCount} of ${wheelchairGuests.length} confirmed)`}
            action={<Button size="sm" onClick={() => { setPendingPlanAfterWheelchair(null); setWheelchairOpen(true); }}>Choose wheelchair locations</Button>}
          >
            {count(wheelchairGuests.length, 'guest requires', 'guests require')} wheelchair-accessible seating ({wheelchairGuests.map((g) => g.name).slice(0, 4).join(', ')}{wheelchairGuests.length > 4 ? '…' : ''}). Select where wheelchair-accessible seats should be placed — never assigned automatically.
          </Notice>
        )}
        {!planning && proposed && !showProposal && (
          <Notice tone="info" title="A new seating plan waits for your answer" action={<Button size="sm" onClick={() => setShowProposal(true)}>Look at it</Button>}>Your seats have not changed.</Notice>
        )}
        {!planning && status.needsCorrection && seatOf.size > 0 && (
          <Notice tone="bad" title="These seats need a correction">They are kept as they were, but they break something that must be kept. Rearrange the seating, or move the guests yourself.</Notice>
        )}
        {!planning && status.reminderState === 'required' && seatOf.size > 0 && (
          <div role="status" className="rounded-2xl border-2 border-[#C6A66A] bg-[#FBF7EC] p-4 shadow-xs">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-[#10291F]">Seating update required</h2>
                <p className="mt-1 text-sm text-[#36463D]">
                  {status.reminderMessage || 'New guest constraints or rules have been added. Your current seating arrangement has been preserved, but it may not satisfy all the latest preferences. Review and rearrange seating to apply the updated rules.'}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setReviewChangesOpen((v) => !v)}>
                  {reviewChangesOpen ? 'Hide Changes' : 'Review Changes'}
                </Button>
                <Button size="sm" onClick={() => void makePlan(fresh, true)}>
                  Rearrange Seating
                </Button>
                <Button size="sm" variant="ghost" disabled={busy === 'reminder'} onClick={() => void handleReminder('dismiss')}>
                  Dismiss / Ignore
                </Button>
                <Button size="sm" variant="danger" disabled={busy === 'reminder'} onClick={() => void handleReminder('delete')}>
                  Delete Reminder
                </Button>
              </div>
            </div>
            {reviewChangesOpen && (
              <div className="mt-3 space-y-2 border-t border-[#E6D6B0] pt-3 text-sm text-[#36463D]">
                {changes.length > 0 && (
                  <div>
                    <p className="font-semibold text-[#10291F]">Guest &amp; rule changes since last arrangement ({status.unappliedCount ?? changes.length}):</p>
                    <ChangeList changes={changes} total={status.changeCount ?? changes.length} first={8} />
                  </div>
                )}
                {guestList.some((g) => isInvited(g, keepForAll, id) && (g.customConstraints?.length ?? 0) > 0) && (
                  <div>
                    <p className="font-semibold text-[#10291F]">Guest custom constraints requiring review:</p>
                    <ul className="mt-1 list-disc pl-5">
                      {guestList
                        .filter((g) => isInvited(g, keepForAll, id) && (g.customConstraints?.length ?? 0) > 0)
                        .slice(0, 8)
                        .map((g) => (
                          <li key={g.guestId}>
                            <strong>{g.name}:</strong> {(g.customConstraints ?? []).map((c) => c.text).join('; ')}
                          </li>
                        ))}
                    </ul>
                  </div>
                )}
                {(event.customRules ?? []).some((r) => r.enabled) && (
                  <div>
                    <p className="font-semibold text-[#10291F]">Active custom organiser rules:</p>
                    <ul className="mt-1 list-disc pl-5">
                      {(event.customRules ?? []).filter((r) => r.enabled).map((r) => (
                        <li key={r.ruleId}>
                          <strong>{r.name}</strong> ({r.priority}) — {r.description || r.action}
                          {r.action === 'custom' && <span className="ml-1.5 font-semibold text-[#B3541E]">(Requires organiser verification)</span>}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                {status.warnings && status.warnings.length > 0 && (
                  <ul className="list-disc pl-5 text-[#9B4817]">
                    {status.warnings.map((w) => <li key={w}>{w}</li>)}
                  </ul>
                )}
              </div>
            )}
          </div>
        )}
        {!planning && status.reminderState === 'ignored' && seatOf.size > 0 && (
          <Notice
            tone="info"
            title="Current seating preserved (some constraints remain unapplied)"
            action={
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setReviewChangesOpen((v) => !v)}>
                  {reviewChangesOpen ? 'Hide Changes' : 'Review Changes'}
                </Button>
                <Button size="sm" onClick={() => void makePlan(fresh, true)}>
                  Rearrange Seating
                </Button>
                <Button size="sm" variant="ghost" disabled={busy === 'reminder'} onClick={() => void handleReminder('delete')}>
                  Delete Reminder
                </Button>
              </div>
            }
          >
            You chose to keep the saved seating arrangement without applying recent guest or rule changes.
          </Notice>
        )}
        {!planning && changes.length > 0 && status.reminderState !== 'required' && status.reminderState !== 'ignored' && (
          <Notice tone="wait" title={`${count(status.changeCount ?? changes.length, 'seat needs', 'seats need')} to change`} action={!problems.some((p) => p.canAutoFix) && <Button size="sm" className="blink" onClick={() => makePlan()}>Rearrange the seats</Button>}>
            <ChangeList changes={changes} total={status.changeCount ?? changes.length} first={3} />
          </Notice>
        )}
        {!planning && (status.warnings ?? []).map((w) => {
          const action = w.includes('speak to the venue')
            ? <Link to={`${base}/events`} className="inline-flex min-h-9 items-center rounded-xl border border-[#CFC7B2] bg-white px-3 py-1.5 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]">Check Venues &amp; Events</Link>
            : w.includes('mark it in the room')
              ? <Button size="sm" variant="secondary" onClick={() => { setEditing(true); setIn3D(false); }}>Change the room</Button>
              : (w.includes('Your seating rules') || w.includes('Custom rule'))
                ? <Button size="sm" variant="secondary" onClick={() => setRulesFor('look')}>Check or change the rules</Button>
                : w.includes('Custom guest constraint')
                  ? <Link to={`${base}/guests`} className="inline-flex min-h-9 items-center rounded-xl border border-[#CFC7B2] bg-white px-3 py-1.5 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]">Review guests</Link>
                  : undefined;
          return <Notice key={w} tone="wait" action={action}>{w}</Notice>;
        })}
        {!planning && problems.map((p) => {
          const action = p.code === 'NOT_ENOUGH_ACCESSIBLE'
            ? <Button size="sm" onClick={() => { setPendingPlanAfterWheelchair(null); setWheelchairOpen(true); }}>Choose wheelchair locations</Button>
            : p.canAutoFix
              ? <Button size="sm" busy={busy === 'fix'} onClick={fixRoom}>Fix it for me</Button>
              : p.code === 'GUESTS_WITHOUT_SEAT'
                ? <Button size="sm" onClick={firstPlan}>Give {left === 1 ? 'them' : 'everyone'} a seat</Button>
                : p.code === 'NO_GUESTS'
                  ? (
                    <div className="flex flex-wrap gap-2">
                      {status.waitingForReply > 0 && (
                        <Button
                          size="sm"
                          disabled={busy === 'unconfirmed'}
                          busy={busy === 'unconfirmed'}
                          onClick={() => {
                            setKeepForAll(true);
                            void run('unconfirmed', async () => {
                              await api.updateEvent(id, { seatUnconfirmed: true });
                              await reload();
                              setStatus(await api.planStatus(id));
                            }, 'Unconfirmed guests included. Ready to make the seating plan.');
                          }}
                        >
                          Include unconfirmed guests
                        </Button>
                      )}
                      <Link to={`${base}/guests`} className="inline-flex min-h-9 items-center rounded-xl border border-[#CFC7B2] bg-white px-3 py-1.5 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]">
                        {status.waitingForReply > 0 ? 'Update RSVPs' : 'Add guests'}
                      </Link>
                      {status.waitingForReply === 0 && (
                        <Link to={`${base}/invitation`} className="inline-flex min-h-9 items-center rounded-xl border border-[#CFC7B2] bg-white px-3 py-1.5 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]">
                          Share invitation
                        </Link>
                      )}
                    </div>
                  )
                  : p.code === 'CAPACITY_EXCEEDED'
                    ? <Button size="sm" variant="secondary" onClick={() => { setEditing(true); setIn3D(false); }}>Change the room</Button>
                    : p.code === 'INCOMPATIBLE_PAIR'
                      ? <Link to={`${base}/guests`} className="inline-flex min-h-9 items-center rounded-xl border border-[#CFC7B2] bg-white px-3 py-1.5 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]">Review guests</Link>
                      : ['TABLE_KEPT', 'KEPT_APART', 'CUSTOM_TABLE_KEPT', 'CUSTOM_APART', 'CUSTOM_AVOID_AREA'].includes(p.code)
                        ? <Button size="sm" variant="secondary" onClick={() => setRulesFor('look')}>Check or change the rules</Button>
                        : undefined;
          return (
            <Notice key={p.code + p.message} tone={p.code === 'NO_GUESTS' || p.code === 'GUESTS_WITHOUT_SEAT' ? 'wait' : 'bad'} action={action}>
              {p.message}{p.guests.length > 0 && p.guests.length <= 8 && <span className="block text-sm">{p.guests.join(', ')}</span>}
            </Notice>
          );
        })}
        {!planning && result && !done && (
          <Notice
            tone="bad"
            title="Seating update could not be completed."
            action={result.problems.some((p) => p.canAutoFix) ? <Button size="sm" busy={busy === 'fix'} onClick={fixRoom}>Add missing tables</Button> : undefined}
          >
            <div className="space-y-2 text-sm">
              <ul className="list-disc space-y-1 pl-5">
                {unassigned.length > 0 && (
                  <li>
                    <strong>{count(unassigned.length, 'guest remains', 'guests remain')} unassigned:</strong>{' '}
                    {unassigned.slice(0, 8).map((g) => g.name).join(', ')}
                    {unassigned.length > 8 ? ` (+${unassigned.length - 8} more)` : ''}
                  </li>
                )}
                {fullTables.length > 0 && (
                  <li>
                    <strong>Tables at full capacity:</strong>{' '}
                    {fullTables.slice(0, 5).map((t) => `${t.label} (${t.seated}/${t.capacity})`).join(', ')}
                    {fullTables.length > 5 ? ` (+${fullTables.length - 5} more)` : ''}
                  </li>
                )}
                {result.problems.map((p) => (
                  <li key={p.code + p.message}>{p.message}</li>
                ))}
                {result.stillOpen.map((s) => (
                  <li key={s}>Constraint conflict: {s}</li>
                ))}
              </ul>
              <p className="font-medium">
                Suggested next action:{' '}
                {needsWheelchairInput
                  ? 'Confirm wheelchair-accessible table locations, then update seating again.'
                  : 'Add another table or adjust the conflicting seating rules.'}
              </p>
            </div>
          </Notice>
        )}
        {!planning && result && done && (
          <Notice tone="good" title={result.report?.provenBest ? (result.report.seatsHeld ? 'The seating plan is ready. No better one exists without moving more people.' : 'The seating plan is ready. No better one exists.') : 'The seating plan is ready. It is the best one found in the time allowed.'}>
            <p className="text-sm">
              {count(result.assignedCount, 'guest')} seated
              {result.newlySeated.length > 0 ? ` · ${count(result.newlySeated.length, 'new assignment')}` : ''}
              {result.movedGuests.length > 0 ? ` · ${count(result.movedGuests.length, 'guest')} moved` : ''}
              {result.softSatisfactionPercent !== undefined ? ` · ${result.softSatisfactionPercent}% preferences satisfied` : ''}
            </p>
            <details className="mt-1">
              <summary className="cursor-pointer underline underline-offset-4">See change summary{result.movedGuests.length > 0 ? ` (${result.movedGuests.length} moved)` : ''}</summary>
              <div className="mt-2">{result.report ? <PlanReport report={result.report} /> : <ul className="list-disc space-y-1 pl-5">{result.explanations.map((e) => <li key={e}>{e}</li>)}</ul>}</div>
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
            {(wheelchairGuests.length > 0 || wheelchairSeatsCount > 0) && (
              <Button size="sm" variant="secondary" disabled={planning} onClick={() => { setPendingPlanAfterWheelchair(null); setWheelchairOpen(true); }}>
                <WheelchairIcon className="h-4 w-4" />
                Wheelchair seating ({wheelchairSeatsCount})
              </Button>
            )}
            {!editing && seatOf.size > 0 && (walks
              ? <Button size="sm" variant="secondary" onClick={stop}><X className="h-4 w-4" aria-hidden />Stop walking</Button>
              : <Button size="sm" variant="secondary" disabled={planning} onClick={() => replay(guest ? guestList.filter((g) => familyOf(g) === familyOf(guests.get(guest)!)).map((g) => g.guestId) : undefined)}><Footprints className="h-4 w-4" aria-hidden />See them arrive</Button>)}
            {!editing && !room.objects.some((o) => o.type === 'restroom') && <Button size="sm" variant="secondary" disabled={planning} onClick={addRestroom}><Plus className="h-4 w-4" aria-hidden />Mark the restroom</Button>}
            <Button size="sm" variant="ghost" disabled={!undo || planning} onClick={() => undo?.()}><Undo2 className="h-4 w-4" aria-hidden />Undo</Button>
            <Button size="sm" variant="ghost" disabled={!redo || planning} onClick={() => redo?.()}><Redo2 className="h-4 w-4" aria-hidden />Redo</Button>
            <Button size="sm" variant="ghost" disabled={!undoAll || planning} onClick={() => void handleUndoAll()}><RotateCcw className="h-4 w-4" aria-hidden />Undo All</Button>
            <Button size="sm" variant="ghost" disabled={planning} onClick={() => setShowVersions(true)}><History className="h-4 w-4" aria-hidden />Earlier versions</Button>
            <span className="ml-auto flex items-center gap-1.5 text-sm text-[#5C6860]" role="status">{saving ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Saving…</> : <><Tick className="h-4 w-4" aria-hidden />Saved</>}</span>
          </div>
          {!in3D && selectedObj && (
            <div
              role="region"
              aria-label="Selected seating element actions"
              className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#C6A66A] bg-[#FBF8F1] px-3.5 py-2 shadow-xs"
            >
              <div className="flex items-center gap-2 text-sm text-[#10291F]">
                <span className="inline-block h-2.5 w-2.5 rounded-full bg-[#193B2D]" aria-hidden />
                <span>
                  Selected: <strong>{selectedName}</strong>
                  {selectedObj.seats.length > 0 && (
                    <span className="ml-1.5 text-[#5C6860]">
                      ({selectedSeated} of {selectedObj.seats.length} seated)
                    </span>
                  )}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {!editing && (
                  <Button size="sm" variant="secondary" disabled={planning} onClick={() => { setEditing(true); setIn3D(false); pick(null); stop(); }}>
                    <Pencil className="h-4 w-4" aria-hidden />Move in room
                  </Button>
                )}
                <Button size="sm" variant="danger" disabled={planning} onClick={() => void deletePiece(selectedObj.objectId)}>
                  <Trash2 className="h-4 w-4" aria-hidden />Delete {selectedName}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => { setPiece(null); setSeat(null); }}>
                  Clear
                </Button>
              </div>
            </div>
          )}
          <div className={planning ? 'pointer-events-none opacity-60' : ''}>
            {in3D ? <Suspense fallback={<Loading text="Building the 3D room…" />}><Room3D room={room} guests={guests} hosts={hosts} walks={walks} focus={focus} way={way} selectedGuest={guest} onPickGuest={(g) => pick(g)} /></Suspense> : (
              <RoomMap
                room={room} guests={guests} hosts={hosts} editing={editing} choosing={moving} walks={walks} focus={focus} way={way} selectedPiece={piece} selectedSeat={seat} selectedGuest={guest}
                onPickPiece={(p) => { setPiece(p); setSeat(null); if (!p) pick(null); }} onPickSeat={pickSeat} onDropGuest={(g, s) => void seatGuest(g, s)}
                onPickGuest={(g) => { const s = seatOf.get(g); if (guest && moving && guest !== g && s) void seatGuest(guest, s); else pick(guest === g ? null : g); }}
                onMovePiece={(p, x, y) => change(withObjects(room, room.objects.map((o) => (o.objectId === p ? { ...o, x, y } : o))))}
                onDropDelete={(oid) => void deletePiece(oid)}
              />
            )}
          </div>
          <p className="mt-2 text-sm text-[#4D5A52]">{editing ? 'Drag a piece to move it, or drop it on the dustbin to delete. Tap a piece or a chair to change it.' : in3D ? 'Tap a person to see why they sit there. Drag to look around. Scroll or pinch to zoom.' : 'Tap a table to select or delete it, or tap a person to see their family and why they sit there.'}</p>
          {!editing && <Legend />}
        </div>

        {editing ? (
          <RoomTools room={room} guests={guests} pieceId={piece} seatId={seat} onPick={setPiece} onChange={change} onDelete={(oid) => void deletePiece(oid)} onNewStyle={() => setChoosingStyle(true)} />
        ) : (
          <div className="space-y-5">
            {guest && guests.has(guest) && (
              <PersonCard
                key={guest} eventId={id} person={guests.get(guest)!} family={guestList.filter((g) => familyOf(g) === familyOf(guests.get(guest)!))} host={hosts.has(familyOf(guests.get(guest)!))} version={saving ? -1 : room.version}
                guestsUrl={`${base}/guests?guest=${guest}`}
                tables={tables.map((t) => ({ id: t.objectId, label: t.label, free: t.seats.filter((s) => !room.assignments[s.seatId]).length }))} tableOf={(g) => seats.get(seatOf.get(g) ?? '')?.table}
                restroom={toRestroom?.restroom} showWay={showWay} onShowWay={setShowWay}
                canMoveOnMap={!in3D} moving={moving} disabled={planning || busy === 'move'} onMoving={setMoving} onPick={pick} onTable={seatAtTable} onStandUp={standUp}
              />
            )}
            <People
              eventId={id} weddingId={overview.wedding.weddingId} all={guestList} waiting={waiting} toSeat={status.toSeat} seatOf={seatOf} selected={guest}
              tableOf={(g) => seats.get(seatOf.get(g) ?? '')?.table.label} onPick={(g) => pick(g, true)}
            />
            <Requirements eventId={id} version={`${room.version}-${guestList.length}-${event.rulesCheckedAt ?? ''}-${planning}`} onChanged={() => { void again(); refresh(); }} />
            {seatOf.size > 0 && <RuleCheck eventId={id} wrong={!!status?.needsCorrection} version={saving || planning ? -1 : room.version} onPick={(g) => pick(g, true)} />}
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
      <WheelchairPlacementModal
        open={wheelchairOpen}
        room={room}
        wheelchairGuests={wheelchairGuests}
        onClose={() => { setWheelchairOpen(false); setPendingPlanAfterWheelchair(null); }}
        onConfirm={(nextObjects) => {
          change({ ...room, objects: nextObjects });
          setWheelchairOpen(false);
          const planEveryone = pendingPlanAfterWheelchair;
          setPendingPlanAfterWheelchair(null);
          void flush().then(() => {
            refresh();
            say('Wheelchair seating locations confirmed.');
            if (planEveryone !== null) {
              if (overview.wedding.guestSource === 'list' && !event.rulesCheckedAt) setRulesFor('plan');
              else void makePlan(planEveryone, undefined, true); // this page still holds the room from before the answer
            }
          });
        }}
      />
      <Modal open={leaveOpen} onClose={() => setLeaveOpen(false)} title="Unsaved seating changes">
        <div className="space-y-4">
          <p className="text-base text-[#4D5A52]">
            You have unsaved changes to this room. Would you like to save them before returning to the Seating Overview?
          </p>
          <div className="flex flex-wrap justify-end gap-2">
            <Button variant="ghost" onClick={() => setLeaveOpen(false)}>Stay</Button>
            <Button variant="danger" onClick={() => { discardPending(); setLeaveOpen(false); navigate(`${base}/seating`); }}>Discard changes</Button>
            <Button onClick={() => { void flush().then(() => { setLeaveOpen(false); navigate(`${base}/seating`); }); }}>Save &amp; leave</Button>
          </div>
        </div>
      </Modal>
      <ProposedArrangementModal
        proposed={showProposal ? proposed : null}
        currentRoom={room}
        guests={guests}
        seats={seats}
        applying={proposalApplying}
        onClose={() => setShowProposal(false)}
        onCancel={() => void keepCurrent()}
        onApply={() => void applyProposed()}
      />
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
function PersonCard({ eventId, person, family, host, version, guestsUrl, tables, tableOf, restroom, showWay, onShowWay, canMoveOnMap, moving, disabled, onMoving, onPick, onTable, onStandUp }: {
  eventId: string; person: Guest; family: Guest[]; host: boolean; version: number; guestsUrl: string; tables: { id: string; label: string; free: number }[]; tableOf: (guestId: string) => { objectId: string; label: string } | undefined;
  restroom: RoomObject | undefined; showWay: boolean; onShowWay: (show: boolean) => void;
  canMoveOnMap: boolean; moving: boolean; disabled: boolean; onMoving: (m: boolean) => void; onPick: (id: string | null) => void; onTable: (guestId: string, tableId: string) => void; onStandUp: (guestId: string) => void;
}) {
  const table = tableOf(person.guestId);
  const waiting = version < 0; // a change is still being saved, so the answer would be about the old place
  const { data, error } = useLoad(async () => (waiting ? null : api.why(eventId, person.guestId)), [eventId, person.guestId, version]);
  const places = new Map<string, number>();
  for (const g of family) { const t = tableOf(g.guestId); if (t) places.set(t.label, (places.get(t.label) ?? 0) + 1); }
  const seated = [...places.values()].reduce((n, k) => n + k, 0);
  const customConstraints = person.customConstraints ?? [];
  return (
    <section aria-label={`About ${person.name}`} className="rounded-2xl border border-[#CBD8C6] bg-[#F3F7F1] p-4 max-lg:fixed max-lg:inset-x-2 max-lg:bottom-[calc(4.5rem+env(safe-area-inset-bottom))] max-lg:z-30 max-lg:max-h-[38dvh] max-lg:overflow-y-auto max-lg:shadow-2xl">
      <div className={`flex items-start gap-3 ${canMoveOnMap && !disabled ? 'cursor-grab' : ''}`} data-drag draggable={canMoveOnMap && !disabled} title={canMoveOnMap ? 'Drag to a chair to move' : undefined} onDragStart={(e) => e.dataTransfer.setData('text/plain', person.guestId)}>
        <Character guest={{ ...person, isCloseFamily: host }} size={60} />
        <div className="min-w-0 flex-1">
          <h2 className="text-2xl font-semibold">{person.name}</h2>
          <p className="text-base text-[#36463D]">{kindOf(person)}, <span className="whitespace-nowrap">{table ? table.label : 'no seat yet'}</span></p>
          <div className="mt-1 flex flex-wrap gap-1.5 empty:hidden">{person.requiresAccessibleSeat && <Badge tone="info">Wheelchair</Badge>}{host && <Badge>{person.category.toLowerCase() === 'vip' ? 'VIP' : 'Close family'}</Badge>}{customConstraints.length > 0 && <Badge tone="wait">Custom constraint</Badge>}</div>
        </div>
        <button type="button" aria-label="Close" className="cursor-pointer rounded-full p-2 hover:bg-white" onClick={() => onPick(null)}><X className="h-5 w-5" /></button>
      </div>
      {customConstraints.length > 0 && (
        <div className="mt-3 rounded-xl border border-[#E3CE9E] bg-[#FFFDF7] p-2.5 text-sm">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-[#10291F]">Custom constraints</span>
            <Link to={guestsUrl} className="text-xs font-semibold text-[#193B2D] underline hover:text-[#9F7B38]">Edit guest</Link>
          </div>
          <ul className="mt-1.5 space-y-1">
            {customConstraints.map((c) => (
              <li key={c.constraintId} className="flex items-center justify-between gap-2 text-[#36463D]">
                <span>{c.text}</span>
                {!c.resolved && (
                  <span className="shrink-0 rounded-full bg-[#F8EFD9] px-2 py-0.5 text-[11px] font-semibold text-[#8A4B14]">Needs review</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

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
function RuleCheck({ eventId, wrong, version, onPick }: { eventId: string; wrong: boolean; version: number; onPick: (guestId: string) => void }) {
  const { data, error } = useLoad(async () => (version < 0 ? null : api.ruleCheck(eventId)), [eventId, version]);
  const missed = (data ?? []).reduce((n, r) => n + r.missed.length, 0);
  return (
    <Card>
      <details>
        <summary className="cursor-pointer text-lg font-semibold">Check the seating rules<span className="block text-base font-normal text-[#4D5A52]" role="status">{error ?? (!data ? 'Checking…' : missed ? `${count(missed, 'thing')} could be better` : wrong ? 'The general rules are met, but something that must be kept is not' : 'Every rule is met')}</span></summary>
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

function People({ eventId, weddingId, all, waiting, toSeat, seatOf, selected, tableOf, onPick }: {
  eventId: string; weddingId: string; all: Guest[]; waiting: Guest[]; toSeat: number; seatOf: Map<string, string>; selected: string | null; tableOf: (guestId: string) => string | undefined; onPick: (id: string) => void;
}) {
  const [search, setSearch] = useState('');
  if (all.length === 0) {
    return (
      <Card>
        <h2 className="text-xl font-semibold">Guest allocation</h2>
        <p className="mt-2 text-base text-[#4D5A52]">
          No guests have been added yet. Add guests to use guest search and seating allocation.
        </p>
        <Link
          to={`/app/weddings/${weddingId}/guests`}
          className="mt-4 inline-flex min-h-10 items-center rounded-xl border border-[#CFC7B2] bg-white px-4 py-2 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]"
        >
          Go to Guests
        </Link>
      </Card>
    );
  }
  const answer = (g: Guest) => simpleAnswer(g.attendance[eventId]?.attendingStatus);
  /** Where the guest sits or, without a chair, the reason if it is their answer. */
  const place = (g: Guest) => (seatOf.has(g.guestId) ? tableOf(g.guestId) : answer(g) !== 'confirmed' && ANSWERS[answer(g)]);
  const needle = search.trim().toLowerCase();
  const list = needle ? all.filter((g) => `${g.name} ${g.familyGroupName ?? ''}`.toLowerCase().includes(needle)) : waiting;
  return (
    <Card>
      <Input type="search" label="Find a guest or a family" placeholder="Type a name" value={search} onChange={(e) => setSearch(e.target.value)} />
      <h2 className="mt-4 text-xl font-semibold">{needle ? count(list.length, 'match', 'matches') : waiting.length ? `${count(waiting.length, 'guest')} without a seat` : toSeat === 0 ? 'No confirmed guests yet' : 'Everyone has a seat'}</h2>
      {!needle && waiting.length === 0 && toSeat === 0 && (
        <div className="mt-2 space-y-2">
          <p className="text-sm text-[#5C6860]">Confirm guests on the Guests page or include unconfirmed guests to start seating.</p>
          <Link
            to={`/app/weddings/${weddingId}/guests`}
            className="inline-flex min-h-9 items-center rounded-xl border border-[#CFC7B2] bg-white px-3 py-1.5 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]"
          >
            Go to Guests
          </Link>
        </div>
      )}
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

function StylePicker({ people, venueCapacity, busy, onUse, onEmpty }: {
  people: number;
  venueCapacity?: number;
  busy: boolean;
  onUse: (style: TemplateType, people: number, perTable: number) => void;
  onEmpty?: () => void;
}) {
  const [style, setStyle] = useState<TemplateType | null>(null);
  const [hovered, setHovered] = useState<StyleInfo | null>(null);
  const [modalStyle, setModalStyle] = useState<StyleInfo | null>(null);
  const [guests, setGuests] = useState('');
  const [perTable, setPerTable] = useState('');
  const [customPerTable, setCustomPerTable] = useState('');
  const [styleError, setStyleError] = useState<string | null>(null);
  const [guestsError, setGuestsError] = useState<string | null>(null);
  const [perTableError, setPerTableError] = useState<string | null>(null);
  const firstStyleRef = useRef<HTMLInputElement>(null);
  const guestsRef = useRef<HTMLInputElement>(null);
  const perTableRef = useRef<HTMLSelectElement>(null);
  const customPerTableRef = useRef<HTMLInputElement>(null);

  const selectedStyle = style ? STYLES.find((s) => s.value === style) ?? null : null;
  const activePreview = hovered ?? selectedStyle;
  const needsPerTable = Boolean(selectedStyle?.hasPerTable);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const guestCount = Number(guests);
    let hasError = false;
    if (!style) {
      setStyleError('Choose a seating arrangement first.');
      firstStyleRef.current?.focus();
      hasError = true;
    } else {
      setStyleError(null);
    }
    if (!guests.trim() || !Number.isFinite(guestCount) || guestCount < 1 || guestCount > 1200) {
      setGuestsError('Enter between 1 and 1,200 total chairs.');
      if (!hasError) guestsRef.current?.focus();
      hasError = true;
    } else {
      setGuestsError(null);
    }
    if (needsPerTable) {
      const isCustom = perTable === 'custom';
      const rawPerTable = isCustom ? customPerTable.trim() : perTable;
      const countPerTable = Number(rawPerTable);
      if (!rawPerTable || !Number.isInteger(countPerTable) || countPerTable < 2 || countPerTable > 30) {
        setPerTableError(
          isCustom
            ? 'Enter a whole number between 2 and 30 chairs per table.'
            : 'Select how many chairs per table.',
        );
        if (!hasError) {
          if (isCustom) customPerTableRef.current?.focus();
          else perTableRef.current?.focus();
        }
        hasError = true;
      } else {
        setPerTableError(null);
      }
      if (hasError || !style) return;
      onUse(style, guestCount, countPerTable);
      return;
    }
    setPerTableError(null);
    if (hasError || !style) return;
    onUse(style, guestCount, 10);
  };

  return (
    <form noValidate onSubmit={handleSubmit}>
      <div className="grid items-start gap-6 lg:grid-cols-[1fr_360px]">
        <fieldset>
          <legend className="mb-3 text-2xl font-semibold">Choose a seating arrangement</legend>
          <p className="mb-4 text-sm text-[#4D5A52]">
            Click a seating arrangement to select it, or hover (tap Preview) to inspect the complete layout and pattern.
          </p>
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {STYLES.map((s, idx) => {
              const isSelected = style === s.value;
              return (
                <div
                  key={s.value}
                  onMouseEnter={() => setHovered(s)}
                  onMouseLeave={() => setHovered(null)}
                  className={`flex flex-col overflow-hidden rounded-2xl border-2 bg-white transition ${
                    isSelected ? 'border-[#193B2D] shadow-sm' : styleError ? 'border-[#DDA9A3] hover:border-[#C6A66A]' : 'border-[#E4DEC9] hover:border-[#C6A66A]'
                  }`}
                >
                  <label className="flex-1 cursor-pointer">
                    <input
                      ref={idx === 0 ? firstStyleRef : undefined}
                      type="radio"
                      name="style"
                      className="sr-only"
                      checked={isSelected}
                      onChange={() => {
                        setStyle(s.value);
                        setStyleError(null);
                        setGuestsError(null);
                        setPerTableError(null);
                      }}
                    />
                    <div className="aspect-4/3 w-full overflow-hidden bg-[#F2ECE0]">
                      <img
                        src={`/assets/seating/${s.image}.webp`}
                        alt={s.name}
                        loading="lazy"
                        className="h-full w-full object-cover object-center transition duration-300 hover:scale-[1.03]"
                      />
                    </div>
                    <span className="block p-3 pb-2">
                      <span className="flex items-center gap-1.5 text-base font-semibold text-[#10291F]">
                        {isSelected && <Tick className="h-4 w-4 shrink-0 text-[#193B2D]" aria-hidden />}
                        {s.name}
                      </span>
                      <span className="mt-0.5 block text-sm text-[#4D5A52]">{s.text}</span>
                    </span>
                  </label>
                  <div className="border-t border-[#F2ECE0] px-3 py-2">
                    <button
                      type="button"
                      onClick={() => setModalStyle(s)}
                      className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-[#193B2D] hover:text-[#9F7B38]"
                    >
                      <Eye className="h-3.5 w-3.5" aria-hidden />
                      Preview full layout
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          {styleError && (
            <p role="alert" className="mt-3 text-sm font-medium text-[#9A342B]">{styleError}</p>
          )}
        </fieldset>

        {/* Live Desktop Hover / Focus Preview Panel */}
        <aside
          aria-live="polite"
          className="lg:sticky lg:top-20 rounded-2xl border border-[#DFD9C9] bg-[#FBF8F1] p-4 shadow-xs"
        >
          {activePreview ? (
            <>
              <p className="text-xs font-semibold tracking-wider text-[#9F7B38] uppercase">
                {hovered ? 'Previewing arrangement' : 'Selected arrangement'}
              </p>
              <h3 className="mt-1 text-2xl font-semibold text-[#10291F]">{activePreview.name}</h3>
              <div className="mt-3 flex aspect-4/3 w-full items-center justify-center overflow-hidden rounded-xl border border-[#E4DEC9] bg-white p-1.5">
                <img
                  src={`/assets/seating/${activePreview.image}.webp`}
                  alt={activePreview.name}
                  className="max-h-full max-w-full object-contain"
                />
              </div>
              <dl className="mt-4 space-y-2.5 text-sm text-[#36463D]">
                <div>
                  <dt className="font-semibold text-[#10291F]">Description</dt>
                  <dd>{activePreview.description}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-[#10291F]">Seating pattern</dt>
                  <dd>{activePreview.pattern}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-[#10291F]">Suitable for</dt>
                  <dd>{activePreview.suitableFor}</dd>
                </div>
                <div>
                  <dt className="font-semibold text-[#10291F]">Advantages &amp; considerations</dt>
                  <dd>{activePreview.tradeoffs}</dd>
                </div>
              </dl>
            </>
          ) : (
            <div className="py-10 text-center">
              <p className="text-xs font-semibold tracking-wider text-[#9F7B38] uppercase">Arrangement preview</p>
              <h3 className="mt-2 text-xl font-semibold text-[#10291F]">No arrangement selected yet</h3>
              <p className="mt-2 text-sm text-[#5C6860]">
                Choose a layout card on the left to select it, or hover over any card to preview its seating pattern and suitable events.
              </p>
            </div>
          )}
        </aside>
      </div>

      {venueCapacity && Number(guests) > venueCapacity && (
        <div className="mt-4 max-w-xl">
          <p className="rounded-r-xl border-l-4 border-[#C6A66A] bg-[#F5EFE2] px-3.5 py-2 text-sm text-[#2C3A32]">
            Requested {count(Number(guests), 'chair')}, while this venue holds {count(venueCapacity, 'person', 'people')}.
          </p>
        </div>
      )}

      <div className="mt-6 grid max-w-xl gap-4 sm:grid-cols-2">
        <Input
          ref={guestsRef}
          label="How many chairs do you need?"
          placeholder="Enter total chairs"
          type="number"
          min={1}
          max={1200}
          required
          value={guests}
          error={guestsError ?? undefined}
          onChange={(e) => { setGuests(e.target.value); setGuestsError(null); }}
          hint={people > 0 ? `Guests expected: ${people}. Add a few extra if needed.` : 'Enter how many total chairs to arrange.'}
        />
        {needsPerTable && (
          <div>
            <label htmlFor="chairs-per-table" className="mb-1.5 block text-sm font-semibold text-[#36463D]">
              Chairs per table
            </label>
            <select
              id="chairs-per-table"
              ref={perTableRef}
              required
              value={perTable}
              aria-invalid={perTableError && perTable !== 'custom' ? true : undefined}
              onChange={(e) => {
                const v = e.target.value;
                setPerTable(v);
                setPerTableError(null);
                if (v === 'custom') {
                  requestAnimationFrame(() => customPerTableRef.current?.focus());
                }
              }}
              className={`min-h-11 w-full rounded-xl border bg-white px-3.5 text-base text-[#10291F] focus:outline-none focus:ring-2 ${
                perTableError && perTable !== 'custom'
                  ? 'border-[#B83B2E] focus:border-[#B83B2E] focus:ring-[#F4D6D2]'
                  : 'border-[#CFC7B2] focus:border-[#193B2D] focus:ring-[#CBD8C6]'
              }`}
            >
              <option value="">Select number of chairs</option>
              {[4, 6, 8, 10, 12, 14].map((n) => (
                <option key={n} value={String(n)}>
                  {n} chairs per table
                </option>
              ))}
              <option value="custom">Enter custom number…</option>
            </select>
            {perTable === 'custom' && (
              <div className="mt-2.5">
                <Input
                  ref={customPerTableRef}
                  label="Custom chairs per table"
                  placeholder="Enter a number (2–30)"
                  type="number"
                  min={2}
                  max={30}
                  step={1}
                  required
                  value={customPerTable}
                  error={perTableError ?? undefined}
                  onChange={(e) => { setCustomPerTable(e.target.value); setPerTableError(null); }}
                  hint="Enter any count from 2 to 30."
                />
              </div>
            )}
            {perTable !== 'custom' && (perTableError ? (
              <p role="alert" className="mt-1 text-xs font-medium text-[#9A342B]">{perTableError}</p>
            ) : (
              <p className="mt-1 text-sm text-[#5C6860]">Choose a preset or select “Enter custom number…”.</p>
            ))}
          </div>
        )}
      </div>

      <div className="mt-6 flex flex-wrap gap-3">
        <Button type="submit" size="lg" busy={busy}>Set up this room</Button>
        {onEmpty && <Button size="lg" variant="ghost" onClick={onEmpty}>I want to place every table myself</Button>}
      </div>

      <Modal open={modalStyle !== null} onClose={() => setModalStyle(null)} title={modalStyle?.name ?? ''} wide>
        {modalStyle && (
          <div className="space-y-4">
            <div className="flex max-h-[52dvh] items-center justify-center overflow-hidden rounded-2xl border border-[#E4DEC9] bg-white p-2">
              <img
                src={`/assets/seating/${modalStyle.image}.webp`}
                alt={modalStyle.name}
                className="max-h-[48dvh] w-auto max-w-full object-contain"
              />
            </div>
            <div className="space-y-2 text-base text-[#36463D]">
              <p><strong>Description:</strong> {modalStyle.description}</p>
              <p><strong>Seating pattern:</strong> {modalStyle.pattern}</p>
              <p><strong>Suitable for:</strong> {modalStyle.suitableFor}</p>
              <p><strong>Advantages &amp; considerations:</strong> {modalStyle.tradeoffs}</p>
            </div>
            <div className="flex justify-end gap-2 border-t border-[#E4DEC9] pt-3">
              <Button variant="ghost" onClick={() => setModalStyle(null)}>Close</Button>
              <Button
                onClick={() => {
                  setStyle(modalStyle.value);
                  setStyleError(null);
                  setGuestsError(null);
                  setPerTableError(null);
                  setModalStyle(null);
                }}
              >
                Use this arrangement
              </Button>
            </div>
          </div>
        )}
      </Modal>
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

function ProposedArrangementModal({
  proposed,
  currentRoom,
  guests,
  seats,
  applying,
  onClose,
  onCancel,
  onApply,
}: {
  proposed: PlanResult | null;
  currentRoom: Room;
  guests: Map<string, Guest>;
  seats: Map<string, { seat: Seat; table: RoomObject }>;
  applying: boolean;
  onClose: () => void;
  onCancel: () => void;
  onApply: () => void;
}) {
  if (!proposed) {
    return <Modal open={false} onClose={onClose} title="" wide>{null}</Modal>;
  }
  const currentSeatByGuest = new Map<string, string>();
  for (const [seatId, guestId] of Object.entries(currentRoom.assignments)) {
    currentSeatByGuest.set(guestId, seatId);
  }
  const proposedAssignments = proposed.assignments ?? [];
  const movedEntries: { guestName: string; fromTable: string; toTable: string }[] = [];
  const newlySeatedEntries: { guestName: string; toTable: string }[] = [];
  for (const a of proposedAssignments) {
    const oldSeatId = currentSeatByGuest.get(a.guestId);
    if (!oldSeatId) {
      newlySeatedEntries.push({ guestName: a.guestName, toTable: a.objectLabel });
    } else if (oldSeatId !== a.seatId) {
      const oldTable = seats.get(oldSeatId)?.table.label ?? 'Previous seat';
      if (oldTable !== a.objectLabel) {
        movedEntries.push({ guestName: a.guestName, fromTable: oldTable, toTable: a.objectLabel });
      }
    }
  }
  const unassigned = proposed.unassignedGuests ?? [];
  const partialOrConflict = proposed.status === 'INFEASIBLE' || unassigned.length > 0 || proposed.stillOpen.length > 0 || proposed.problems.length > 0;
  const canApply = proposedAssignments.length > 0 && (proposed.status === 'OPTIMAL' || proposed.status === 'FEASIBLE');
  const why = new Map((proposed.report?.moves ?? []).map((m) => [m.name + m.toTable, m.reason]));

  return (
    <Modal open={true} onClose={onClose} title="Review proposed seating arrangement" wide>
      <div className="space-y-4 text-sm text-[#36463D]">
        <Notice tone={partialOrConflict ? 'wait' : 'good'}>
          {partialOrConflict
            ? `Your existing seating arrangement is still safely preserved. Here is the best valid proposed arrangement (${proposed.assignedCount} of ${proposed.totalGuests} guests seated); review any unresolved constraints before applying.`
            : `Preview ready: ${proposed.assignedCount} of ${proposed.totalGuests} guests seated. Your current arrangement has not been modified yet.`}
        </Notice>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] p-3">
            <p className="text-xs font-semibold text-[#5C6860] uppercase">Guests moved</p>
            <p className="mt-1 text-xl font-semibold text-[#10291F]">{movedEntries.length}</p>
          </div>
          <div className="rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] p-3">
            <p className="text-xs font-semibold text-[#5C6860] uppercase">Newly seated</p>
            <p className="mt-1 text-xl font-semibold text-[#10291F]">{newlySeatedEntries.length}</p>
          </div>
          <div className="rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] p-3">
            <p className="text-xs font-semibold text-[#5C6860] uppercase">Unassigned</p>
            <p className="mt-1 text-xl font-semibold text-[#10291F]">{unassigned.length}</p>
          </div>
        </div>

        {movedEntries.length > 0 && (
          <div>
            <h3 className="font-semibold text-[#10291F]">Guests changing tables ({movedEntries.length})</h3>
            <ul className="mt-1.5 max-h-36 space-y-1 overflow-y-auto rounded-xl border border-[#E4DEC9] bg-white p-2.5">
              {movedEntries.slice(0, 20).map((m) => (
                <li key={`${m.guestName}-${m.toTable}`}>
                  {why.get(m.guestName + m.toTable) ?? <><strong>{m.guestName}</strong>: {m.fromTable} &rarr; {m.toTable}</>}
                </li>
              ))}
              {movedEntries.length > 20 && <li className="text-[#5C6860]">and {movedEntries.length - 20} more…</li>}
            </ul>
          </div>
        )}

        {newlySeatedEntries.length > 0 && (
          <div>
            <h3 className="font-semibold text-[#10291F]">Newly seated guests ({newlySeatedEntries.length})</h3>
            <ul className="mt-1.5 max-h-32 space-y-1 overflow-y-auto rounded-xl border border-[#E4DEC9] bg-white p-2.5">
              {newlySeatedEntries.slice(0, 15).map((n) => (
                <li key={`${n.guestName}-${n.toTable}`}>
                  <strong>{n.guestName}</strong> &rarr; {n.toTable}
                </li>
              ))}
              {newlySeatedEntries.length > 15 && <li className="text-[#5C6860]">and {newlySeatedEntries.length - 15} more…</li>}
            </ul>
          </div>
        )}

        {proposed.report && <div className="rounded-xl border border-[#E4DEC9] bg-white p-3"><PlanReport report={{ ...proposed.report, moves: [] }} /></div>}

        {(proposed.stillOpen.length > 0 || proposed.problems.length > 0 || unassigned.length > 0) && (
          <div className="rounded-xl border border-[#E3CE9E] bg-[#FFFDF7] p-3">
            <h3 className="font-semibold text-[#9B4817]">Constraints &amp; capacity notices requiring review</h3>
            {proposed.problems.length > 0 && (
              <ul className="mt-1.5 list-disc pl-5">
                {proposed.problems.map((p) => (
                  <li key={`${p.code}-${p.message}`}>
                    {p.message}
                    {p.guests.length > 0 && ` (${p.guests.map((gid) => guests.get(gid)?.name ?? gid).slice(0, 4).join(', ')})`}
                  </li>
                ))}
              </ul>
            )}
            {proposed.stillOpen.length > 0 && (
              <ul className="mt-1.5 list-disc pl-5">
                {proposed.stillOpen.map((s) => <li key={s}>{s}</li>)}
              </ul>
            )}
            {unassigned.length > 0 && (
              <p className="mt-1.5">
                <strong>Remaining without a seat ({unassigned.length}):</strong> {unassigned.map((u) => u.name).slice(0, 12).join(', ')}{unassigned.length > 12 ? '…' : ''}
              </p>
            )}
          </div>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#E4DEC9] pt-3">
          <Button variant="secondary" disabled={applying} onClick={onCancel}>Keep Current Seating</Button>
          <Button disabled={!canApply || applying} busy={applying} onClick={onApply}>
            Confirm &amp; Apply Proposed Arrangement
          </Button>
        </div>
      </div>
    </Modal>
  );
}
