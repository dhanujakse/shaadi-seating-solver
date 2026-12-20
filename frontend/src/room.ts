/** Geometry and ready-made pieces for the room. */
import { AGES, GENDERS } from './lib';
import type { Age, ComfortType, Gender, Guest, ObjectType, Room, RoomObject, Seat } from './types';

export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => b.toString(16).padStart(2, '0')).join('');

/** Where a chair is in the room. Pieces turn around their top-left corner, as on the server. */
export function seatPoint(o: RoomObject, s: Pick<Seat, 'relX' | 'relY'>): { x: number; y: number } {
  const a = ((o.rotation || 0) * Math.PI) / 180;
  return { x: o.x + s.relX * Math.cos(a) - s.relY * Math.sin(a), y: o.y + s.relX * Math.sin(a) + s.relY * Math.cos(a) };
}

export const WARM: ComfortType[] = ['indoor', 'covered', 'sheltered', 'heated', 'protected_route'];

export const PIECES: { type: ObjectType; name: string; seats: number; label: string }[] = [
  { type: 'round_table', name: 'Round table', seats: 10, label: 'Table' },
  { type: 'rect_table', name: 'Long table', seats: 10, label: 'Table' },
  { type: 'square_table', name: 'Square table', seats: 4, label: 'Table' },
  { type: 'chair', name: 'Row of chairs', seats: 6, label: 'Row' },
  { type: 'sofa', name: 'Sofa', seats: 3, label: 'Sofa' },
  { type: 'armchair', name: 'Armchair', seats: 1, label: 'Armchair' },
  { type: 'stage', name: 'Stage', seats: 0, label: 'Stage' },
  { type: 'mandap_or_focal', name: 'Mandap', seats: 0, label: 'Mandap' },
  { type: 'entrance', name: 'Entrance', seats: 0, label: 'Entrance' },
  { type: 'exit', name: 'Exit', seats: 0, label: 'Exit' },
  { type: 'restroom', name: 'Restroom', seats: 0, label: 'Restroom' },
  { type: 'aisle', name: 'Walkway', seats: 0, label: 'Walkway' },
  { type: 'buffet', name: 'Food counter', seats: 0, label: 'Food' },
  { type: 'heater', name: 'Heater', seats: 0, label: 'Heater' },
  { type: 'comfort_zone', name: 'Area', seats: 0, label: 'Covered area' },
  { type: 'parking_zone', name: 'Parking area', seats: 0, label: 'Parking' },
];

const FIXED: Partial<Record<ObjectType, [number, number]>> = {
  stage: [340, 84], mandap_or_focal: [200, 120], entrance: [160, 44], exit: [110, 44], aisle: [56, 240], buffet: [180, 60],
  restroom: [130, 80], heater: [34, 34], comfort_zone: [300, 220], parking_zone: [220, 120],
};

/** A piece sized to its chairs. Chairs that already exist keep their ID, so the people in them stay put. */
export function withSeats(o: RoomObject, n: number): RoomObject {
  const points: [number, number][] = [];
  let width = o.width;
  let height = o.height;
  if (o.type === 'round_table' || o.type === 'square_table') {
    const orbit = Math.max(o.type === 'round_table' ? 56 : 44, (n * 25) / (2 * Math.PI));
    width = height = Math.round((orbit + 12) * 2);
    for (let i = 0; i < n; i++) {
      const a = (2 * Math.PI * i) / n - Math.PI / 2;
      points.push([width / 2 + orbit * Math.cos(a), width / 2 + orbit * Math.sin(a)]);
    }
  } else if (o.type === 'rect_table') {
    [width, height] = [Math.ceil(Math.max(n, 2) / 2) * 34 + 24, 96];
    for (let i = 0; i < n; i++) points.push([29 + 34 * Math.floor(i / 2), i % 2 ? 82 : 14]);
  } else {
    const gap = o.type === 'chair' ? 34 : 38;
    [width, height] = [Math.max(n, 1) * gap + 18, o.type === 'chair' ? 42 : 56];
    for (let i = 0; i < n; i++) points.push([gap / 2 + 9 + gap * i, height / 2]);
  }
  const used = new Set(o.seats.map((s) => s.seatId));
  let next = 1;
  const seats = points.map(([x, y], i): Seat => {
    const old = o.seats[i];
    while (!old && used.has(`${o.objectId}_s${next}`)) next++;
    const seatId = old?.seatId ?? `${o.objectId}_s${next++}`;
    return { ...(old ?? { isAccessible: false }), seatId, label: `${o.label} · ${i + 1}`, relX: Math.round(x * 10) / 10, relY: Math.round(y * 10) / 10 };
  });
  return { ...o, width, height, seats, capacity: n };
}

export function newPiece(type: ObjectType, room: Room): RoomObject {
  const kind = PIECES.find((p) => p.type === type)!;
  const names = new Set(room.objects.map((o) => o.label));
  let label = kind.label;
  for (let i = kind.seats ? 1 : 2; names.has(label) || (kind.seats > 0 && label === kind.label); i++) label = `${kind.label} ${i}`;
  const [width, height] = FIXED[type] ?? [0, 0];
  // Covered areas start out warm; everything else takes after the tables already there
  const comfortType = type === 'comfort_zone' ? 'covered' : room.objects.find((o) => o.seats.length)?.comfortType ?? 'indoor';
  const piece: RoomObject = { objectId: `o${uid()}`, type, label, x: 0, y: 0, width, height, rotation: 0, comfortType, capacity: 0, seats: [] };
  const sized = kind.seats ? withSeats(piece, kind.seats) : piece;
  return { ...sized, ...freeSpot(room, sized) };
}

