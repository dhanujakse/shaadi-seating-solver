import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Minus, Plus, Trash2 } from 'lucide-react';
import { COUPLE, familyOf, kindOf, lookOf, seatPoint, stageOf, WARM } from '../room';
import type { Guest, Room, RoomObject } from '../types';
import type { Focus, Point, Walk, Walks } from '../walks';
import { Figure } from './Character';

const PLAIN_FILL: Partial<Record<RoomObject['type'], string>> = {
  stage: '#F1E3C6', mandap_or_focal: '#F1E3C6', entrance: '#DCEAE0', exit: '#DCEAE0', aisle: '#F5E7E3', buffet: '#F8E6CF', heater: '#F6D59D', restroom: '#D5E1F3',
  comfort_zone: '#E4EFE7', parking_zone: '#E3E7EE',
};

const AREA_TYPES = new Set<RoomObject['type']>(['comfort_zone', 'parking_zone', 'aisle']);

type AlignmentGuide =
  | { axis: 'x'; coord: number; from: number; to: number; kind: 'center' | 'edge' }
  | { axis: 'y'; coord: number; from: number; to: number; kind: 'center' | 'edge' };

type ClearanceLine = {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  gap: number;
  status: 'good' | 'tight' | 'overlap';
  otherLabel: string;
};

type DragGuideState = {
  id: string;
  x: number;
  y: number;
  guides: AlignmentGuide[];
  clearances: ClearanceLine[];
  overlapIds: Set<string>;
};

const GOOD_GAP = 22;

