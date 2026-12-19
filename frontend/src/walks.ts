/** Who walks in, along which path and when. The 2D map and the 3D room play the same walks. */
import { useCallback, useEffect, useRef, useState } from 'react';
import { door, familyOf, seatPoint } from './room';
import type { Guest, Room, RoomObject } from './types';

export type Point = { x: number; y: number };
/** `at` holds, for each point of the path, how far along the walk it is (0 to 1). Times are in ms. */
export interface Walk { points: Point[]; at: number[]; delay: number; duration: number }
export interface Walks { id: number; startedAt: number; ends: number; by: Map<string, Walk> }
/** `n` grows each time the view should turn to these people. */
export interface Focus { who: Set<string>; n: number }

const CELL = 12;
const SPEED = 0.17; // room units per ms

/** Finds the way from the entrance, or from another piece, to any chair, around the tables. One search serves every guest. */
export function wayFinder(room: Room, begin?: RoomObject): (to: Point) => Point[] {
  const start = begin ? seatPoint(begin, { relX: begin.width / 2, relY: begin.height / 2 }) : door(room);
  const cols = Math.ceil(room.canvasWidth / CELL) + 1;
  const rows = Math.ceil(room.canvasHeight / CELL) + 1;
  const blocked = new Uint8Array(cols * rows);
  for (const o of room.objects) {
    if (['entrance', 'exit', 'aisle', 'comfort_zone', 'parking_zone'].includes(o.type) || o === begin) continue;
    const a = ((o.rotation || 0) * Math.PI) / 180;
    const [cos, sin] = [Math.cos(a), Math.sin(a)];
    const reach = Math.hypot(o.width, o.height);
    const edge = o.type === 'chair' ? 12 : 7; // people squeeze past the backs of the chairs
    for (let r = Math.max(0, Math.floor((o.y - reach) / CELL)); r <= Math.min(rows - 1, Math.ceil((o.y + reach) / CELL)); r++) {
      for (let c = Math.max(0, Math.floor((o.x - reach) / CELL)); c <= Math.min(cols - 1, Math.ceil((o.x + reach) / CELL)); c++) {
        const [dx, dy] = [c * CELL - o.x, r * CELL - o.y];
        const [x, y] = [dx * cos + dy * sin, dy * cos - dx * sin];
        const inside = o.type === 'round_table'
          ? Math.hypot(x - o.width / 2, y - o.height / 2) < o.width / 2 - edge
          : x > edge && x < o.width - edge && y > edge && y < o.height - edge;
        if (inside) blocked[r * cols + c] = 1;
      }
    }
  }
  const cellOf = (p: Point) => Math.min(rows - 1, Math.max(0, Math.round(p.y / CELL))) * cols + Math.min(cols - 1, Math.max(0, Math.round(p.x / CELL)));
  const pointOf = (i: number): Point => ({ x: (i % cols) * CELL, y: Math.floor(i / cols) * CELL });

  // Spread out from the door, ring by ring (steps cost 5, diagonal steps 7)
  const from = new Int32Array(cols * rows).fill(-1);
  const far = new Int32Array(cols * rows).fill(1 << 30);
  const first = cellOf(start);
  far[first] = 0;
  from[first] = first;
  const rings: number[][] = [[first]];
  for (let d = 0; d < rings.length; d++) {
    for (const i of rings[d] ?? []) {
      if (far[i] !== d) continue;
      const [c, r] = [i % cols, Math.floor(i / cols)];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const [nc, nr] = [c + dc, r + dr];
          if ((!dr && !dc) || nc < 0 || nr < 0 || nc >= cols || nr >= rows) continue;
          const n = nr * cols + nc;
          const next = d + (dr && dc ? 7 : 5);
          if (blocked[n] || next >= far[n]) continue;
          far[n] = next;
          from[n] = i;
          (rings[next] ??= []).push(n);
        }
      }
    }
  }
  const clear = (a: Point, b: Point) => {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / (CELL * 0.6));
    for (let i = 1; i < steps; i++) if (blocked[cellOf({ x: a.x + ((b.x - a.x) * i) / steps, y: a.y + ((b.y - a.y) * i) / steps })]) return false;
    return true;
  };

  return (to) => {
    // The chair itself stands in a table's space, so aim for the nearest open floor beside it
    let goal = -1;
    let best = Infinity;
    const [c0, r0] = [Math.round(to.x / CELL), Math.round(to.y / CELL)];
    for (let r = Math.max(0, r0 - 5); r <= Math.min(rows - 1, r0 + 5); r++) {
      for (let c = Math.max(0, c0 - 5); c <= Math.min(cols - 1, c0 + 5); c++) {
        const i = r * cols + c;
        const d = Math.hypot(c * CELL - to.x, r * CELL - to.y);
        if (from[i] >= 0 && d < best) { best = d; goal = i; }
      }
    }
    if (goal < 0) return [start, to];
    const cells: Point[] = [];
    for (let i = goal; i !== first; i = from[i]) cells.push(pointOf(i));
    cells.push(start);
    cells.reverse();
    const path = [start]; // keep only the corners
    for (let i = 0; i < cells.length - 1;) {
      let j = Math.min(cells.length - 1, i + 60);
      while (j > i + 1 && !clear(cells[i], cells[j])) j--;
      path.push(cells[j]);
      i = j;
    }
    path.push(to);
    return path;
  };
}

