import React, { useRef, useState } from 'react';
import { Arc, Circle, Ellipse, Group, Layer, Line, Rect, Stage, Text } from 'react-konva';
import type Konva from 'konva';
import type { AnimatedCharacterFrame } from '../hooks/useSeatingAnimation';
import type {
  ComfortZoneType,
  GroundStyle,
  Guest,
  LayoutObject,
  VenuePaletteTheme,
} from '../types';
import { getCharacterAppearance } from '../utils/characterAppearance';

const COMFORT_FILL: Record<ComfortZoneType, string> = {
  indoor: 'rgba(220, 229, 217, 0.35)',
  covered: 'rgba(226, 239, 232, 0.45)',
  sheltered: 'rgba(236, 232, 243, 0.45)',
  heated: 'rgba(248, 235, 221, 0.55)',
  outdoor_exposed: 'rgba(244, 229, 226, 0.40)',
  wind_exposed: 'rgba(244, 218, 214, 0.50)',
  protected_route: 'rgba(198, 166, 106, 0.18)',
};

const THEME_STYLES: Record<
  VenuePaletteTheme,
  { table: string; sofa: string; aisle: string; aisleStroke: string; stage: string }
> = {
  sage_blush: {
    table: '#E7EFE5',
    sofa: '#DCE5D9',
    aisle: '#F4E5E2',
    aisleStroke: '#E0C0BA',
    stage: '#F1E7DE',
  },
  ivory_gold: {
    table: '#EDE3D0',
    sofa: '#E9DFCB',
    aisle: '#F5EBD7',
    aisleStroke: '#D8BE8C',
    stage: '#E9DEC8',
  },
  sky_marigold: {
    table: '#E3EEF5',
    sofa: '#D9E8F2',
    aisle: '#FBF0D9',
    aisleStroke: '#E5CE95',
    stage: '#E7EFF4',
  },
  peach_coral: {
    table: '#F6E4DA',
    sofa: '#F2D8CC',
    aisle: '#F8EBDD',
    aisleStroke: '#E3BEA8',
    stage: '#F4DFD4',
  },
};