function computeDragGuides(moving: RoomObject, rawX: number, rawY: number, others: RoomObject[], canvasW: number): DragGuideState {
  const snapDist = 11;
  const maxX = Math.max(0, canvasW - moving.width);
  let x = Math.max(0, Math.min(maxX, rawX));
  let y = Math.max(0, rawY);

  const guides: AlignmentGuide[] = [];
  const mCx = x + moving.width / 2;
  const mCy = y + moving.height / 2;

  // 1. Snap X (center-to-center, canvas center, or edge-to-edge)
  let bestDx: { diff: number; snapX: number; coord: number; from: number; to: number; kind: 'center' | 'edge' } | null = null;
  const tryX = (targetCoord: number, myOffset: number, minY: number, maxY: number, kind: 'center' | 'edge') => {
    const diff = targetCoord - (x + myOffset);
    if (Math.abs(diff) <= snapDist && (!bestDx || Math.abs(diff) < Math.abs(bestDx.diff))) {
      bestDx = { diff, snapX: x + diff, coord: targetCoord, from: minY, to: maxY, kind };
    }
  };
  tryX(canvasW / 2, moving.width / 2, Math.min(y, 20), y + moving.height, 'center');
  for (const o of others) {
    if (o.objectId === moving.objectId || AREA_TYPES.has(o.type)) continue;
    const minY = Math.min(y, o.y) - 14;
    const maxY = Math.max(y + moving.height, o.y + o.height) + 14;
    tryX(o.x + o.width / 2, moving.width / 2, minY, maxY, 'center');
    tryX(o.x, 0, minY, maxY, 'edge');
    tryX(o.x + o.width, moving.width, minY, maxY, 'edge');
  }
  if (bestDx) {
    x = Math.max(0, (bestDx as { snapX: number }).snapX);
    const chosen = bestDx as { coord: number; from: number; to: number; kind: 'center' | 'edge' };
    guides.push({ axis: 'x', coord: chosen.coord, from: chosen.from, to: chosen.to, kind: chosen.kind });
    // Also include any other aligned pieces along that same vertical line
    for (const o of others) {
      if (o.objectId === moving.objectId || AREA_TYPES.has(o.type)) continue;
      if (Math.abs(o.x + o.width / 2 - chosen.coord) < 2 || Math.abs(o.x - chosen.coord) < 2 || Math.abs(o.x + o.width - chosen.coord) < 2) {
        guides[guides.length - 1].from = Math.min(guides[guides.length - 1].from, o.y - 14);
        guides[guides.length - 1].to = Math.max(guides[guides.length - 1].to, o.y + o.height + 14);
      }
    }
  } else {
    x = Math.max(0, Math.round(x / 10) * 10);
  }

  // 2. Snap Y (center-to-center or edge-to-edge)
  let bestDy: { diff: number; snapY: number; coord: number; from: number; to: number; kind: 'center' | 'edge' } | null = null;
  const tryY = (targetCoord: number, myOffset: number, minX: number, maxX2: number, kind: 'center' | 'edge') => {
    const diff = targetCoord - (y + myOffset);
    if (Math.abs(diff) <= snapDist && (!bestDy || Math.abs(diff) < Math.abs(bestDy.diff))) {
      bestDy = { diff, snapY: y + diff, coord: targetCoord, from: minX, to: maxX2, kind };
    }
  };
  for (const o of others) {
    if (o.objectId === moving.objectId || AREA_TYPES.has(o.type)) continue;
    const minX = Math.min(x, o.x) - 14;
    const maxX2 = Math.max(x + moving.width, o.x + o.width) + 14;
    tryY(o.y + o.height / 2, moving.height / 2, minX, maxX2, 'center');
    tryY(o.y, 0, minX, maxX2, 'edge');
    tryY(o.y + o.height, moving.height, minX, maxX2, 'edge');
  }
  if (bestDy) {
    y = Math.max(0, (bestDy as { snapY: number }).snapY);
    const chosen = bestDy as { coord: number; from: number; to: number; kind: 'center' | 'edge' };
    guides.push({ axis: 'y', coord: chosen.coord, from: chosen.from, to: chosen.to, kind: chosen.kind });
    for (const o of others) {
      if (o.objectId === moving.objectId || AREA_TYPES.has(o.type)) continue;
      if (Math.abs(o.y + o.height / 2 - chosen.coord) < 2 || Math.abs(o.y - chosen.coord) < 2 || Math.abs(o.y + o.height - chosen.coord) < 2) {
        guides[guides.length - 1].from = Math.min(guides[guides.length - 1].from, o.x - 14);
        guides[guides.length - 1].to = Math.max(guides[guides.length - 1].to, o.x + o.width + 14);
      }
    }
  } else {
    y = Math.max(0, Math.round(y / 10) * 10);
  }

  // Also show guide if center matches canvas or another piece even after grid snap
  void mCx;
  void mCy;

  // 3. Overlap & good seating clearance checks against neighboring solid pieces
  const overlapIds = new Set<string>();
  const clearances: ClearanceLine[] = [];
  const x2 = x + moving.width;
  const y2 = y + moving.height;
  let nearestH: ClearanceLine | null = null;
  let nearestV: ClearanceLine | null = null;

  for (const o of others) {
    if (o.objectId === moving.objectId || AREA_TYPES.has(o.type)) continue;
    const ox2 = o.x + o.width;
    const oy2 = o.y + o.height;
    const gapX = Math.max(o.x - x2, x - ox2);
    const gapY = Math.max(o.y - y2, y - oy2);
    const overlapsX = gapX < 0;
    const overlapsY = gapY < 0;

    if (overlapsX && overlapsY) {
      overlapIds.add(o.objectId);
      clearances.push({
        x1: x + moving.width / 2,
        y1: y + moving.height / 2,
        x2: o.x + o.width / 2,
        y2: o.y + o.height / 2,
        gap: Math.min(gapX, gapY),
        status: 'overlap',
        otherLabel: o.label || 'another item',
      });
      continue;
    }

    // Horizontal neighbor (overlapping Y span)
    if (overlapsY && gapX >= 0 && gapX <= 190) {
      const midY = (Math.max(y, o.y) + Math.min(y2, oy2)) / 2;
      const line: ClearanceLine = {
        x1: x2 <= o.x ? x2 : ox2,
        y1: midY,
        x2: x2 <= o.x ? o.x : x,
        y2: midY,
        gap: gapX,
        status: gapX >= GOOD_GAP ? 'good' : 'tight',
        otherLabel: o.label || 'table',
      };
      if (!nearestH || gapX < nearestH.gap) nearestH = line;
    }

    // Vertical neighbor (overlapping X span — e.g. dragging behind/in front of a table)
    if (overlapsX && gapY >= 0 && gapY <= 190) {
      const midX = (Math.max(x, o.x) + Math.min(x2, ox2)) / 2;
      const line: ClearanceLine = {
        x1: midX,
        y1: y2 <= o.y ? y2 : oy2,
        x2: midX,
        y2: y2 <= o.y ? o.y : y,
        gap: gapY,
        status: gapY >= GOOD_GAP ? 'good' : 'tight',
        otherLabel: o.label || 'table',
      };
      if (!nearestV || gapY < nearestV.gap) nearestV = line;
    }
  }
  if (nearestH) clearances.push(nearestH);
  if (nearestV) clearances.push(nearestV);

  return { id: moving.objectId, x, y, guides, clearances, overlapIds };
}