/** The shortest walk from a chair to a restroom. Wheelchair users are sent to one they can get into, if there is one. */
export function wayToRestroom(room: Room, seatId: string, wheelchair: boolean): { restroom: RoomObject; path: Point[] } | null {
  const table = room.objects.find((o) => o.seats.some((s) => s.seatId === seatId));
  if (!table) return null;
  const chair = seatPoint(table, table.seats.find((s) => s.seatId === seatId)!);
  const all = room.objects.filter((o) => o.type === 'restroom');
  const friendly = all.filter((o) => o.wheelchairFriendly);
  const length = (p: Point[]) => p.reduce((n, q, i) => (i ? n + Math.hypot(q.x - p[i - 1].x, q.y - p[i - 1].y) : 0), 0);
  const ways = (wheelchair && friendly.length ? friendly : all).map((restroom) => ({ restroom, path: wayFinder(room, restroom)(chair).reverse() }));
  return ways.sort((a, b) => length(a.path) - length(b.path))[0] ?? null;
}

/** Seniors and wheelchair users set the pace, and their family walks with them. */
const pace = (g: Guest) => (g.requiresAccessibleSeat ? 0.7 : g.ageCategory === 'elderly' ? 0.72 : g.ageCategory === 'child' ? 0.9 : 1);

/** Plans the entrance of these guests: one family after another, the members close behind each other. */
export function planWalks(room: Room, guests: Map<string, Guest>, who: Set<string>): Map<string, Walk> {
  const way = wayFinder(room);
  const families = new Map<string, { guest: Guest; to: Point }[]>();
  for (const o of room.objects) {
    for (const s of o.seats) {
      const guest = guests.get(room.assignments[s.seatId]);
      if (!guest || !who.has(guest.guestId)) continue;
      const key = familyOf(guest);
      families.set(key, [...(families.get(key) ?? []), { guest, to: seatPoint(o, s) }]);
    }
  }
  const d = door(room);
  const groups = [...families.values()].sort((a, b) => Math.hypot(b[0].to.x - d.x, b[0].to.y - d.y) - Math.hypot(a[0].to.x - d.x, a[0].to.y - d.y)); // the far tables fill first
  const gap = Math.min(900, 14_000 / Math.max(1, groups.length)); // even a full hall is in within about 25 seconds
  const out = new Map<string, Walk>();
  groups.forEach((members, f) => {
    const speed = SPEED * Math.min(...members.map((m) => pace(m.guest)));
    members.sort((a, b) => Number(a.guest.ageCategory === 'child') - Number(b.guest.ageCategory === 'child'));
    members.forEach(({ guest, to }, i) => {
      const points = way(to);
      const lengths = points.map((p, j) => (j ? Math.hypot(p.x - points[j - 1].x, p.y - points[j - 1].y) : 0));
      const total = lengths.reduce((n, l) => n + l, 0) || 1;
      let sum = 0;
      out.set(guest.guestId, { points, at: lengths.map((l) => (sum += l) / total), delay: f * gap + i * 160, duration: Math.max(2600, total / speed) });
    });
  });
  return out;
}

/** Where someone is at a moment of their walk, and which way they face. */
export function along(w: Walk, time: number): { x: number; y: number; dx: number; dy: number; t: number } {
  const t = Math.min(1, Math.max(0, (time - w.delay) / w.duration));
  let i = 1;
  while (i < w.at.length - 1 && w.at[i] < t) i++;
  const [a, b] = [w.points[i - 1], w.points[i]];
  const part = (t - w.at[i - 1]) / (w.at[i] - w.at[i - 1] || 1);
  return { x: a.x + (b.x - a.x) * part, y: a.y + (b.y - a.y) * part, dx: b.x - a.x, dy: b.y - a.y, t };
}

/** Starts a walk from the entrance for everyone whose chair has changed. */
export function useWalks(room: Room | null, guests: Map<string, Guest>) {
  const [walks, setWalks] = useState<Walks | null>(null);
  const before = useRef<Record<string, string> | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const now = useRef({ room, guests });
  now.current = { room, guests };

  const playing = useRef<Walks | null>(null);
  const show = useCallback((next: Walks | null) => {
    clearTimeout(timer.current);
    playing.current = next;
    setWalks(next);
    if (next) timer.current = setTimeout(() => { playing.current = null; setWalks(null); }, next.ends);
  }, []);
  const stop = useCallback(() => show(null), [show]);
  const start = useCallback((who: Set<string>) => {
    const { room, guests } = now.current;
    const by = room && who.size ? planWalks(room, guests, who) : new Map<string, Walk>();
    if (!by.size) return;
    // People who are still on their way carry on
    const gone = playing.current ? performance.now() - playing.current.startedAt : 0;
    playing.current?.by.forEach((w, id) => { if (!by.has(id) && w.delay + w.duration > gone) by.set(id, { ...w, delay: w.delay - gone }); });
    const ends = Math.max(...[...by.values()].map((w) => w.delay + w.duration)) + 150;
    show({ id: (playing.current?.id ?? 0) + 1, startedAt: performance.now(), ends, by });
  }, [show]);

  const assignments = room?.assignments;
  useEffect(() => {
    if (!assignments || !guests.size) return;
    const old = before.current;
    before.current = assignments;
    if (!old || old === assignments) return;
    const oldSeat = new Map(Object.entries(old).map(([s, g]) => [g, s]));
    const moved = new Set(Object.entries(assignments).filter(([s, g]) => oldSeat.get(g) !== s).map(([, g]) => g));
    if (moved.size && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) start(moved);
  }, [assignments, guests, start]);
  useEffect(() => () => clearTimeout(timer.current), []);

  /** Plays it again for everyone, or for one family. Asked for by hand, so it also plays with reduced motion. */
  const replay = useCallback((who?: string[]) => start(new Set(who ?? Object.values(now.current.room?.assignments ?? {}))), [start]);
  return { walks, replay, stop };
}
