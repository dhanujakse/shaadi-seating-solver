import { useCallback, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Line, OrbitControls } from '@react-three/drei';
import { CanvasTexture, Color, type InstancedMesh, Object3D, Vector3 } from 'three';
import { COUPLE, familyOf, lookOf, seatPoint, stageOf } from '../room';
import type { Guest, Room, RoomObject } from '../types';
import type { Focus, Point, Walks } from '../walks';
import Crowd, { type Body } from './Crowd3D';

const SCALE = 0.025;

/** Hundreds of identical shapes drawn in a single step, so large halls stay smooth. */
function Many({ items, y, children }: { items: { x: number; z: number; color: string; turn: number }[]; y: number; children: React.ReactNode }) {
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const spot = new Object3D();
    const color = new Color();
    items.forEach((it, i) => {
      spot.position.set(it.x, y, it.z);
      spot.rotation.y = it.turn;
      spot.updateMatrix();
      mesh.current?.setMatrixAt(i, spot.matrix);
      mesh.current?.setColorAt(i, color.set(it.color));
    });
    if (!mesh.current) return;
    mesh.current.instanceMatrix.needsUpdate = true;
    if (mesh.current.instanceColor) mesh.current.instanceColor.needsUpdate = true;
  }, [items, y]);
  if (!items.length) return null;
  return <instancedMesh key={items.length} ref={mesh} args={[undefined, undefined, items.length]} frustumCulled={false}>{children}<meshStandardMaterial /></instancedMesh>;
}

function Label({ text, y, size = 1 }: { text: string; y: number; size?: number }) {
  const [texture, width] = useMemo(() => {
    const c = document.createElement('canvas');
    const g = c.getContext('2d')!;
    g.font = '600 28px sans-serif';
    const width = Math.min(256, Math.ceil(g.measureText(text).width) + 36);
    [c.width, c.height] = [width, 64];
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.beginPath();
    g.roundRect(2, 8, width - 4, 48, 20);
    g.fill();
    g.fillStyle = '#10291F';
    g.font = '600 28px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, width / 2, 33, width - 20);
    return [new CanvasTexture(c), width] as const;
  }, [text]);
  useLayoutEffect(() => () => texture.dispose(), [texture]);
  return <sprite position={[0, y, 0]} scale={[(width / 64) * 0.48 * size, 0.48 * size, 1]} renderOrder={2}><spriteMaterial map={texture} transparent depthTest={false} /></sprite>;
}

function Piece({ o, room }: { o: RoomObject; room: Room }) {
  const [w, d] = [o.width * SCALE, o.height * SCALE];
  const flat = ['aisle', 'comfort_zone', 'parking_zone', 'chair'].includes(o.type);
  const tall = o.type === 'stage' || o.type === 'mandap_or_focal' ? 0.4 : o.type === 'sofa' || o.type === 'armchair' ? 0.35 : o.type === 'restroom' ? 1.7 : 0.65;
  const color = { stage: '#EAD9B5', mandap_or_focal: '#EAD9B5', aisle: '#F0D9D3', comfort_zone: '#DCE9DF', parking_zone: '#D7DDE8', buffet: '#EFD2AE', restroom: '#B9CCE8', sofa: '#B7CEB5', armchair: '#B7CEB5' }[o.type as string] ?? '#F4EFE4';
  const narrow = o.type === 'rect_table' ? 1.3 : o.type === 'square_table' ? 1.4 : 0;
  return (
    <group position={[(o.x - room.canvasWidth / 2) * SCALE, 0, (o.y - room.canvasHeight / 2) * SCALE]} rotation={[0, (-o.rotation * Math.PI) / 180, 0]}>
      <group position={[w / 2, 0, d / 2]}>
        {o.type === 'round_table' && <mesh position={[0, 0.36, 0]}><cylinderGeometry args={[w / 2 - 0.65, w / 2 - 0.6, 0.72, 28]} /><meshStandardMaterial color={color} /></mesh>}
        {o.type === 'heater' && <mesh position={[0, 0.9, 0]}><cylinderGeometry args={[0.28, 0.12, 1.8, 12]} /><meshStandardMaterial color="#D9A046" /></mesh>}
        {!['round_table', 'heater', 'chair', 'entrance', 'exit'].includes(o.type) && (
          <mesh position={[0, flat ? 0.02 : tall / 2, 0]}>
            <boxGeometry args={[Math.max(0.3, w - (o.type === 'square_table' ? narrow : 0)), flat ? 0.02 : tall, Math.max(0.3, d - narrow)]} />
            <meshStandardMaterial color={color} />
          </mesh>
        )}
        {(o.type === 'entrance' || o.type === 'exit') && [-1, 1].map((side) => (
          <mesh key={side} position={[(side * w) / 2, 1, 0]}><boxGeometry args={[0.16, 2, 0.16]} /><meshStandardMaterial color="#C6A66A" /></mesh>
        ))}
        {o.label && <Label text={o.type === 'restroom' ? `WC  ${o.label}${o.wheelchairFriendly ? ' ♿︎' : ''}` : o.label} y={o.type === 'restroom' ? 2.1 : o.type === 'stage' ? 2 : flat ? 0.9 : 1.1} size={0.85} />}
      </group>
    </group>
  );
}