function KonvaGuestCharacter({
  guest,
  frame,
  isSelected,
  isHovered,
  completionPulse,
  onClick,
  onHover,
}: {
  guest: Guest;
  frame: AnimatedCharacterFrame;
  isSelected: boolean;
  isHovered: boolean;
  completionPulse: boolean;
  onClick: () => void;
  onHover: (hovering: boolean) => void;
}) {
  const app = getCharacterAppearance(guest);
  const isStanding = frame.pose === 'standing';
  const scale = app.isChildScale * frame.settleScale;
  const legOffset = isStanding ? frame.stride * 2.5 : 0;

  return (
    <Group
      x={frame.x}
      y={frame.y + frame.bobY}
      scaleX={scale}
      scaleY={scale}
      opacity={frame.opacity}
      onClick={(e) => {
        e.cancelBubble = true;
        onClick();
      }}
      onTap={(e) => {
        e.cancelBubble = true;
        onClick();
      }}
      onMouseEnter={(e) => {
        const stage = e.target.getStage();
        if (stage) stage.container().style.cursor = 'pointer';
        onHover(true);
      }}
      onMouseLeave={(e) => {
        const stage = e.target.getStage();
        if (stage) stage.container().style.cursor = 'default';
        onHover(false);
      }}
    >
      {/* Completion gentle pulse or selection halo */}
      {(isSelected || isHovered || completionPulse) && (
        <Circle
          radius={isSelected ? 17 : 15}
          stroke={isSelected ? '#C6A66A' : '#193B2D'}
          strokeWidth={isSelected ? 2.5 : 1.5}
          fill={isSelected ? 'rgba(198,166,106,0.22)' : 'rgba(25,59,45,0.10)'}
          listening={false}
        />
      )}

      {/* Shadow */}
      <Ellipse
        x={0}
        y={isStanding ? 13 : 9.5}
        radiusX={isStanding ? 6.5 : 8}
        radiusY={2.2}
        fill="rgba(16,41,31,0.18)"
        listening={false}
      />

      {isStanding ? (
        <>
          {/* Walking legs with shoes */}
          <Rect x={-4} y={4 + legOffset * 0.4} width={2.8} height={8} cornerRadius={1.4} fill="#353E38" />
          <Ellipse x={-2.6} y={12.4 + legOffset * 0.4} radiusX={1.9} radiusY={0.95} fill="#232925" />
          <Rect x={1.2} y={4 - legOffset * 0.4} width={2.8} height={8} cornerRadius={1.4} fill="#353E38" />
          <Ellipse x={2.6} y={12.4 - legOffset * 0.4} radiusX={1.9} radiusY={0.95} fill="#232925" />
          {/* Neck */}
          <Rect x={-1.5} y={-6.4} width={3} height={2.5} cornerRadius={1} fill={app.skin} />
          {/* Standing Torso */}
          <Rect x={-5.8} y={-4.8} width={11.6} height={10.2} cornerRadius={3.8} fill={app.outfitPrimary} />
          {app.hasStole && (
            <Line points={[-3.5, -4.3, -1, 4.8]} stroke={app.outfitAccent} strokeWidth={2.2} lineCap="round" />
          )}
          {/* Swinging arms with hands */}
          <Line
            points={[-6, -3, -7.8, 2.8 - legOffset * 0.5]}
            stroke={app.outfitPrimary}
            strokeWidth={2.4}
            lineCap="round"
          />
          <Circle x={-7.8} y={3 - legOffset * 0.5} radius={1.3} fill={app.skin} />
          <Line
            points={[6, -3, 7.8, 2.8 + legOffset * 0.5]}
            stroke={app.outfitPrimary}
            strokeWidth={2.4}
            lineCap="round"
          />
          <Circle x={7.8} y={3 + legOffset * 0.5} radius={1.3} fill={app.skin} />
        </>
      ) : (
        <>
          {/* Seated lap */}
          <Rect x={-6.5} y={3.5} width={13} height={5.2} cornerRadius={2.6} fill="#353E38" />
          {/* Neck */}
          <Rect x={-1.5} y={-6.2} width={3} height={2.5} cornerRadius={1} fill={app.skin} />
          {/* Seated Torso */}
          <Rect x={-5.6} y={-4.5} width={11.2} height={9.2} cornerRadius={3.6} fill={app.outfitPrimary} />
          {app.hasStole && (
            <Line points={[-3.2, -4, -0.8, 4.2]} stroke={app.outfitAccent} strokeWidth={2.2} lineCap="round" />
          )}
          {/* Hands resting */}
          <Circle x={-4.5} y={4.2} radius={1.5} fill={app.skin} />
          <Circle x={4.5} y={4.2} radius={1.5} fill={app.skin} />
        </>
      )}

      {/* Hair back */}
      {app.hairStyle === 'bun' && <Circle x={0} y={-13.2} radius={2.6} fill={app.hairColor} />}
      {app.hairStyle === 'wavy' && (
        <Rect x={-5.5} y={-13} width={11} height={8.5} cornerRadius={4.5} fill={app.hairColor} />
      )}

      {/* Head */}
      <Circle x={0} y={-8.8} radius={4.5} fill={app.skin} />

      {/* Hair top */}
      <Arc
        x={0}
        y={-9.3}
        innerRadius={0}
        outerRadius={4.6}
        angle={180}
        rotation={180}
        fill={app.hairColor}
      />

      {/* Minimal friendly eyes */}
      <Circle x={-1.5} y={-8.7} radius={0.55} fill="#1E2421" />
      <Circle x={1.5} y={-8.7} radius={0.55} fill="#1E2421" />
    </Group>
  );
}

export interface VenueCanvas2DProps {
  canvasWidth: number;
  canvasHeight: number;
  objects: LayoutObject[];
  assignments: Record<string, string>;
  guestMap: Record<string, Guest>;
  animatedFrames: Record<string, AnimatedCharacterFrame>;
  completionPulse: boolean;
  selectedObjectId: string | null;
  selectedGuestId: string | null;
  selectedSeatId: string | null;
  zoom: number;
  snapToGrid: boolean;
  paletteTheme?: VenuePaletteTheme;
  groundStyle?: GroundStyle;
  onSelectObject: (objectId: string | null) => void;
  onSelectSeat: (seatId: string, objectId: string) => void;
  onSelectCharacter: (guestId: string, seatId: string) => void;
  onMoveObject: (objectId: string, x: number, y: number) => void;
  onDropGuestOnSeat: (guestId: string, seatId: string) => void;
}

