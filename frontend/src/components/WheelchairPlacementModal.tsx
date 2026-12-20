import { useEffect, useMemo, useState } from 'react';
import { Accessibility, Check, MapPin } from 'lucide-react';
import type { Guest, Room, RoomObject } from '../types';
import { Button, Modal, Notice } from './kit';

function distanceTo(a: RoomObject, b: RoomObject): number {
  return Math.hypot(a.x + a.width / 2 - (b.x + b.width / 2), a.y + a.height / 2 - (b.y + b.height / 2));
}

export default function WheelchairPlacementModal({
  open,
  room,
  wheelchairGuests,
  onClose,
  onConfirm,
}: {
  open: boolean;
  room: Room;
  wheelchairGuests: Guest[];
  onClose: () => void;
  onConfirm: (nextObjects: RoomObject[]) => void;
}) {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    if (!open) return;
    setSelectedIds(
      new Set(
        room.objects.flatMap((o) =>
          o.seats.filter((s) => s.isAccessible).map((s) => s.seatId),
        ),
      ),
    );
  }, [open, room.objects]);

  const tables = useMemo(() => {
    const entrances = room.objects.filter((o) => o.type === 'entrance');
    const accessibleRestrooms = room.objects.filter((o) => o.type === 'restroom' && o.wheelchairFriendly);
    return room.objects
      .filter((o) => o.seats.length > 0)
      .map((t) => {
        const doorDist = entrances.length ? Math.min(...entrances.map((e) => distanceTo(t, e))) : Infinity;
        const wcDist = accessibleRestrooms.length ? Math.min(...accessibleRestrooms.map((r) => distanceTo(t, r))) : Infinity;
        return { table: t, doorDist, wcDist };
      })
      .sort((a, b) => a.doorDist - b.doorDist || a.table.label.localeCompare(b.table.label));
  }, [room.objects]);

  const needed = wheelchairGuests.length;
  const confirmedCount = selectedIds.size;
  const stillNeeded = Math.max(0, needed - confirmedCount);

  const toggleSeat = (seatId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(seatId)) next.delete(seatId);
      else next.add(seatId);
      return next;
    });
  };

  const toggleTableSlot = (t: RoomObject, delta: number) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      const tableSeats = t.seats.map((s) => s.seatId);
      if (delta > 0) {
        const firstFree = tableSeats.find((sid) => !next.has(sid));
        if (firstFree) next.add(firstFree);
      } else {
        const lastSelected = [...tableSeats].reverse().find((sid) => next.has(sid));
        if (lastSelected) next.delete(lastSelected);
      }
      return next;
    });
  };

  const handleSave = () => {
    const nextObjects = room.objects.map((o) => ({
      ...o,
      seats: o.seats.map((s) => ({ ...s, isAccessible: selectedIds.has(s.seatId) })),
    }));
    onConfirm(nextObjects);
  };

  return (
    <Modal open={open} onClose={onClose} title="Choose wheelchair seating locations" wide>
      <div className="space-y-4">
        <Notice tone={stillNeeded > 0 ? 'wait' : 'good'}>
          {needed > 0 ? (
            <>
              <strong>{confirmedCount} of {needed}</strong> wheelchair-accessible position{needed === 1 ? '' : 's'} selected
              {wheelchairGuests.length > 0 && (
                <span className="mt-1 block text-sm">
                  For: {wheelchairGuests.map((g) => g.name).join(', ')}
                </span>
              )}
              {stillNeeded > 0 && (
                <span className="mt-1 block text-sm font-semibold">
                  Select {stillNeeded} more seat position{stillNeeded === 1 ? '' : 's'} on the tables below before generating seating.
                </span>
              )}
            </>
          ) : (
            <span>No guests currently require wheelchair seating. Confirmed positions selected: {confirmedCount}.</span>
          )}
        </Notice>

        {tables.length === 0 ? (
          <Notice tone="bad">Add tables to the room first before placing wheelchair-accessible seating.</Notice>
        ) : (
          <ul className="max-h-[48dvh] space-y-3 overflow-y-auto pr-1">
            {tables.map(({ table: t, doorDist, wcDist }, idx) => {
              const here = t.seats.filter((s) => selectedIds.has(s.seatId)).length;
              return (
                <li
                  key={t.objectId}
                  className={`rounded-2xl border p-4 ${here > 0 ? 'border-[#193B2D] bg-[#F3F7F1]' : 'border-[#DFD9C9] bg-white'}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-lg font-semibold">{t.label || 'Table'}</h3>
                        <span className="text-sm text-[#5C6860]">{t.seats.length} chairs</span>
                        {idx < 3 && doorDist < Infinity && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#DCE5D9] px-2.5 py-0.5 text-xs font-medium text-[#193B2D]">
                            <MapPin className="h-3 w-3" aria-hidden />
                            Near entrance
                          </span>
                        )}
                        {wcDist < 420 && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#E4E9FB] px-2.5 py-0.5 text-xs font-medium text-[#2F4F8F]">
                            <Accessibility className="h-3 w-3" aria-hidden />
                            Near accessible restroom
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={here === 0}
                        onClick={() => toggleTableSlot(t, -1)}
                        aria-label={`Remove wheelchair seat from ${t.label}`}
                      >
                        −
                      </Button>
                      <span className="min-w-16 text-center text-sm font-semibold tabular-nums">
                        {here} marked
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={here >= t.seats.length}
                        onClick={() => toggleTableSlot(t, 1)}
                        aria-label={`Add wheelchair seat at ${t.label}`}
                      >
                        +
                      </Button>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {t.seats.map((s, seatIdx) => {
                      const active = selectedIds.has(s.seatId);
                      return (
                        <button
                          key={s.seatId}
                          type="button"
                          onClick={() => toggleSeat(s.seatId)}
                          aria-pressed={active}
                          className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                            active
                              ? 'border-[#2F4F8F] bg-[#E4E9FB] text-[#1D3566]'
                              : 'border-[#DFD9C9] bg-[#FBF8F1] text-[#4D5A52] hover:border-[#9F7B38]'
                          }`}
                        >
                          {active && <Check className="h-3 w-3" aria-hidden />}
                          Chair {seatIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
        )}

        <div className="flex flex-wrap justify-end gap-2 border-t border-[#E4DEC9] pt-4">
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button onClick={handleSave} disabled={needed > 0 && stillNeeded > 0}>
            Confirm wheelchair locations ({confirmedCount})
          </Button>
        </div>
      </div>
    </Modal>
  );
}