const Piece = memo(function Piece({ o, taken, selected, overlapWarning, seatId, editing, choosing, clientToSvg, draggingOverTrash, isOverTrash, computeLivePos, onDragGuide, onDragState, onPick, onSeat, onMove, onDropDelete }: {
  o: RoomObject; taken: string; selected: boolean; overlapWarning: boolean; seatId: string | null; editing: boolean; choosing: boolean;
  clientToSvg: (clientX: number, clientY: number) => { x: number; y: number };
  draggingOverTrash: boolean; isOverTrash: (clientX: number, clientY: number) => boolean;
  computeLivePos: (o: RoomObject, rawX: number, rawY: number) => { x: number; y: number };
  onDragGuide: (moving: RoomObject | null, rawX: number, rawY: number) => void;
  onDragState: (id: string | null, overTrash: boolean) => void;
  onPick: (id: string) => void; onSeat: (seatId: string, objectId: string) => void; onMove: (id: string, x: number, y: number) => void;
  onDropDelete?: (id: string) => void;
}) {
  const [shift, setShift] = useState<{ x: number; y: number } | null>(null);
  const dragRef = useRef<{ startClientX: number; startClientY: number; startSvgX: number; startSvgY: number; active: boolean } | null>(null);
  const full = new Set(taken.split(' '));
  const seated = o.seats.filter((s) => full.has(s.seatId)).length;
  const isTable = o.seats.length > 0;
  const round = o.type === 'round_table';
  const line = overlapWarning ? '#B83B2E' : selected ? '#193B2D' : '#C6A66A';
  const open = isTable && !WARM.includes(o.comfortType);
  const area = o.type === 'comfort_zone' || o.type === 'parking_zone' || o.type === 'aisle';
  // Long tables have chairs on both sides, so the table top itself is narrower
  const inset = o.type === 'rect_table' ? 26 : o.type === 'square_table' ? 28 : 0;

  return (
    <g
      transform={`translate(${o.x + (shift?.x ?? 0)} ${o.y + (shift?.y ?? 0)}) rotate(${o.rotation})`}
      data-piece={o.label}
      style={{ cursor: editing ? 'grab' : 'pointer', touchAction: editing ? 'none' : undefined, opacity: draggingOverTrash ? 0.55 : 1 }}
      onPointerDown={(e) => {
        e.stopPropagation();
        onPick(o.objectId);
        if (editing) {
          e.preventDefault();
          const pt = clientToSvg(e.clientX, e.clientY);
          dragRef.current = { startClientX: e.clientX, startClientY: e.clientY, startSvgX: pt.x, startSvgY: pt.y, active: false };
        }
      }}
      onPointerMove={editing ? (e) => {
        const d = dragRef.current;
        if (!d) return;
        if (!d.active && Math.hypot(e.clientX - d.startClientX, e.clientY - d.startClientY) < 4) return; // still a tap: holding on now would swallow taps on chairs
        if (!d.active) {
          d.active = true;
          try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* ignore on synthetic events */ }
        }
        const cur = clientToSvg(e.clientX, e.clientY);
        const rawX = o.x + (cur.x - d.startSvgX);
        const rawY = o.y + (cur.y - d.startSvgY);
        const snapped = computeLivePos(o, rawX, rawY);
        setShift({ x: snapped.x - o.x, y: snapped.y - o.y });
        onDragGuide(o, rawX, rawY);
        onDragState(o.objectId, isOverTrash(e.clientX, e.clientY));
      } : undefined}
      onPointerUp={editing ? (e) => {
        const d = dragRef.current;
        dragRef.current = null;
        const wasDragging = Boolean(d?.active);
        if (wasDragging) {
          try { e.currentTarget.releasePointerCapture(e.pointerId); } catch { /* ignore */ }
        }
        const cur = d ? clientToSvg(e.clientX, e.clientY) : null;
        const dxSvg = d && cur ? cur.x - d.startSvgX : shift?.x ?? 0;
        const dySvg = d && cur ? cur.y - d.startSvgY : shift?.y ?? 0;
        const droppedInTrash = wasDragging && isOverTrash(e.clientX, e.clientY);
        onDragState(null, false);
        onDragGuide(null, 0, 0);
        setShift(null);
        if (droppedInTrash && onDropDelete) {
          onDropDelete(o.objectId);
          return;
        }
        if (wasDragging) {
          const finalPos = computeLivePos(o, o.x + dxSvg, o.y + dySvg);
          onMove(o.objectId, finalPos.x, finalPos.y);
        }
      } : undefined}
      onPointerCancel={() => { onDragState(null, false); onDragGuide(null, 0, 0); dragRef.current = null; setShift(null); }}
    >
      {(selected || overlapWarning) && (round
        ? <circle cx={o.width / 2} cy={o.height / 2} r={o.width / 2 - 19} fill="none" stroke={overlapWarning ? '#B83B2E' : '#C6A66A'} strokeWidth={2.5} strokeDasharray="5 3" pointerEvents="none" />
        : <rect x={(inset && o.type === 'square_table' ? inset : 0) - 5} y={inset - 5} width={o.width - (o.type === 'square_table' ? inset * 2 : 0) + 10} height={o.height - inset * 2 + 10} rx={area ? 14 : 12} fill="none" stroke={overlapWarning ? '#B83B2E' : '#C6A66A'} strokeWidth={2.5} strokeDasharray="5 3" pointerEvents="none" />
      )}
      {round
        ? <circle cx={o.width / 2} cy={o.height / 2} r={o.width / 2 - 26} fill={open ? '#F4EEE0' : '#E7EFE5'} stroke={line} strokeWidth={selected ? 3 : 1.5} />
        : <rect x={inset && o.type === 'square_table' ? inset : 0} y={inset} width={o.width - (o.type === 'square_table' ? inset * 2 : 0)} height={o.height - inset * 2} rx={area ? 10 : 8}
            fill={isTable ? (o.type === 'chair' ? 'transparent' : open ? '#F4EEE0' : '#E7EFE5') : PLAIN_FILL[o.type] ?? '#EDE6D6'} fillOpacity={area ? 0.65 : 1}
            stroke={o.type === 'chair' && !selected ? '#DDD5C0' : line} strokeWidth={selected ? 3 : 1.3} strokeDasharray={area ? '6 4' : undefined} />}
      {o.label && (
        <text x={o.width / 2} y={o.type === 'chair' || o.type === 'sofa' || o.type === 'armchair' ? -5 : o.height / 2 - (isTable ? 1 : -5)} textAnchor="middle" fontSize={isTable ? 12 : 14} fontWeight={600} fill="#10291F" pointerEvents="none">
          {o.label}
        </text>
      )}
      {o.type === 'restroom' && (
        <g transform={`translate(${o.width / 2} ${o.height / 2 - 20})`} pointerEvents="none">
          <rect x={-17} y={-11} width={34} height={20} rx={5} fill="#2F4F8F" /><text y={4} textAnchor="middle" fontSize={13} fontWeight={700} fill="#fff">WC</text>
          {o.wheelchairFriendly && <text y={43} textAnchor="middle" fontSize={17} fill="#2F4F8F">♿︎</text>}
          <title>{`${o.label}${o.wheelchairFriendly ? ', wheelchair-friendly' : ''}`}</title>
        </g>
      )}
      {isTable && !['chair', 'sofa', 'armchair'].includes(o.type) && (
        <text x={o.width / 2} y={o.height / 2 + 13} textAnchor="middle" fontSize={11} fill="#4D5A52" pointerEvents="none">{seated} of {o.seats.length}</text>
      )}
      {o.seats.map((s) => (
        <g key={s.seatId} data-seat={s.seatId} data-empty={!full.has(s.seatId) || undefined} transform={`translate(${s.relX} ${s.relY})`} style={{ cursor: 'pointer' }}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); onSeat(s.seatId, o.objectId); }}>
          <circle r={14} fill="transparent" />
          {choosing && !full.has(s.seatId) && <circle r={15} fill="#3E7B5C" fillOpacity={0.28} />}
          <circle r={10.5} fill={s.isAccessible ? '#E4E9FB' : '#fff'} stroke={seatId === s.seatId ? '#9F7B38' : s.isAccessible ? '#4357A8' : s.reservedForGuestId ? '#C6A66A' : '#A9A491'} strokeWidth={seatId === s.seatId ? 4 : 1.3} />
          {s.isAccessible && <text y={4} textAnchor="middle" fontSize={11} fill="#4357A8">♿︎</text>}
          <title>{`${s.label}${s.isAccessible ? ', wheelchair-friendly' : ''}${s.reservedForGuestId ? ', reserved' : ''}`}</title>
        </g>
      ))}
    </g>
  );
});