/** Turns the view to the people who were looked up, unless the organizer takes over. */
function Camera({ goal }: { goal: { at: Vector3; size: number; n: number; steep?: boolean } | null }) {
  const { camera, invalidate } = useThree();
  const controls = useThree((s) => s.controls) as unknown as { target: Vector3; update: () => void; addEventListener: (t: string, f: () => void) => void; removeEventListener: (t: string, f: () => void) => void } | null;
  const going = useRef<{ target: Vector3; eye: Vector3 } | null>(null);
  useEffect(() => {
    if (!goal || !controls) return;
    const away = camera.position.clone().sub(controls.target).normalize();
    away.y = Math.max(away.y, goal.steep ? 1.6 : 0.62); // a path is easier to follow from higher up
    going.current = { target: goal.at, eye: goal.at.clone().add(away.normalize().multiplyScalar(goal.size)) };
    invalidate();
    const stop = () => { going.current = null; };
    controls.addEventListener('start', stop);
    return () => controls.removeEventListener('start', stop);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [goal?.n, controls]);
  useFrame((_, seconds) => {
    const to = going.current;
    if (!to || !controls) return;
    const k = 1 - Math.exp(-Math.min(seconds, 0.05) * 5);
    controls.target.lerp(to.target, k);
    camera.position.lerp(to.eye, k);
    controls.update();
    if (camera.position.distanceTo(to.eye) < 0.03) going.current = null;
    invalidate();
  });
  return null;
}

export default function Room3D({ room, guests, hosts, selectedGuest, walks, focus, way, onPickGuest }: {
  room: Room; guests: Map<string, Guest>; hosts: Set<string>; selectedGuest: string | null; walks: Walks | null; focus: Focus | null; way: Point[] | null; onPickGuest: (id: string | null) => void;
}) {
  const { canvasWidth, canvasHeight } = room;
  const toRoom = useCallback((p: { x: number; y: number }) => ({ x: (p.x - canvasWidth / 2) * SCALE, z: (p.y - canvasHeight / 2) * SCALE }), [canvasWidth, canvasHeight]);
  const family = selectedGuest && guests.has(selectedGuest) ? familyOf(guests.get(selectedGuest)!) : null;
  const { seats, backs, bodies } = useMemo(() => {
    const seats: { x: number; z: number; color: string; turn: number }[] = [];
    const backs: typeof seats = [];
    const bodies: Body[] = [];
    const stage = stageOf(room);
    const front = toRoom(stage ?? { x: room.canvasWidth / 2, y: 0 });
    for (const o of room.objects) {
      const middle = toRoom(seatPoint(o, { relX: o.width / 2, relY: o.height / 2 } as Parameters<typeof seatPoint>[1]));
      for (const s of o.seats) {
        const at = toRoom(seatPoint(o, s));
        const look = o.type.endsWith('_table') ? middle : front; // around a table they face each other, in a row they face the stage
        const turn = o.type === 'rect_table' ? (s.relY < o.height / 2 ? 0 : Math.PI) - (o.rotation * Math.PI) / 180 : Math.atan2(look.x - at.x, look.z - at.z);
        const g = guests.get(room.assignments[s.seatId]);
        const color = s.isAccessible ? '#8FA0E0' : '#E3C9A0';
        if (!g?.requiresAccessibleSeat) {
          seats.push({ ...at, color, turn });
          backs.push({ x: at.x - Math.sin(turn) * 0.19, z: at.z - Math.cos(turn) * 0.19, color, turn });
        }
        if (g) bodies.push({ id: g.guestId, look: lookOf(g, hosts.has(familyOf(g))), ...at, turn, faded: family !== null && familyOf(g) !== family });
      }
    }
    if (stage) COUPLE.forEach((look, i) => bodies.push({ id: null, look, x: front.x + (i ? 0.35 : -0.35), z: front.z, y: 0.42, turn: 0, faded: false }));
    return { seats, backs, bodies };
  }, [room, guests, hosts, family, toRoom]);
  const kin = family === null ? [] : bodies.filter((b) => b.id && familyOf(guests.get(b.id)!) === family);

  const goal = useMemo(() => {
    const spots = focus ? bodies.filter((b) => b.id && focus.who.has(b.id)) : [];
    if (!focus || !spots.length) return null;
    const at = new Vector3(spots.reduce((n, b) => n + b.x, 0) / spots.length, 0.5, spots.reduce((n, b) => n + b.z, 0) / spots.length);
    return { at, size: Math.max(5.5, ...spots.map((b) => Math.hypot(b.x - at.x, b.z - at.z) * 2.6)), n: focus.n };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus?.n]);

  const trip = useMemo(() => {
    if (!way) return null;
    const points = way.map(toRoom);
    const [xs, zs] = [points.map((p) => p.x), points.map((p) => p.z)];
    const [left, right, back, near] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
    return { at: new Vector3((left + right) / 2, 0, (back + near) / 2), size: Math.max(9, Math.hypot(right - left, near - back) * 1.7), n: Date.now(), steep: true };
  }, [way, toRoom]);

  const size = Math.max(room.canvasWidth, room.canvasHeight * 1.3) * SCALE;
  return (
    <div className="h-[65dvh] min-h-96 overflow-hidden rounded-2xl border border-[#DFD9C9]" role="img" aria-label="The room in 3D">
      <Canvas camera={{ position: [0, size * 0.5, size * 0.6], fov: 44, far: size * 6, near: 0.1 }} dpr={[1, 2]} flat frameloop="demand" onPointerMissed={(e) => { if (e.type === 'click') onPickGuest(null); }}>
        <color attach="background" args={['#F2ECE0']} />
        <ambientLight intensity={1.9} />
        <directionalLight position={[10, 18, 10]} intensity={1.9} />
        <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.1} minDistance={2.5} maxDistance={size * 2} />
        <Camera goal={trip ?? goal} />
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[room.canvasWidth * SCALE, room.canvasHeight * SCALE]} />
          <meshStandardMaterial color="#FBF8F1" />
        </mesh>
        {room.objects.map((o) => <Piece key={o.objectId} o={o} room={room} />)}
        <Many items={seats} y={0.2}><cylinderGeometry args={[0.22, 0.17, 0.4, 12]} /></Many>
        <Many items={backs} y={0.5}><boxGeometry args={[0.36, 0.42, 0.05]} /></Many>
        <Crowd bodies={bodies} walks={walks} onPick={onPickGuest} toRoom={toRoom} />
        {way && <Line points={way.map((p) => { const q = toRoom(p); return [q.x, 0.06, q.z] as [number, number, number]; })} color="#2F4F8F" lineWidth={5} dashed dashSize={0.25} gapSize={0.16} />}
        {kin.map((b) => (
          <group key={b.id!} position={[b.x, 0, b.z]}>
            <mesh position={[0, 0.03, 0]} rotation={[-Math.PI / 2, 0, 0]}><ringGeometry args={[0.27, b.id === selectedGuest ? 0.42 : 0.35, 24]} /><meshBasicMaterial color={b.id === selectedGuest ? '#C58A1C' : '#E2B85C'} /></mesh>
            {!walks?.by.has(b.id!) && <Label text={guests.get(b.id!)!.name.split(' ')[0]} y={guests.get(b.id!)!.ageCategory === 'child' ? 1 : 1.3} size={0.6} />}
          </group>
        ))}
      </Canvas>
    </div>
  );
}
