import { Copy, RotateCw, Trash2 } from 'lucide-react';
import { newPiece, PIECES, turned, uid, withObjects, withSeats } from '../room';
import type { ComfortType, Guest, Room, RoomObject } from '../types';
import { Button, Card, Check, Input, Select } from './kit';

/** Everything for changing the room itself: add, name, size, turn and remove pieces, and mark chairs. */
export default function RoomTools({ room, guests, pieceId, seatId, onPick, onChange, onNewStyle }: {
  room: Room; guests: Map<string, Guest>; pieceId: string | null; seatId: string | null; onPick: (id: string | null) => void; onChange: (room: Room) => void; onNewStyle: () => void;
}) {
  const piece = room.objects.find((o) => o.objectId === pieceId);
  const seat = piece?.seats.find((s) => s.seatId === seatId);
  const kind = PIECES.find((p) => p.type === piece?.type);

  const withPieces = (objects: RoomObject[]) => {
    const chairs = new Set(objects.flatMap((o) => o.seats.map((s) => s.seatId)));
    const assignments = Object.fromEntries(Object.entries(room.assignments).filter(([s]) => chairs.has(s)));
    onChange({ ...withObjects(room, objects), assignments });
  };
  const edit = (next: RoomObject) => withPieces(room.objects.map((o) => (o.objectId === next.objectId ? next : o)));
  const add = (o: RoomObject) => { withPieces([...room.objects, o]); onPick(o.objectId); };
  const copy = (o: RoomObject) => {
    const twin = newPiece(o.type, room);
    const seats = o.seats.map((s, i) => ({ ...s, seatId: `${twin.objectId}_s${i + 1}`, label: `${twin.label} · ${i + 1}`, reservedForGuestId: null }));
    add({ ...o, objectId: `o${uid()}`, label: twin.label, x: twin.x, y: twin.y, seats });
  };
  const editSeat = (changes: Partial<NonNullable<typeof seat>>) => piece && seat && edit({ ...piece, seats: piece.seats.map((s) => (s === seat ? { ...s, ...changes } : s)) });

  return (
    <div className="space-y-5">
      {piece && (
        <Card>
          <h2 className="text-2xl font-semibold">{kind?.name}</h2>
          <div className="mt-3 space-y-4">
            <Input label="Name" maxLength={60} value={piece.label} onChange={(e) => edit({ ...piece, label: e.target.value, seats: piece.seats.map((s, i) => ({ ...s, label: `${e.target.value} · ${i + 1}` })) })} />
            {piece.seats.length > 0 && <Input label="Chairs" type="number" min={1} max={30} value={piece.seats.length} onChange={(e) => { const n = e.target.valueAsNumber; if (n >= 1 && n <= 30) edit(withSeats(piece, n)); }} />}
            {piece.seats.length > 0 && (
              <Select label="How warm is it here?" value={piece.comfortType} onChange={(e) => edit({ ...piece, comfortType: e.target.value as ComfortType })}>
                <option value="indoor">Indoors</option><option value="covered">Covered</option><option value="sheltered">Sheltered from wind</option><option value="heated">Near a heater</option>
                <option value="outdoor_exposed">Open air</option><option value="wind_exposed">Open and windy</option>
              </Select>
            )}
            {piece.type === 'restroom' && <Check label="Wheelchair-friendly" hint="A wide door, no steps, rails to hold, and room to turn. Ask the venue if you are not sure." checked={!!piece.wheelchairFriendly} onChange={(e) => edit({ ...piece, wheelchairFriendly: e.target.checked })} />}
            {piece.seats.length === 0 && piece.type !== 'heater' && (
              <div className="grid grid-cols-2 gap-3">
                <Input label="Width" type="number" min={30} max={2000} step={10} value={Math.round(piece.width)} onChange={(e) => { const width = e.target.valueAsNumber; if (width >= 10 && width <= 2000) edit({ ...piece, width }); }} />
                <Input label="Length" type="number" min={30} max={2000} step={10} value={Math.round(piece.height)} onChange={(e) => { const height = e.target.valueAsNumber; if (height >= 10 && height <= 2000) edit({ ...piece, height }); }} />
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              <Button size="sm" variant="secondary" onClick={() => edit(turned(piece, 45))}><RotateCw className="h-4 w-4" aria-hidden />Turn</Button>
              <Button size="sm" variant="secondary" onClick={() => copy(piece)}><Copy className="h-4 w-4" aria-hidden />Copy</Button>
              <Button size="sm" variant="danger" onClick={() => { withPieces(room.objects.filter((o) => o !== piece)); onPick(null); }}><Trash2 className="h-4 w-4" aria-hidden />Remove</Button>
            </div>
            {seat ? (
              <div className="border-t border-[#EFE9DB] pt-3">
                <p className="text-lg font-semibold">Chair {piece.seats.indexOf(seat) + 1}</p>
                <Check label="Wheelchair-friendly" checked={seat.isAccessible} onChange={(e) => editSeat({ isAccessible: e.target.checked })} />
                <Select label="Keep this chair for" value={seat.reservedForGuestId ?? ''} onChange={(e) => editSeat({ reservedForGuestId: e.target.value || null })}>
                  <option value="">Anyone</option>
                  {[...guests.values()].map((g) => <option key={g.guestId} value={g.guestId}>{g.name}</option>)}
                </Select>
              </div>
            ) : piece.seats.length > 0 && <p className="text-sm text-[#4D5A52]">Tap a chair to mark it wheelchair-friendly or keep it for someone.</p>}
          </div>
        </Card>
      )}
      <Card>
        <h2 className="text-2xl font-semibold">Add to the room</h2>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {PIECES.map((p) => <Button key={p.type} size="sm" variant="secondary" onClick={() => add(newPiece(p.type, room))}>{p.name}</Button>)}
        </div>
        <Button variant="ghost" size="sm" className="mt-4 w-full" onClick={onNewStyle}>Start again with a ready-made room</Button>
      </Card>
    </div>
  );
}