const Person = memo(function Person({ guest, host, x, y, label, walk, startedAt, state, table, onPick }: {
  guest: Guest; host: boolean; x: number; y: number; label: { x: number; y: number; side: 'start' | 'middle' | 'end'; size: number } | null;
  walk: Walk | undefined; startedAt: number; state: 'plain' | 'selected' | 'family' | 'faded'; table: string; onPick: (guestId: string) => void;
}) {
  const ref = useRef<SVGGElement>(null);
  const [walking, setWalking] = useState(false);
  const look = useMemo(() => lookOf(guest, host), [guest, host]);

  useLayoutEffect(() => {
    if (!walk || !ref.current) return;
    const delay = walk.delay - (performance.now() - startedAt);
    if (delay + walk.duration <= 0) return;
    setWalking(true);
    const steps = walk.points.map((p, i) => ({ transform: `translate(${p.x}px, ${p.y}px)`, offset: walk.at[i] }));
    const path = ref.current.animate(steps, { duration: walk.duration, delay, fill: 'backwards' });
    const appear = ref.current.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 250, delay, fill: 'backwards' });
    path.onfinish = () => setWalking(false);
    return () => { path.cancel(); appear.cancel(); setWalking(false); };
  }, [walk, startedAt]);

  return (
    <g ref={ref} className="person" style={{ transform: `translate(${x}px, ${y}px)`, cursor: 'pointer', opacity: state === 'faded' ? 0.18 : 1 }}
      data-person={guest.name} data-id={guest.guestId} data-kind={kindOf(guest)} data-state={state} data-walking={walking || undefined} onClick={() => onPick(guest.guestId)}>
      <title>{`${guest.name}, ${kindOf(guest)}${guest.familyGroupName ? `, ${guest.familyGroupName}` : ''} (${table})`}</title>
      {(state === 'selected' || state === 'family') && <circle r={state === 'selected' ? 19 : 16} cy={-3} fill="#F3D98F" fillOpacity={0.75} stroke="#9F7B38" strokeWidth={state === 'selected' ? 3.5 : 1.5} />}
      <Figure look={look} walking={walking} />
      {label && !walking && <text x={label.x} y={label.y} textAnchor={label.side} fontSize={label.size} fontWeight={700} fill="#10291F" stroke="#FBF8F1" strokeWidth={label.size / 3.5} paintOrder="stroke" pointerEvents="none">{guest.name.split(' ')[0]}</text>}
    </g>
  );
});

