import { useCallback, useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { BoxGeometry, CapsuleGeometry, Color, CylinderGeometry, Euler, type InstancedMesh, Matrix4, Object3D, Quaternion, SphereGeometry, TorusGeometry, Vector3, type BufferGeometry } from 'three';
import type { Look } from '../room';
import { along, type Walks } from '../walks';

/** Someone in the 3D room. `turn` is the way they face when they sit. */
export interface Body { id: string | null; look: Look; x: number; z: number; y?: number; turn: number; faded: boolean }

// The shapes people are built from. Each is drawn once for everybody, which keeps 400 people smooth.
const SHAPES = {
  chest: new CapsuleGeometry(0.125, 0.16, 4, 10),
  dress: new CylinderGeometry(0.1, 0.21, 0.42, 12),
  lap: new BoxGeometry(0.26, 0.12, 0.3),
  limb: new CapsuleGeometry(0.042, 0.24, 3, 6),
  ball: new SphereGeometry(0.135, 14, 12),
  cap: new SphereGeometry(0.146, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2),
  dot: new SphereGeometry(0.02, 6, 6),
  stick: new CylinderGeometry(0.014, 0.014, 0.5, 6),
  ring: new TorusGeometry(0.2, 0.024, 6, 18),
  garland: new TorusGeometry(0.115, 0.03, 6, 14),
} satisfies Record<string, BufferGeometry>;
type Shape = keyof typeof SHAPES;

interface Part { shape: Shape; body: number; color: string; sit: Matrix4; stand: Matrix4; swing: number; hinge: number }

const at = (x: number, y: number, z: number, [rx, ry, rz] = [0, 0, 0], [sx, sy, sz] = [1, 1, 1]) =>
  new Matrix4().compose(new Vector3(x, y, z), new Quaternion().setFromEuler(new Euler(rx, ry, rz)), new Vector3(sx, sy, sz));
const GONE = new Matrix4().makeScale(0, 0, 0);

/** Builds one person, feet on the floor and facing +z, both sitting and standing. */
function build(look: Look, body: number): Part[] {
  const parts: Part[] = [];
  const add = (shape: Shape, color: string, sit: Matrix4, stand = sit, swing = 0, hinge = 0) => parts.push({ shape, body, color, sit, stand: look.wheelchair ? sit : stand, swing: look.wheelchair ? 0 : swing, hinge });
  const [woman, child, old] = [look.gender === 'female', look.age === 'child', look.age === 'elderly'];
  const { clothes, skin, hair } = look;
  add('chest', clothes, at(0, 0.62, 0), at(0, 0.6, 0));
  add('ball', skin, at(0, 0.94, 0), at(0, 0.92, 0));
  for (const side of [-1, 1]) {
    add('dot', '#2A211B', at(side * 0.05, 0.955, 0.127), at(side * 0.05, 0.935, 0.127));
    add('limb', clothes, at(side * 0.165, 0.6, 0.05, [-0.5, 0, side * 0.12], [0.85, 0.8, 0.85]), at(side * 0.165, 0.56, 0, [0, 0, side * 0.12], [0.85, 0.9, 0.85]), side * -0.5, 0.7);
    add('limb', woman ? clothes : child ? skin : '#EFE7D6', at(side * 0.075, 0.44, 0.15, [Math.PI / 2, 0, 0]), at(side * 0.075, 0.2, 0), side * 0.6, 0.38);
  }
  if (woman) add('dress', clothes, GONE, at(0, 0.32, 0));
  add('lap', clothes, at(0, 0.46, 0.06), GONE);
  if (old && !woman && look.gender === 'male') { // bald on top, white hair around, and a beard
    add('cap', hair, at(0, 0.93, -0.012, [-1.5, 0, 0], [1, 1, 0.8]), at(0, 0.91, -0.012, [-1.5, 0, 0], [1, 1, 0.8]));
    add('ball', hair, at(0, 0.86, 0.07, [0, 0, 0], [0.62, 0.5, 0.6]), at(0, 0.84, 0.07, [0, 0, 0], [0.62, 0.5, 0.6]));
  } else {
    add('cap', hair, at(0, 0.95, -0.012, [-0.35, 0, 0]), at(0, 0.93, -0.012, [-0.35, 0, 0]));
  }
  if (woman && old) add('ball', hair, at(0, 1.0, -0.15, [0, 0, 0], [0.5, 0.5, 0.5]), at(0, 0.98, -0.15, [0, 0, 0], [0.5, 0.5, 0.5]));
  if (woman && look.age === 'adult') add('ball', hair, at(0, 0.8, -0.09, [0, 0, 0], [0.95, 1.7, 0.55]), at(0, 0.78, -0.09, [0, 0, 0], [0.95, 1.7, 0.55]));
  if (woman && child) for (const side of [-1, 1]) add('ball', hair, at(side * 0.17, 0.95, -0.02, [0, 0, 0], [0.42, 0.55, 0.42]), at(side * 0.17, 0.93, -0.02, [0, 0, 0], [0.42, 0.55, 0.42]));
  if (look.gender === 'male' && look.age === 'adult') add('limb', hair, at(0, 0.9, 0.128, [0, 0, Math.PI / 2], [0.3, 0.32, 0.3]), at(0, 0.88, 0.128, [0, 0, Math.PI / 2], [0.3, 0.32, 0.3]));
  if (old && !look.wheelchair) add('stick', '#7A5230', at(0.24, 0.25, 0.14), at(0.24, 0.25, 0.1), 0.4, 0.5);
  if (look.host) add('garland', '#F08A1D', at(0, 0.74, 0.03, [1.15, 0, 0], [1, 1.25, 1]), at(0, 0.72, 0.03, [1.15, 0, 0], [1, 1.25, 1]));
  if (look.wheelchair) {
    for (const side of [-1, 1]) add('ring', '#4357A8', at(side * 0.22, 0.24, 0, [0, Math.PI / 2, 0]));
    add('lap', '#4357A8', at(0, 0.62, -0.17, [0, 0, 0], [1.3, 3, 0.16]));
    add('lap', '#4357A8', at(0, 0.36, 0.02, [0, 0, 0], [1.3, 0.4, 1.1]));
  }
  return parts;
}

export default function Crowd({ bodies, walks, onPick, toRoom }: { bodies: Body[]; walks: Walks | null; onPick: (id: string) => void; toRoom: (p: { x: number; y: number }) => { x: number; z: number } }) {
  const invalidate = useThree((s) => s.invalidate);
  const meshes = useRef<Partial<Record<Shape, InstancedMesh>>>({});
  const { groups, byBody } = useMemo(() => {
    const groups = Object.fromEntries(Object.keys(SHAPES).map((k) => [k, [] as Part[]])) as Record<Shape, Part[]>;
    const byBody = bodies.map((b, i) => build(b.look, i).map((part) => ({ part, slot: groups[part.shape].push(part) - 1 })));
    return { groups, byBody };
  }, [bodies]);

  /** Puts person `i` on their chair, or at the right spot of their walk. */
  const place = useCallback((i: number, time: number | null) => {
    const b = bodies[i];
    const walk = time !== null && b.id ? walks?.by.get(b.id) : undefined;
    const where = new Object3D();
    let stride: number | null = null;
    let hidden = false;
    where.position.set(b.x, b.y ?? 0, b.z);
    where.rotation.y = b.turn;
    if (walk && time! < walk.delay + walk.duration) {
      const now = along(walk, time!);
      const p = toRoom(now);
      hidden = time! < walk.delay;
      stride = (time! - walk.delay) / 95;
      where.position.set(p.x, b.look.wheelchair ? 0 : Math.abs(Math.sin(stride)) * 0.03, p.z);
      where.rotation.y = Math.atan2(now.dx, now.dy);
    }
    where.scale.setScalar(hidden ? 0 : b.look.age === 'child' ? 0.74 : 1);
    where.updateMatrix();
    const m = new Matrix4();
    for (const { part, slot } of byBody[i]) {
      m.copy(where.matrix);
      if (stride !== null && part.swing) m.multiply(at(0, part.hinge, 0, [Math.sin(stride) * part.swing, 0, 0])).multiply(at(0, -part.hinge, 0));
      m.multiply(stride !== null ? part.stand : part.sit);
      meshes.current[part.shape]?.setMatrixAt(slot, m);
    }
  }, [bodies, byBody, walks, toRoom]);

  const refresh = useCallback(() => {
    for (const mesh of Object.values(meshes.current)) {
      if (!mesh) continue;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.boundingSphere = null; // worked out again at the next tap
    }
  }, []);

  useLayoutEffect(() => {
    const color = new Color();
    const floor = new Color('#EFEADD');
    for (const [shape, parts] of Object.entries(groups) as [Shape, Part[]][]) {
      const mesh = meshes.current[shape];
      parts.forEach((p, slot) => mesh?.setColorAt(slot, bodies[p.body].faded ? color.set(p.color).lerp(floor, 0.86) : color.set(p.color)));
      if (mesh?.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    bodies.forEach((_, i) => place(i, walks ? performance.now() - walks.startedAt : null));
    refresh();
    invalidate();
  }, [bodies, groups, place, refresh, walks, invalidate]);

  useFrame(() => {
    if (!walks) return;
    const time = performance.now() - walks.startedAt;
    bodies.forEach((b, i) => { if (b.id && walks.by.has(b.id)) place(i, time); });
    refresh();
    invalidate();
  });

  return (
    <>
      {(Object.keys(SHAPES) as Shape[]).map((shape) => groups[shape].length > 0 && (
        <instancedMesh
          key={`${shape}${groups[shape].length}`} ref={(mesh) => { if (mesh) meshes.current[shape] = mesh; }} args={[SHAPES[shape], undefined, groups[shape].length]} frustumCulled={false} dispose={null}
          onClick={(e: ThreeEvent<MouseEvent>) => {
            const id = e.instanceId === undefined ? null : bodies[groups[shape][e.instanceId].body].id;
            if (id && e.delta < 6) { e.stopPropagation(); onPick(id); }
          }}
        ><meshStandardMaterial /></instancedMesh>
      ))}
    </>
  );
}