export default function VenueCanvas2D({
  canvasWidth,
  canvasHeight,
  objects,
  assignments,
  guestMap,
  animatedFrames,
  completionPulse,
  selectedObjectId,
  selectedGuestId,
  selectedSeatId,
  zoom,
  snapToGrid,
  paletteTheme = 'sage_blush',
  groundStyle = 'ivory_hall',
  onSelectObject,
  onSelectSeat,
  onSelectCharacter,
  onMoveObject,
  onDropGuestOnSeat,
}: VenueCanvas2DProps) {
  const stageRef = useRef<Konva.Stage | null>(null);
  const [hoveredGuestId, setHoveredGuestId] = useState<string | null>(null);
  const gridStep = 20;
  const theme = THEME_STYLES[paletteTheme];
  const floorBg = groundStyle === 'garden_lawn' ? '#EDF3E7' : '#FBF8F1';

  const sortedObjects = [...objects].sort((a, b) => {
    const zWeight = (t: string) =>
      t === 'comfort_zone' || t === 'parking_zone' ? 0 : t === 'aisle' ? 1 : 2;
    return zWeight(a.type) - zWeight(b.type);
  });

  // Lookup object label by seatId for tooltip
  const seatTableMap: Record<string, { tableLabel: string; seatLabel: string }> = {};
  objects.forEach((o) => {
    o.seats.forEach((s) => {
      seatTableMap[s.seatId] = { tableLabel: o.label, seatLabel: s.label };
    });
  });

  const handleDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (e.dataTransfer.types.includes('text/guest-id')) {
      e.preventDefault();
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    const guestId = e.dataTransfer.getData('text/guest-id');
    if (!guestId || !stageRef.current) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const px = (e.clientX - rect.left) / zoom;
    const py = (e.clientY - rect.top) / zoom;

    let bestSeatId: string | null = null;
    let bestDist = 28;
    for (const obj of objects) {
      for (const seat of obj.seats) {
        const sx = obj.x + seat.relX;
        const sy = obj.y + seat.relY;
        const d = Math.hypot(px - sx, py - sy);
        if (d < bestDist) {
          bestDist = d;
          bestSeatId = seat.seatId;
        }
      }
    }
    if (bestSeatId) {
      onDropGuestOnSeat(guestId, bestSeatId);
    }
  };

  const gridLines = [];
  for (let gx = gridStep; gx < canvasWidth; gx += gridStep * 2) {
    gridLines.push(
      <Line
        key={`vx_${gx}`}
        points={[gx, 0, gx, canvasHeight]}
        stroke={groundStyle === 'garden_lawn' ? '#DCE6D3' : '#E6DFCE'}
        strokeWidth={1}
        listening={false}
      />,
    );
  }
  for (let gy = gridStep; gy < canvasHeight; gy += gridStep * 2) {
    gridLines.push(
      <Line
        key={`hy_${gy}`}
        points={[0, gy, canvasWidth, gy]}
        stroke={groundStyle === 'garden_lawn' ? '#DCE6D3' : '#E6DFCE'}
        strokeWidth={1}
        listening={false}
      />,
    );
  }

  const hoveredFrame = hoveredGuestId ? animatedFrames[hoveredGuestId] : null;
  const hoveredGuest = hoveredGuestId ? guestMap[hoveredGuestId] : null;
  const hoveredSeatInfo = hoveredFrame ? seatTableMap[hoveredFrame.seatId] : null;

  return (
    <div
      onDragOver={handleDragOver}
      onDrop={handleDrop}
      className="relative overflow-auto rounded-2xl border border-[#DFD9C9] bg-[#F2ECE0] p-3"
    >
      {/* Floating Character Hover Tooltip */}
      {hoveredGuest && hoveredFrame && (
        <div
          style={{
            left: Math.max(12, Math.min(canvasWidth * zoom - 190, hoveredFrame.x * zoom + 18)),
            top: Math.max(12, hoveredFrame.y * zoom - 44),
          }}
          className="pointer-events-none absolute z-20 rounded-xl border border-[#DFD9C9] bg-[#10291F]/95 px-3 py-2 text-xs text-[#F8F5ED] shadow-md"
        >
          <div className="font-semibold">{hoveredGuest.name}</div>
          <div className="text-[11px] text-[#DCE5D9]">
            {hoveredGuest.familyGroupName || hoveredGuest.category}
            {hoveredSeatInfo ? ` · ${hoveredSeatInfo.tableLabel} (${hoveredSeatInfo.seatLabel})` : ''}
          </div>
        </div>
      )}

      <Stage
        ref={stageRef}
        width={canvasWidth * zoom}
        height={canvasHeight * zoom}
        scaleX={zoom}
        scaleY={zoom}
        onMouseDown={(e) => {
          if (e.target === e.target.getStage()) {
            onSelectObject(null);
          }
        }}
        className="mx-auto rounded-xl shadow-sm"
      >
        {/* Layer 1: Venue Floor, Furniture & Vacant/Occupied Chair Cushions */}
        <Layer>
          <Rect
            x={0}
            y={0}
            width={canvasWidth}
            height={canvasHeight}
            fill={floorBg}
            stroke="#C6A66A"
            strokeWidth={2}
            listening={false}
          />
          {gridLines}

          {sortedObjects.map((obj) => {
            const isSelected = obj.objectId === selectedObjectId;
            const outOfBounds =
              obj.x < 0 ||
              obj.y < 0 ||
              obj.x + obj.width > canvasWidth ||
              obj.y + obj.height > canvasHeight;

            return (
              <Group
                key={obj.objectId}
                x={obj.x}
                y={obj.y}
                rotation={obj.rotation}
                draggable
                onClick={(e) => {
                  e.cancelBubble = true;
                  onSelectObject(obj.objectId);
                }}
                onTap={(e) => {
                  e.cancelBubble = true;
                  onSelectObject(obj.objectId);
                }}
                onDragEnd={(e) => {
                  let nx = e.target.x();
                  let ny = e.target.y();
                  if (snapToGrid) {
                    nx = Math.round(nx / gridStep) * gridStep;
                    ny = Math.round(ny / gridStep) * gridStep;
                    e.target.x(nx);
                    e.target.y(ny);
                  }
                  onMoveObject(obj.objectId, nx, ny);
                }}
              >
                {obj.type === 'round_table' ? (
                  <>
                    <Circle
                      x={obj.width / 2}
                      y={obj.height / 2}
                      radius={Math.min(obj.width, obj.height) / 2 - 24}
                      fill={theme.table}
                      stroke={isSelected ? '#193B2D' : outOfBounds ? '#B9382C' : '#C6A66A'}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                    />
                    <Text
                      x={12}
                      y={obj.height / 2 - 8}
                      width={obj.width - 24}
                      align="center"
                      text={obj.label}
                      fontSize={11}
                      fontStyle="bold"
                      fill="#10291F"
                      listening={false}
                    />
                  </>
                ) : obj.type === 'heater' ? (
                  <>
                    <Circle
                      x={obj.width / 2}
                      y={obj.height / 2}
                      radius={24}
                      fill="rgba(244, 180, 95, 0.22)"
                      listening={false}
                    />
                    <Circle
                      x={obj.width / 2}
                      y={obj.height / 2}
                      radius={11}
                      fill="#F6D59D"
                      stroke={isSelected ? '#193B2D' : '#C98A32'}
                      strokeWidth={isSelected ? 2.5 : 1.5}
                    />
                    <Text
                      x={-16}
                      y={obj.height + 2}
                      width={obj.width + 32}
                      align="center"
                      text={obj.label}
                      fontSize={9}
                      fill="#784A1E"
                      listening={false}
                    />
                  </>
                ) : obj.type === 'comfort_zone' || obj.type === 'parking_zone' ? (
                  <>
                    <Rect
                      width={obj.width}
                      height={obj.height}
                      cornerRadius={12}
                      fill={
                        obj.type === 'parking_zone'
                          ? 'rgba(218, 224, 232, 0.45)'
                          : COMFORT_FILL[obj.comfortType]
                      }
                      stroke={isSelected ? '#193B2D' : '#8A8982'}
                      strokeWidth={isSelected ? 2 : 1}
                      dash={[6, 4]}
                    />
                    <Text
                      x={10}
                      y={8}
                      text={`${obj.label} (${obj.comfortType.replace('_', ' ')})`}
                      fontSize={11}
                      fontStyle="bold"
                      fill="#394A40"
                      listening={false}
                    />
                  </>
                ) : obj.type === 'stage' || obj.type === 'mandap_or_focal' ? (
                  <>
                    <Rect
                      width={obj.width}
                      height={obj.height}
                      cornerRadius={10}
                      fill={theme.stage}
                      stroke={isSelected ? '#193B2D' : '#C6A66A'}
                      strokeWidth={isSelected ? 2.5 : 2}
                    />
                    <Text
                      x={8}
                      y={obj.height / 2 - 8}
                      width={obj.width - 16}
                      align="center"
                      text={obj.label}
                      fontSize={13}
                      fontStyle="bold"
                      fill="#10291F"
                      listening={false}
                    />
                  </>
                ) : obj.type === 'aisle' ? (
                  <>
                    <Rect
                      width={obj.width}
                      height={obj.height}
                      cornerRadius={6}
                      fill={theme.aisle}
                      stroke={isSelected ? '#193B2D' : theme.aisleStroke}
                      strokeWidth={1.5}
                      dash={[5, 5]}
                    />
                    <Text
                      x={4}
                      y={obj.height / 2 - 7}
                      width={obj.width - 8}
                      align="center"
                      text={obj.label}
                      fontSize={10}
                      fill="#6E423C"
                      listening={false}
                    />
                  </>
                ) : (
                  <>
                    <Rect
                      width={obj.width}
                      height={obj.height}
                      cornerRadius={8}
                      fill={
                        obj.type === 'sofa' || obj.type === 'armchair'
                          ? theme.sofa
                          : obj.type === 'entrance' || obj.type === 'exit'
                          ? '#E2EFE8'
                          : obj.type === 'buffet'
                          ? '#F8EBDD'
                          : theme.table
                      }
                      stroke={isSelected ? '#193B2D' : outOfBounds ? '#B9382C' : '#B9AE96'}
                      strokeWidth={isSelected ? 2.5 : 1.2}
                    />
                    <Text
                      x={6}
                      y={obj.seats.length ? 4 : obj.height / 2 - 7}
                      width={obj.width - 12}
                      align="center"
                      text={obj.label}
                      fontSize={10}
                      fontStyle="bold"
                      fill="#10291F"
                      listening={false}
                    />
                  </>
                )}

                {/* Chair Cushions (Vacant & Occupied Base) */}
                {obj.seats.map((seat) => {
                  const isOccupied = Boolean(assignments[seat.seatId]);
                  const isSelectedSeat = seat.seatId === selectedSeatId;

                  return (
                    <Group
                      key={seat.seatId}
                      x={seat.relX}
                      y={seat.relY}
                      onClick={(e) => {
                        e.cancelBubble = true;
                        onSelectSeat(seat.seatId, obj.objectId);
                      }}
                      onTap={(e) => {
                        e.cancelBubble = true;
                        onSelectSeat(seat.seatId, obj.objectId);
                      }}
                    >
                      {isSelectedSeat && (
                        <Circle
                          radius={15}
                          stroke="#C6A66A"
                          strokeWidth={2.5}
                          fill="rgba(198,166,106,0.18)"
                        />
                      )}
                      <Circle
                        radius={11}
                        fill={isOccupied ? '#DCE5D9' : '#FFFFFF'}
                        stroke={
                          seat.isAccessible
                            ? '#5B4B8A'
                            : seat.reservedForGuestId
                            ? '#C6A66A'
                            : '#8A8982'
                        }
                        strokeWidth={seat.isAccessible ? 1.8 : 1.1}
                        dash={isOccupied ? undefined : [3, 2]}
                      />
                      {!isOccupied && seat.isAccessible && (
                        <Text
                          x={-8}
                          y={-4.5}
                          width={16}
                          align="center"
                          text="A"
                          fontSize={8.5}
                          fontStyle="bold"
                          fill="#5B4B8A"
                          listening={false}
                        />
                      )}
                    </Group>
                  );
                })}
              </Group>
            );
          })}
        </Layer>

        {/* Layer 2: Live Illustrated Guest Characters */}
        <Layer>
          {Object.values(animatedFrames).map((frame) => {
            const guest = guestMap[frame.guestId];
            if (!guest) return null;
            return (
              <KonvaGuestCharacter
                key={frame.guestId}
                guest={guest}
                frame={frame}
                isSelected={selectedGuestId === frame.guestId}
                isHovered={hoveredGuestId === frame.guestId}
                completionPulse={completionPulse}
                onClick={() => onSelectCharacter(frame.guestId, frame.seatId)}
                onHover={(h) => setHoveredGuestId(h ? frame.guestId : null)}
              />
            );
          })}
        </Layer>
      </Stage>
    </div>
  );
}