/** The room with these pieces in it, made larger if they need the space. */
export const withObjects = (room: Room, objects: RoomObject[]): Room => ({
  ...room, objects,
  canvasHeight: Math.max(room.canvasHeight, ...objects.map((o) => o.y + o.height + 20)),
  canvasWidth: Math.max(room.canvasWidth, ...objects.map((o) => o.x + o.width + 20)),
});

/** The first gap big enough for the piece, or a fresh strip along the bottom. */
function freeSpot(room: Room, piece: RoomObject): { x: number; y: number } {
  for (let y = 130; y + piece.height < room.canvasHeight - 20; y += 30) {
    for (let x = 30; x + piece.width < room.canvasWidth - 20; x += 30) {
      if (room.objects.every((o) => x >= o.x + o.width + 10 || o.x >= x + piece.width + 10 || y >= o.y + o.height + 10 || o.y >= y + piece.height + 10)) return { x, y };
    }
  }
  return { x: 60, y: room.canvasHeight };
}

/** Turns a piece on the spot: its middle stays where it was. */
export function turned(o: RoomObject, degrees: number): RoomObject {
  const middle = (r: number) => {
    const a = (r * Math.PI) / 180;
    return { x: (o.width / 2) * Math.cos(a) - (o.height / 2) * Math.sin(a), y: (o.width / 2) * Math.sin(a) + (o.height / 2) * Math.cos(a) };
  };
  const rotation = (o.rotation + degrees) % 360;
  const [from, to] = [middle(o.rotation), middle(rotation)];
  return { ...o, rotation, x: Math.round(o.x + from.x - to.x), y: Math.round(o.y + from.y - to.y) };
}

export function door(room: Room): { x: number; y: number } {
  const d = room.objects.find((o) => o.type === 'entrance');
  return d ? { x: d.x + d.width / 2, y: d.y + d.height / 2 } : { x: room.canvasWidth / 2, y: room.canvasHeight };
}

export function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
/** Members of one family wear the same colour, so it is easy to see that they sit together. */
export const CLOTHES = ['#4B7A63', '#C4675B', '#CF8F3F', '#5A6EA0', '#8A6BB0', '#2F7F86', '#A9587C', '#7C8C3B', '#B0703F', '#40608A'];
export const clothesOf = (family: string) => CLOTHES[hash(family) % CLOTHES.length];

/** Guests with the same key belong to an explicit seating group; shared names never auto-group. */
export const familyOf = (g: Pick<Guest, 'guestId'> & Partial<Guest>) => g.familyGroupId || g.guestId;

/** What a guest looks like. The same person always looks the same, in 2D and in 3D. */
export interface Look { age: Age; gender: Gender | null; wheelchair: boolean; host: boolean; skin: string; hair: string; clothes: string }
const SKIN = ['#F0C8A8', '#E0AC84', '#C98F68', '#A8714C', '#84553A'];
const HAIR = ['#1F1B18', '#2C211C', '#3F2C22'];
export function lookOf(g: Pick<Guest, 'guestId' | 'ageCategory' | 'gender' | 'requiresAccessibleSeat'> & Partial<Guest>, host = !!g.isCloseFamily): Look {
  const h = hash(g.guestId);
  const age = g.ageCategory ?? 'adult';
  return {
    age, gender: g.gender ?? null, wheelchair: g.requiresAccessibleSeat, host, skin: SKIN[h % SKIN.length],
    hair: age === 'elderly' ? ['#E4E4E2', '#C9CACA', '#B4B6B8'][h % 3] : HAIR[h % HAIR.length], clothes: clothesOf(familyOf(g)),
  };
}
export const kindOf = (g: Pick<Guest, 'ageCategory' | 'gender'>) => (g.gender ? GENDERS[g.ageCategory ?? 'adult'][g.gender] : AGES[g.ageCategory ?? 'adult']);

/** Families of the hosts: marking one person counts for everyone in the family. */
export const hostFamilies = (guests: Iterable<Guest>) => new Set([...guests].filter((g) => g.isCloseFamily || g.category.trim().toLowerCase() === 'vip').map(familyOf));

/** The middle of the stage, where the couple sits. */
export function stageOf(room: Room): { x: number; y: number } | null {
  const s = room.objects.find((o) => o.type === 'mandap_or_focal') ?? room.objects.find((o) => o.type === 'stage');
  if (!s) return null;
  const a = ((s.rotation || 0) * Math.PI) / 180;
  return { x: s.x + (s.width / 2) * Math.cos(a) - (s.height / 2) * Math.sin(a), y: s.y + (s.width / 2) * Math.sin(a) + (s.height / 2) * Math.cos(a) };
}

/** The bride and groom, drawn on the stage. */
export const COUPLE: Look[] = [
  { age: 'adult', gender: 'female', wheelchair: false, host: true, skin: '#E0AC84', hair: '#1F1B18', clothes: '#B3261E' },
  { age: 'adult', gender: 'male', wheelchair: false, host: true, skin: '#C98F68', hair: '#1F1B18', clothes: '#D8B25A' },
];
