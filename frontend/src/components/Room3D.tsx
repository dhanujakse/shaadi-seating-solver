import { useLayoutEffect, useMemo, useRef } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { CanvasTexture, Color, type InstancedMesh, Object3D } from 'three';
import { clothesOf, seatPoint } from '../room';
import type { Guest, Room, RoomObject } from '../types';

const SCALE = 0.025;

/** Hundreds of identical shapes drawn in a single step, so large halls stay smooth. */
function Many({ items, y, children }: { items: { x: number; z: number; color: string }[]; y: number; children: React.ReactNode }) {
  const mesh = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const spot = new Object3D();
    const color = new Color();
    items.forEach((it, i) => {
      spot.position.set(it.x, y, it.z);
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

function Label({ text, y }: { text: string; y: number }) {
  const texture = useMemo(() => {
    const c = document.createElement('canvas');
    [c.width, c.height] = [256, 64];
    const g = c.getContext('2d')!;
    g.fillStyle = 'rgba(255,255,255,0.88)';
    g.beginPath();
    g.roundRect(4, 8, 248, 48, 20);
    g.fill();
    g.fillStyle = '#10291F';
    g.font = '600 28px sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 33, 232);
    return new CanvasTexture(c);
  }, [text]);
  useLayoutEffect(() => () => texture.dispose(), [texture]);
  return <sprite position={[0, y, 0]} scale={[1.9, 0.48, 1]}><spriteMaterial map={texture} transparent /></sprite>;
}

function Piece({ o, room }: { o: RoomObject; room: Room }) {
  const [w, d] = [o.width * SCALE, o.height * SCALE];
  const flat = ['aisle', 'comfort_zone', 'parking_zone', 'chair'].includes(o.type);
  const tall = o.type === 'stage' || o.type === 'mandap_or_focal' ? 0.4 : o.type === 'sofa' || o.type === 'armchair' ? 0.35 : 0.65;
  const color = { stage: '#EAD9B5', mandap_or_focal: '#EAD9B5', aisle: '#F0D9D3', comfort_zone: '#DCE9DF', parking_zone: '#D7DDE8', buffet: '#EFD2AE', sofa: '#B7CEB5', armchair: '#B7CEB5' }[o.type as string] ?? '#F4EFE4';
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
        {o.label && <Label text={o.label} y={o.type === 'stage' ? 1.5 : flat ? 0.9 : 1.6} />}
      </group>
    </group>
  );
}

export default function Room3D({ room, guests }: { room: Room; guests: Map<string, Guest> }) {
  const { chairs, bodies, heads } = useMemo(() => {
    const chairs: { x: number; z: number; color: string }[] = [];
    const bodies: typeof chairs = [];
    const heads: typeof chairs = [];
    for (const o of room.objects) {
      for (const s of o.seats) {
        const p = seatPoint(o, s);
        const at = { x: (p.x - room.canvasWidth / 2) * SCALE, z: (p.y - room.canvasHeight / 2) * SCALE };
        chairs.push({ ...at, color: s.isAccessible ? '#8FA0E0' : '#E3C9A0' });
        const g = guests.get(room.assignments[s.seatId]);
        if (g) {
          bodies.push({ ...at, color: clothesOf(g.familyGroupId ?? g.familyGroupName ?? g.guestId) });
          heads.push({ ...at, color: '#D9A37C' });
        }
      }
    }
    return { chairs, bodies, heads };
  }, [room, guests]);
  const size = Math.max(room.canvasWidth, room.canvasHeight * 1.3) * SCALE;
  return (
    <div className="h-[65dvh] min-h-96 overflow-hidden rounded-2xl border border-[#DFD9C9]" role="img" aria-label="The room in 3D">
      <Canvas camera={{ position: [0, size * 0.55, size * 0.62], fov: 44, far: size * 6 }} dpr={[1, 2]} flat frameloop="demand">
        <color attach="background" args={['#F2ECE0']} />
        <ambientLight intensity={2.2} />
        <directionalLight position={[10, 18, 10]} intensity={1.5} />
        <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.1} minDistance={4} maxDistance={size * 2} />
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[room.canvasWidth * SCALE, room.canvasHeight * SCALE]} />
          <meshStandardMaterial color="#FBF8F1" />
        </mesh>
        {room.objects.map((o) => <Piece key={o.objectId} o={o} room={room} />)}
        <Many items={chairs} y={0.2}><cylinderGeometry args={[0.22, 0.17, 0.4, 12]} /></Many>
        <Many items={bodies} y={0.6}><capsuleGeometry args={[0.15, 0.26, 4, 10]} /></Many>
        <Many items={heads} y={0.98}><sphereGeometry args={[0.13, 12, 12]} /></Many>
      </Canvas>
    </div>
  );
}
