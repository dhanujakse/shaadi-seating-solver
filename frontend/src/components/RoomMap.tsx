import React, { memo, useMemo, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { clothesOf, door, hash, seatPoint, WARM } from '../room';
import type { Guest, Room, RoomObject } from '../types';

const SKIN = ['#F3CFB6', '#E5B490', '#C98F68', '#9D6744', '#7A4D31'];
const PLAIN_FILL: Partial<Record<RoomObject['type'], string>> = {
  stage: '#F1E3C6', mandap_or_focal: '#F1E3C6', entrance: '#DCEAE0', exit: '#DCEAE0', aisle: '#F5E7E3', buffet: '#F8E6CF', heater: '#F6D59D',
  comfort_zone: '#E4EFE7', parking_zone: '#E3E7EE',
};

const Piece = memo(function Piece({ o, taken, selected, seatId, editing, unit, onPick, onSeat, onMove }: {
  o: RoomObject; taken: string; selected: boolean; seatId: string | null; editing: boolean; unit: () => number;
  onPick: (id: string) => void; onSeat: (seatId: string, objectId: string) => void; onMove: (id: string, x: number, y: number) => void;
}) {
  const [shift, setShift] = useState<{ x: number; y: number } | null>(null);
  const from = useRef<{ x: number; y: number } | null>(null);
  const full = new Set(taken.split(' '));
  const seated = o.seats.filter((s) => full.has(s.seatId)).length;
  const isTable = o.seats.length > 0;
  const round = o.type === 'round_table';
  const line = selected ? '#193B2D' : '#C6A66A';
  const open = isTable && !WARM.includes(o.comfortType);
  const area = o.type === 'comfort_zone' || o.type === 'parking_zone' || o.type === 'aisle';
  const snap = (v: number) => Math.round(v / 10) * 10;
  // Long tables have chairs on both sides, so the table top itself is narrower
  const inset = o.type === 'rect_table' ? 26 : o.type === 'square_table' ? 28 : 0;

  return (
    <g
      transform={`translate(${o.x + (shift?.x ?? 0)} ${o.y + (shift?.y ?? 0)}) rotate(${o.rotation})`}
      data-piece={o.label}
      style={{ cursor: editing ? 'grab' : undefined, touchAction: editing ? 'none' : undefined }}
      onPointerDown={editing ? (e) => {
        onPick(o.objectId);
        from.current = { x: e.clientX, y: e.clientY };
      } : undefined}
      onPointerMove={editing ? (e) => {
        if (!from.current) return;
        const [dx, dy] = [e.clientX - from.current.x, e.clientY - from.current.y];
        if (!shift && Math.hypot(dx, dy) < 4) return; // still a tap: holding on now would swallow taps on chairs
        if (!shift) e.currentTarget.setPointerCapture(e.pointerId);
        setShift({ x: dx * unit(), y: dy * unit() });
      } : undefined}
      onPointerUp={editing ? () => {
        if (shift) onMove(o.objectId, Math.max(0, snap(o.x + shift.x)), Math.max(0, snap(o.y + shift.y)));
        from.current = null;
        setShift(null);
      } : undefined}
      onPointerCancel={() => { from.current = null; setShift(null); }}
    >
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
      {isTable && !['chair', 'sofa', 'armchair'].includes(o.type) && (
        <text x={o.width / 2} y={o.height / 2 + 13} textAnchor="middle" fontSize={11} fill="#4D5A52" pointerEvents="none">{seated} of {o.seats.length}</text>
      )}
      {o.seats.map((s) => (
        <g key={s.seatId} data-seat={s.seatId} transform={`translate(${s.relX} ${s.relY})`} style={{ cursor: 'pointer' }} onClick={() => onSeat(s.seatId, o.objectId)}>
          <circle r={14} fill="transparent" />
          <circle r={10.5} fill={s.isAccessible ? '#E4E9FB' : '#fff'} stroke={seatId === s.seatId ? '#9F7B38' : s.isAccessible ? '#4357A8' : s.reservedForGuestId ? '#C6A66A' : '#A9A491'} strokeWidth={seatId === s.seatId ? 4 : 1.3} />
          {s.isAccessible && <text y={4} textAnchor="middle" fontSize={11} fill="#4357A8">♿︎</text>}
          <title>{`${s.label}${s.isAccessible ? ', wheelchair-friendly' : ''}${s.reservedForGuestId ? ', reserved' : ''}`}</title>
        </g>
      ))}
    </g>
  );
});

const Person = memo(function Person({ guest, x, y, from, selected, table, onPick }: {
  guest: Guest; x: number; y: number; from: string | null; selected: boolean; table: string; onPick: (guestId: string) => void;
}) {
  const h = hash(guest.guestId);
  const size = guest.ageCategory === 'child' ? 0.8 : 1;
  return (
    <g
      className={`person ${from ? 'person-arriving' : ''}`}
      style={{ transform: `translate(${x}px, ${y}px)`, cursor: 'pointer', ['--door' as string]: from ?? undefined }}
      data-person={guest.name}
      onClick={() => onPick(guest.guestId)}
    >
      <title>{`${guest.name}${guest.familyGroupName ? `, ${guest.familyGroupName}` : ''} (${table})`}</title>
      {selected && <circle r={18} fill="#C6A66A" fillOpacity={0.35} stroke="#9F7B38" strokeWidth={3} />}
      <g transform={`scale(${size})`}>
        <path d="M-9 9a9 8.5 0 0 1 18 0z" fill={clothesOf(guest.familyGroupId ?? guest.familyGroupName ?? guest.guestId)} />
        <circle cy={-4} r={5.6} fill={SKIN[h % SKIN.length]} />
        <path d="M-5.8 -4a5.8 5.8 0 0 1 11.6 0z" fill={guest.ageCategory === 'elderly' ? '#A3A5A8' : ['#1F1B18', '#382B24', '#4B3A2E'][h % 3]} />
      </g>
    </g>
  );
});

export default function RoomMap({ room, guests, editing, animate, selectedPiece, selectedSeat, selectedGuest, onPickPiece, onPickSeat, onPickGuest, onMovePiece, onDropGuest }: {
  room: Room; guests: Map<string, Guest>; editing: boolean; animate: boolean; selectedPiece: string | null; selectedSeat: string | null; selectedGuest: string | null;
  onPickPiece: (id: string | null) => void; onPickSeat: (seatId: string, objectId: string) => void; onPickGuest: (guestId: string) => void;
  onMovePiece: (id: string, x: number, y: number) => void; onDropGuest: (guestId: string, seatId: string) => void;
}) {
  const svg = useRef<SVGSVGElement>(null);
  const [zoom, setZoom] = useState(1);
  const unit = useRef(() => room.canvasWidth);
  unit.current = () => room.canvasWidth / (svg.current?.getBoundingClientRect().width || 1);
  const unitNow = useRef(() => unit.current()).current;

  const { people, sorted } = useMemo(() => {
    const spots: { guest: Guest; x: number; y: number; table: string }[] = [];
    for (const o of room.objects) {
      for (const s of o.seats) {
        const guest = guests.get(room.assignments[s.seatId]);
        if (guest) spots.push({ guest, table: o.label, ...seatPoint(o, s) });
      }
    }
    spots.sort((a, b) => a.guest.guestId.localeCompare(b.guest.guestId)); // a steady order lets moves glide
    const layer = (o: RoomObject) => (['comfort_zone', 'parking_zone'].includes(o.type) ? 0 : o.type === 'aisle' ? 1 : 2);
    return { people: spots, sorted: [...room.objects].sort((a, b) => layer(a) - layer(b)) };
  }, [room, guests]);
  const d = door(room);
  const from = animate && people.length <= 200 ? `translate(${d.x}px, ${d.y}px)` : null;

  return (
    <div className="relative">
      <div className="max-h-[75dvh] overflow-auto rounded-2xl border border-[#DFD9C9] bg-[#F2ECE0]">
        <svg
          ref={svg}
          viewBox={`0 0 ${room.canvasWidth} ${room.canvasHeight}`}
          style={{ width: `${zoom * 100}%`, display: 'block', userSelect: 'none' }}
          role="img"
          aria-label={`Room with ${room.objects.filter((o) => o.seats.length).length} tables and ${people.length} seated guests`}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            const target = e.target as Element;
            const seat = target.closest('[data-seat]')?.getAttribute('data-seat');
            const id = e.dataTransfer.getData('text/plain');
            if (seat && guests.has(id)) onDropGuest(id, seat);
          }}
        >
          <rect width={room.canvasWidth} height={room.canvasHeight} fill="#FBF8F1" onPointerDown={() => onPickPiece(null)} />
          {sorted.map((o) => (
            <Piece
              key={o.objectId} o={o} taken={o.seats.filter((s) => room.assignments[s.seatId]).map((s) => s.seatId).join(' ')} selected={selectedPiece === o.objectId}
              seatId={o.seats.some((s) => s.seatId === selectedSeat) ? selectedSeat : null} editing={editing} unit={unitNow} onPick={onPickPiece} onSeat={onPickSeat} onMove={onMovePiece}
            />
          ))}
          {!editing && people.map((p) => (
            <Person key={p.guest.guestId} guest={p.guest} x={p.x} y={p.y} table={p.table} from={from} selected={selectedGuest === p.guest.guestId} onPick={onPickGuest} />
          ))}
        </svg>
      </div>
      <div className="absolute top-3 right-3 flex overflow-hidden rounded-xl border border-[#CFC7B2] bg-white shadow-sm">
        <button type="button" aria-label="Zoom out" disabled={zoom <= 1} className="cursor-pointer p-2.5 hover:bg-[#F2ECE0] disabled:opacity-40" onClick={() => setZoom((z) => Math.max(1, z / 1.5))}><Minus className="h-5 w-5" /></button>
        <button type="button" aria-label="Zoom in" disabled={zoom >= 5} className="cursor-pointer border-l border-[#E4DEC9] p-2.5 hover:bg-[#F2ECE0] disabled:opacity-40" onClick={() => setZoom((z) => Math.min(5.1, z * 1.5))}><Plus className="h-5 w-5" /></button>
      </div>
    </div>
  );
}
