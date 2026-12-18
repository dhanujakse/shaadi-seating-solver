import React, { useState } from 'react';
import { Canvas } from '@react-three/fiber';
import { OrbitControls, Text } from '@react-three/drei';
import type { GroundStyle, Guest, LayoutObject, VenuePaletteTheme } from '../types';

const SCALE = 0.025;

const THEME_3D: Record<
  VenuePaletteTheme,
  { table: string; sofa: string; cushion: string; stage: string; aisle: string }
> = {
  sage_blush: {
    table: '#EEF3EC',
    sofa: '#B7CEB5',
    cushion: '#ECC9C6',
    stage: '#F5ECE4',
    aisle: '#F4DFDA',
  },
  ivory_gold: {
    table: '#F2E7D3',
    sofa: '#DFD2B8',
    cushion: '#D5B97F',
    stage: '#EFE4CD',
    aisle: '#F6EBD4',
  },
  sky_marigold: {
    table: '#E6F0F7',
    sofa: '#BED8EB',
    cushion: '#F4D98C',
    stage: '#EAEFF5',
    aisle: '#FBF1D6',
  },
  peach_coral: {
    table: '#F8E3D8',
    sofa: '#EBB7A4',
    cushion: '#F4D2C4',
    stage: '#F5E0D5',
    aisle: '#FCEAD9',
  },
};

function to3D(px: number, py: number, cw: number, ch: number): [number, number] {
  return [(px - cw / 2) * SCALE, (py - ch / 2) * SCALE];
}