export default function RoomMap({ room, guests, hosts, editing, choosing, walks, focus, way, selectedPiece, selectedSeat, selectedGuest, onPickPiece, onPickSeat, onPickGuest, onMovePiece, onDropGuest, onDropDelete }: {
  room: Room; guests: Map<string, Guest>; hosts: Set<string>; editing: boolean; choosing: boolean; walks: Walks | null; focus: Focus | null; way: Point[] | null;
  selectedPiece: string | null; selectedSeat: string | null; selectedGuest: string | null;
  onPickPiece: (id: string | null) => void; onPickSeat: (seatId: string, objectId: string) => void; onPickGuest: (guestId: string) => void;
  onMovePiece: (id: string, x: number, y: number) => void; onDropGuest: (guestId: string, seatId: string) => void;
  onDropDelete?: (id: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const trashRef = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [dragTrash, setDragTrash] = useState<{ id: string | null; over: boolean }>({ id: null, over: false });
  const [dragGuides, setDragGuides] = useState<DragGuideState | null>(null);
  const objectsRef = useRef(room.objects);
  objectsRef.current = room.objects;
  const isOverTrash = useCallback((clientX: number, clientY: number) => {
    const rect = trashRef.current?.getBoundingClientRect();
    if (!rect) return false;
    const pad = 8;
    return clientX >= rect.left - pad && clientX <= rect.right + pad && clientY >= rect.top - pad && clientY <= rect.bottom + pad;
  }, []);
  const handleDragState = useCallback((id: string | null, over: boolean) => {
    setDragTrash((prev) => (prev.id === id && prev.over === over ? prev : { id, over }));
  }, []);
  const dimsRef = useRef({ w: room.canvasWidth, h: room.canvasHeight });
  dimsRef.current = { w: room.canvasWidth, h: room.canvasHeight };
  const computeLivePos = useCallback((moving: RoomObject, rawX: number, rawY: number) => {
    const g = computeDragGuides(moving, rawX, rawY, objectsRef.current, dimsRef.current.w);
    return { x: g.x, y: g.y };
  }, []);
  const handleDragGuide = useCallback((moving: RoomObject | null, rawX: number, rawY: number) => {
    if (!moving) {
      setDragGuides(null);
      return;
    }
    setDragGuides(computeDragGuides(moving, rawX, rawY, objectsRef.current, dimsRef.current.w));
  }, []);
  const clientToSvg = useRef((clientX: number, clientY: number) => {
    const rect = svg.current?.getBoundingClientRect();
    if (!rect || rect.width === 0 || rect.height === 0) return { x: clientX, y: clientY };
    return {
      x: ((clientX - rect.left) / rect.width) * dimsRef.current.w,
      y: ((clientY - rect.top) / rect.height) * dimsRef.current.h,
    };
  }).current;

  const { people, sorted } = useMemo(() => {
    const spots: { guest: Guest; x: number; y: number; table: string; side: { x: number; y: number; side: 'start' | 'middle' | 'end' } }[] = [];
    for (const o of room.objects) {
      o.seats.forEach((s, i) => {
        const guest = guests.get(room.assignments[s.seatId]);
        if (!guest) return;
        // Names go on the outside of the table; in a row they take turns above and below
        const [dx, dy] = [s.relX - o.width / 2, s.relY - o.height / 2];
        const row = !o.type.endsWith('_table');
        const side = row || Math.abs(dx) < o.width * 0.12 || o.type === 'rect_table'
          ? { x: 0, y: (row ? i % 2 === 0 : dy < 0) ? -24 : 26, side: 'middle' as const }
          : { x: dx > 0 ? 18 : -18, y: dy * 0.12, side: dx > 0 ? ('start' as const) : ('end' as const) };
        spots.push({ guest, table: o.label, side, ...seatPoint(o, s) });
      });
    }
    spots.sort((a, b) => a.y - b.y || a.guest.guestId.localeCompare(b.guest.guestId)); // people in front cover those behind
    const layer = (o: RoomObject) => (['comfort_zone', 'parking_zone'].includes(o.type) ? 0 : o.type === 'aisle' ? 1 : 2);
    return { people: spots, sorted: [...room.objects].sort((a, b) => layer(a) - layer(b)) };
  }, [room, guests]);
  const family = selectedGuest && guests.has(selectedGuest) ? familyOf(guests.get(selectedGuest)!) : null;
  const stage = stageOf(room);

  const [target, setTarget] = useState<{ x: number; y: number } | null>(null);
  // On a phone a whole hall would be too small to tap, so start closer, at the entrance
  useLayoutEffect(() => {
    const width = box.current?.clientWidth ?? 0;
    if (!width || width > 600) return;
    const z = Math.min(5, (0.62 * room.canvasWidth) / width);
    if (z <= 1) return;
    setZoom(z);
    setTarget({ x: room.canvasWidth / 2, y: room.canvasHeight });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Come closer to the people who were looked up
  useEffect(() => {
    const spots = focus ? people.filter((p) => focus.who.has(p.guest.guestId)) : [];
    if (!spots.length) return;
    const width = box.current?.clientWidth || 800;
    setZoom(Math.min(5, Math.max(1, (1.25 * room.canvasWidth) / width)));
    setTarget({ x: spots.reduce((n, p) => n + p.x, 0) / spots.length, y: spots.reduce((n, p) => n + p.y, 0) / spots.length });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);
  // Show the whole way to the restroom
  useEffect(() => {
    if (!way) return;
    const [xs, ys] = [way.map((p) => p.x), way.map((p) => p.y)];
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const shape = (box.current?.clientHeight || 1) / (box.current?.clientWidth || 1);
    setZoom((z) => Math.max(1, Math.min(z, room.canvasWidth / (right - left + 160), (shape * room.canvasWidth) / (bottom - top + 160))));
    setTarget({ x: (left + right) / 2, y: (top + bottom) / 2 });
    if (window.innerWidth < 1024) box.current?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [way]);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el || !target || !svg.current) return;
    const k = svg.current.getBoundingClientRect().width / room.canvasWidth;
    el.scrollTo({ left: target.x * k - el.clientWidth / 2, top: target.y * k - el.clientHeight / 2, behavior: 'smooth' });
    setTarget(null);
  }, [target, zoom, room.canvasWidth]);
  const letter = Math.min(22, Math.max(11, (12.5 * room.canvasWidth) / ((box.current?.clientWidth || 800) * zoom))); // names stay readable when zoomed out

  return (
    <div className="relative max-sm:flex max-sm:flex-col-reverse max-sm:gap-2">
      <div ref={box} className="scroll-mt-20 max-h-[75dvh] overflow-auto rounded-2xl border border-[#DFD9C9] bg-[#F2ECE0]">
        <svg
          ref={svg}
          viewBox={`0 0 ${room.canvasWidth} ${room.canvasHeight}`}
          style={{ width: `${zoom * 100}%`, display: 'block', userSelect: 'none', touchAction: editing ? 'none' : 'pan-x pan-y' }}
          role="img"
          aria-label={`Room with ${room.objects.filter((o) => o.seats.length).length} tables and ${people.length} seated guests`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const target = e.target as Element;
            const sitting = target.closest('[data-id]')?.getAttribute('data-id'); // dropped on a person: they change places
            const seat = target.closest('[data-seat]')?.getAttribute('data-seat') ?? Object.keys(room.assignments).find((s) => room.assignments[s] === sitting);
            const id = e.dataTransfer.getData('text/plain');
            if (seat && guests.has(id)) onDropGuest(id, seat);
          }}
        >
          <rect width={room.canvasWidth} height={room.canvasHeight} fill="#FBF8F1" onPointerDown={() => onPickPiece(null)} />
          {sorted.map((o) => (
            <Piece
              key={o.objectId} o={o} taken={o.seats.filter((s) => room.assignments[s.seatId]).map((s) => s.seatId).join(' ')} selected={selectedPiece === o.objectId}
              overlapWarning={Boolean(dragGuides && (dragGuides.id === o.objectId ? dragGuides.overlapIds.size > 0 : dragGuides.overlapIds.has(o.objectId)))}
              seatId={o.seats.some((s) => s.seatId === selectedSeat) ? selectedSeat : null} editing={editing} choosing={choosing} clientToSvg={clientToSvg}
              draggingOverTrash={dragTrash.id === o.objectId && dragTrash.over} isOverTrash={isOverTrash}
              computeLivePos={computeLivePos} onDragGuide={handleDragGuide} onDragState={handleDragState}
              onPick={onPickPiece} onSeat={onPickSeat} onMove={onMovePiece} onDropDelete={onDropDelete}
            />
          ))}
          {editing && dragGuides && !dragTrash.over && (
            <g data-drag-guides pointerEvents="none">
              {dragGuides.guides.map((g, i) =>
                g.axis === 'x' ? (
                  <g key={`gx-${i}`}>
                    <line
                      x1={g.coord}
                      y1={g.from}
                      x2={g.coord}
                      y2={g.to}
                      stroke={g.kind === 'center' ? '#193B2D' : '#9F7B38'}
                      strokeWidth={1.8}
                      strokeDasharray="6 4"
                    />
                    <circle cx={g.coord} cy={g.from} r={3} fill={g.kind === 'center' ? '#193B2D' : '#9F7B38'} />
                    <circle cx={g.coord} cy={g.to} r={3} fill={g.kind === 'center' ? '#193B2D' : '#9F7B38'} />
                  </g>
                ) : (
                  <g key={`gy-${i}`}>
                    <line
                      x1={g.from}
                      y1={g.coord}
                      x2={g.to}
                      y2={g.coord}
                      stroke={g.kind === 'center' ? '#193B2D' : '#9F7B38'}
                      strokeWidth={1.8}
                      strokeDasharray="6 4"
                    />
                    <circle cx={g.from} cy={g.coord} r={3} fill={g.kind === 'center' ? '#193B2D' : '#9F7B38'} />
                    <circle cx={g.to} cy={g.coord} r={3} fill={g.kind === 'center' ? '#193B2D' : '#9F7B38'} />
                  </g>
                ),
              )}
              {dragGuides.clearances.map((c, i) => {
                const color = c.status === 'overlap' ? '#B83B2E' : c.status === 'tight' ? '#B3541E' : '#2F6B4F';
                const midX = (c.x1 + c.x2) / 2;
                const midY = (c.y1 + c.y2) / 2;
                const label = c.status === 'overlap' ? `Overlaps ${c.otherLabel}` : c.status === 'tight' ? 'Tight space' : 'Good seating space';
                const boxW = label.length * 6.5 + 14;
                return (
                  <g key={`cl-${i}`}>
                    <line
                      x1={c.x1}
                      y1={c.y1}
                      x2={c.x2}
                      y2={c.y2}
                      stroke={color}
                      strokeWidth={c.status === 'overlap' ? 2.2 : 1.8}
                      strokeDasharray={c.status === 'overlap' ? '4 3' : '3 3'}
                    />
                    <circle cx={c.x1} cy={c.y1} r={3.5} fill={color} />
                    <circle cx={c.x2} cy={c.y2} r={3.5} fill={color} />
                    <rect
                      x={midX - boxW / 2}
                      y={midY - 10}
                      width={boxW}
                      height={20}
                      rx={10}
                      fill={c.status === 'overlap' ? '#F9ECEA' : c.status === 'tight' ? '#F8EFD9' : '#E9F0E6'}
                      stroke={color}
                      strokeWidth={1}
                    />
                    <text x={midX} y={midY + 4} textAnchor="middle" fontSize={11} fontWeight={600} fill={color}>
                      {label}
                    </text>
                  </g>
                );
              })}
            </g>
          )}
          {!editing && stage && COUPLE.map((look, i) => <g key={look.clothes} transform={`translate(${stage.x + (i ? 92 : -92)} ${stage.y + 4}) scale(1.35)`} pointerEvents="none"><Figure look={look} /></g>)}
          {!editing && people.map((p) => {
            const id = p.guest.guestId;
            const mine = family !== null && familyOf(p.guest) === family;
            return (
              <Person key={id} guest={p.guest} host={hosts.has(familyOf(p.guest))} x={p.x} y={p.y} table={p.table} walk={walks?.by.get(id)} startedAt={walks?.startedAt ?? 0} onPick={onPickGuest}
                state={selectedGuest === id ? 'selected' : mine ? 'family' : family && !choosing ? 'faded' : 'plain'} label={mine ? { ...p.side, size: letter } : null} />
            );
          })}
          {!editing && way && (
            <g data-way pointerEvents="none" fill="none" strokeLinecap="round" strokeLinejoin="round">
              <polyline points={way.map((p) => `${p.x},${p.y}`).join(' ')} stroke="#fff" strokeWidth={9} />
              <polyline className="way" points={way.map((p) => `${p.x},${p.y}`).join(' ')} stroke="#2F4F8F" strokeWidth={5} strokeDasharray="2 11" />
            </g>
          )}
        </svg>
      </div>
      {editing && onDropDelete && (
        <div
          ref={trashRef}
          data-trash-zone
          aria-label="Drop seating element here to delete"
          className={`pointer-events-none flex items-center gap-2 rounded-2xl border-2 px-4 py-2.5 text-sm font-semibold transition-all max-sm:self-end sm:absolute sm:right-3 sm:bottom-3 sm:z-20 ${
            dragTrash.over
              ? 'scale-110 border-[#8A2F27] bg-[#F9ECEA] text-[#8A2F27] ring-4 ring-[#8A2F27]/20 shadow-xl'
              : dragTrash.id
                ? 'scale-105 border-[#C6A66A] bg-[#FFF8EB] text-[#10291F] shadow-md'
                : 'border-dashed border-[#CFC7B2] bg-[#FBF8F1]/92 text-[#5C6860] shadow-xs'
          }`}
        >
          <Trash2 className={`h-4 w-4 shrink-0 ${dragTrash.over ? 'animate-bounce' : ''}`} aria-hidden />
          <span>{dragTrash.over ? 'Drop to delete' : dragTrash.id ? 'Drop here to delete' : 'Drag here to delete'}</span>
        </div>
      )}
      <div className="flex overflow-hidden max-sm:self-end sm:absolute sm:top-3 sm:right-3 rounded-xl border border-[#CFC7B2] bg-white shadow-sm">
        <button type="button" aria-label="Zoom out" disabled={zoom <= 1} className="cursor-pointer p-2.5 hover:bg-[#F2ECE0] disabled:opacity-40" onClick={() => setZoom((z) => Math.max(1, z / 1.5))}><Minus className="h-5 w-5" /></button>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 5} className="cursor-pointer border-l border-[#E4DEC9] p-2.5 hover:bg-[#F2ECE0] disabled:opacity-40" onClick={() => setZoom((z) => Math.min(5.1, z * 1.5))}><Plus className="h-5 w-5" /></button>
      </div>
    </div>
  );
}