export default function VenuePreview3D({
  canvasWidth,
  canvasHeight,
  objects,
  assignments,
  guestMap,
  selectedObjectId,
  paletteTheme = 'sage_blush',
  groundStyle = 'ivory_hall',
  onSelectObject,
}: {
  canvasWidth: number;
  canvasHeight: number;
  objects: LayoutObject[];
  assignments: Record<string, string>;
  guestMap: Record<string, Guest>;
  selectedObjectId: string | null;
  paletteTheme?: VenuePaletteTheme;
  groundStyle?: GroundStyle;
  onSelectObject: (id: string | null) => void;
}) {
  const [hoveredInfo, setHoveredInfo] = useState<string>(
    'Drag to orbit, scroll to zoom, or click any table, heater, or seat',
  );
  const floorW = canvasWidth * SCALE;
  const floorH = canvasHeight * SCALE;
  const t3d = THEME_3D[paletteTheme];
  const floorColor = groundStyle === 'garden_lawn' ? '#B9CEAA' : '#FBF8F1';

  return (
    <div className="relative h-[620px] w-full overflow-hidden rounded-2xl border border-[#DFD9C9] bg-[#EFE8D8]">
      <div className="pointer-events-none absolute top-3 left-3 z-10 rounded-xl border border-[#DFD9C9] bg-[#FBF8F1]/92 px-3.5 py-2 text-xs text-[#10291F] shadow-xs">
        <strong>Synced 3D Preview:</strong> {hoveredInfo}
      </div>

      <Canvas camera={{ position: [0, 13.5, 15.5], fov: 44 }} shadows>
        <color attach="background" args={['#F2ECE0']} />
        <ambientLight intensity={0.85} />
        <directionalLight position={[10, 18, 10]} intensity={0.95} castShadow />
        <OrbitControls makeDefault maxPolarAngle={Math.PI / 2.1} minDistance={5} maxDistance={36} />

        {/* Venue Floor (Ivory Hall or Pastel Garden Lawn) */}
        <mesh
          rotation={[-Math.PI / 2, 0, 0]}
          position={[0, 0, 0]}
          receiveShadow
          onClick={() => onSelectObject(null)}
        >
          <planeGeometry args={[floorW, floorH]} />
          <meshStandardMaterial color={floorColor} />
        </mesh>

        {/* Subtle Perimeter Border */}
        <mesh position={[0, 0.03, -floorH / 2]}>
          <boxGeometry args={[floorW, 0.06, 0.12]} />
          <meshStandardMaterial color="#C6A66A" />
        </mesh>
        <mesh position={[0, 0.03, floorH / 2]}>
          <boxGeometry args={[floorW, 0.06, 0.12]} />
          <meshStandardMaterial color="#C6A66A" />
        </mesh>

        {objects.map((obj) => {
          const [cx, cz] = to3D(
            obj.x + obj.width / 2,
            obj.y + obj.height / 2,
            canvasWidth,
            canvasHeight,
          );
          const w = obj.width * SCALE;
          const d = obj.height * SCALE;
          const rotY = (-obj.rotation * Math.PI) / 180;
          const isSel = obj.objectId === selectedObjectId;

          return (
            <group
              key={obj.objectId}
              position={[cx, 0, cz]}
              rotation={[0, rotY, 0]}
              onClick={(e) => {
                e.stopPropagation();
                onSelectObject(obj.objectId);
                const seatedCount = obj.seats.filter((s) => assignments[s.seatId]).length;
                setHoveredInfo(
                  obj.seats.length > 0
                    ? `${obj.label} — ${seatedCount}/${obj.seats.length} seated (${obj.comfortType})`
                    : `${obj.label} (${obj.type})`,
                );
              }}
            >
              {obj.type === 'round_table' ? (
                <group>
                  {/* Draped table cloth */}
                  <mesh position={[0, 0.36, 0]} castShadow>
                    <cylinderGeometry
                      args={[
                        Math.min(w, d) / 2 - 0.52,
                        Math.min(w, d) / 2 - 0.44,
                        0.72,
                        28,
                      ]}
                    />
                    <meshStandardMaterial color={isSel ? '#C6A66A' : t3d.table} />
                  </mesh>
                  {/* Floral centerpiece */}
                  <mesh position={[0, 0.8, 0]}>
                    <sphereGeometry args={[0.18, 14, 14]} />
                    <meshStandardMaterial color={t3d.cushion} />
                  </mesh>
                </group>
              ) : obj.type === 'heater' ? (
                <group>
                  <mesh position={[0, 0.9, 0]} castShadow>
                    <cylinderGeometry args={[0.05, 0.14, 1.8, 12]} />
                    <meshStandardMaterial color="#B9A789" />
                  </mesh>
                  <mesh position={[0, 1.85, 0]}>
                    <coneGeometry args={[0.42, 0.18, 20]} />
                    <meshStandardMaterial color="#D9B46A" emissive="#D98A32" emissiveIntensity={0.35} />
                  </mesh>
                </group>
              ) : obj.type === 'comfort_zone' || obj.type === 'parking_zone' ? (
                <mesh position={[0, 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[w, d]} />
                  <meshStandardMaterial
                    color={obj.comfortType === 'outdoor_exposed' ? '#F4E5E2' : '#DCE5D9'}
                    transparent
                    opacity={0.42}
                  />
                </mesh>
              ) : obj.type === 'stage' || obj.type === 'mandap_or_focal' ? (
                <group>
                  <mesh position={[0, 0.22, 0]} castShadow>
                    <boxGeometry args={[w, 0.44, d]} />
                    <meshStandardMaterial color={isSel ? '#C6A66A' : t3d.stage} />
                  </mesh>
                  {/* Subtle backdrop arch / focal frame */}
                  <mesh position={[0, 0.95, -d / 2 + 0.12]}>
                    <boxGeometry args={[w * 0.72, 1.1, 0.12]} />
                    <meshStandardMaterial color={t3d.sofa} />
                  </mesh>
                </group>
              ) : obj.type === 'aisle' ? (
                <mesh position={[0, 0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <planeGeometry args={[w, d]} />
                  <meshStandardMaterial color={t3d.aisle} />
                </mesh>
              ) : obj.type === 'chair' ? (
                <mesh position={[0, 0.02, 0]}>
                  <boxGeometry args={[w, 0.03, d]} />
                  <meshStandardMaterial color="#EFE8D8" transparent opacity={0.35} />
                </mesh>
              ) : (
                <group>
                  <mesh position={[0, 0.32, 0]} castShadow>
                    <boxGeometry args={[w, obj.type === 'sofa' ? 0.46 : 0.64, d]} />
                    <meshStandardMaterial
                      color={
                        isSel
                          ? '#C6A66A'
                          : obj.type === 'sofa' || obj.type === 'armchair'
                          ? t3d.sofa
                          : obj.type === 'buffet'
                          ? '#F8EBDD'
                          : t3d.table
                      }
                    />
                  </mesh>
                  {obj.type === 'sofa' && (
                    <mesh position={[0, 0.62, -d * 0.32]}>
                      <boxGeometry args={[w * 0.92, 0.22, d * 0.25]} />
                      <meshStandardMaterial color={t3d.cushion} />
                    </mesh>
                  )}
                </group>
              )}

              <Text
                position={[0, obj.type === 'stage' ? 1.7 : obj.type === 'heater' ? 2.15 : 1.05, 0]}
                fontSize={0.24}
                color="#10291F"
                anchorX="center"
                anchorY="middle"
              >
                {obj.label}
              </Text>

              {/* Individual 3D Chairs with Backrests + Guest Indicators */}
              {obj.seats.map((seat) => {
                const sx = (seat.relX - obj.width / 2) * SCALE;
                const sz = (seat.relY - obj.height / 2) * SCALE;
                const gid = assignments[seat.seatId];
                const g = gid ? guestMap[gid] : undefined;
                return (
                  <group
                    key={seat.seatId}
                    position={[sx, 0, sz]}
                    onPointerOver={(e) => {
                      e.stopPropagation();
                      setHoveredInfo(
                        g
                          ? `${seat.label}: ${g.name} (${g.familyGroupName || g.category})`
                          : `${seat.label}: Available${seat.isAccessible ? ' · Accessible' : ''}`,
                      );
                    }}
                  >
                    {/* Chair seat */}
                    <mesh position={[0, 0.25, 0]} castShadow>
                      <cylinderGeometry args={[0.2, 0.18, 0.08, 16]} />
                      <meshStandardMaterial
                        color={g ? '#193B2D' : seat.isAccessible ? '#8F7EB8' : t3d.cushion}
                      />
                    </mesh>
                    {/* Chair pedestal */}
                    <mesh position={[0, 0.12, 0]}>
                      <cylinderGeometry args={[0.04, 0.08, 0.24, 10]} />
                      <meshStandardMaterial color="#8A7652" />
                    </mesh>
                    {/* Seated Guest Badge */}
                    {g && (
                      <mesh position={[0, 0.52, 0]}>
                        <sphereGeometry args={[0.15, 16, 16]} />
                        <meshStandardMaterial color="#C6A66A" />
                      </mesh>
                    )}
                  </group>
                );
              })}
            </group>
          );
        })}
      </Canvas>
    </div>
  );
}
