import React, { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { useNavigate, useOutletContext, useParams } from 'react-router-dom';
import {
  Accessibility,
  AlertTriangle,
  ArrowRightLeft,
  Box,
  CheckCircle2,
  Copy,
  Cpu,
  Grid,
  History,
  Image as ImageIcon,
  Loader2,
  Maximize2,
  Play,
  Plus,
  Redo2,
  RotateCw,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Users,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { api } from '../api';
import type { WorkspaceContextValue } from '../components/AppShell';
import GuestCharacterSvg from '../components/GuestCharacterSvg';
import VenueCanvas2D from '../components/VenueCanvas2D';
import { Badge, Button, Card, Input, Modal, Select } from '../components/ui';
import { useMotionPreference } from '../hooks/useMotionPreference';
import { useSeatingAnimation } from '../hooks/useSeatingAnimation';
import type {
  ComfortZoneType,
  GroundStyle,
  Guest,
  Layout,
  LayoutObject,
  LayoutVersion,
  ObjectType,
  OptimizationResult,
  SeatNode,
  TemplateType,
  VenuePaletteTheme,
} from '../types';

const VenuePreview3D = lazy(() => import('../components/VenuePreview3D'));

const TEMPLATE_OPTIONS: { value: TemplateType; label: string }[] = [
  { value: 'two_block', label: 'Traditional Two-Block (Central Aisle)' },
  { value: 'round_table', label: 'Round Tables' },
  { value: 'long_table', label: 'Long Banquet Tables' },
  { value: 'u_shape', label: 'U-Shaped Formation' },
  { value: 'semi_circular', label: 'Semi-Circular Arcs' },
  { value: 'lounge', label: 'Lounge & Sofa Clusters' },
  { value: 'mixed', label: 'Mixed / Winter Lawn Zones' },
];

const STYLE_GALLERY: {
  title: string;
  subtitle: string;
  img: string;
  template: TemplateType;
  theme: VenuePaletteTheme;
  ground: GroundStyle;
}[] = [
  {
    title: 'Pastel Sage & Blush Lounge',
    subtitle: 'U-shaped cushioned sofas around coffee tables in a courtyard',
    img: '/assets/seating/ref-5.jpeg',
    template: 'lounge',
    theme: 'sage_blush',
    ground: 'ivory_hall',
  },
  {
    title: 'Winter Heated Mixed Lawn',
    subtitle: 'Round tables, banquet wings, VIP aisle sofas & patio heaters',
    img: '/assets/seating/ref-6.jpeg',
    template: 'mixed',
    theme: 'ivory_gold',
    ground: 'garden_lawn',
  },
  {
    title: 'Sky & Marigold Daytime Round',
    subtitle: 'Pastel blue & butter-yellow round table clusters facing stage',
    img: '/assets/seating/ref-4.jpeg',
    template: 'round_table',
    theme: 'sky_marigold',
    ground: 'garden_lawn',
  },
  {
    title: 'Coral Peach Courtyard U-Shape',
    subtitle: 'Multi-wing banquet tables framing a central stage',
    img: '/assets/seating/ref-7.jpeg',
    template: 'u_shape',
    theme: 'peach_coral',
    ground: 'garden_lawn',
  },
  {
    title: 'Curved Lawn Amphitheater',
    subtitle: 'Semi-circular chair arcs wrapping the central ceremony space',
    img: '/assets/seating/ref-2.jpg',
    template: 'semi_circular',
    theme: 'ivory_gold',
    ground: 'garden_lawn',
  },
  {
    title: 'Two-Block Floral Aisle',
    subtitle: 'Traditional left & right chair blocks with central processional aisle',
    img: '/assets/seating/ref-8.jpg',
    template: 'two_block',
    theme: 'sage_blush',
    ground: 'garden_lawn',
  },
  {
    title: 'Grand Mixed Symmetry',
    subtitle: 'Curved, long, and round tables balanced along an illuminated aisle',
    img: '/assets/seating/ref-3.jpg',
    template: 'mixed',
    theme: 'ivory_gold',
    ground: 'garden_lawn',
  },
];

const PALETTE_ITEMS: { type: ObjectType; label: string; seatCount: number; w: number; h: number }[] = [
  { type: 'round_table', label: 'Round Table (8)', seatCount: 8, w: 128, h: 128 },
  { type: 'rect_table', label: 'Long Table (8)', seatCount: 8, w: 160, h: 96 },
  { type: 'square_table', label: 'Square Table (4)', seatCount: 4, w: 100, h: 100 },
  { type: 'chair', label: 'Chair Row (5)', seatCount: 5, w: 186, h: 42 },
  { type: 'chair', label: 'Single Chair', seatCount: 1, w: 48, h: 42 },
  { type: 'sofa', label: 'Lounge Sofa (3)', seatCount: 3, w: 132, h: 56 },
  { type: 'armchair', label: 'Armchair (1)', seatCount: 1, w: 56, h: 54 },
  { type: 'stage', label: 'Stage / Focal Area', seatCount: 0, w: 280, h: 84 },
  { type: 'aisle', label: 'Aisle / Walkway', seatCount: 0, w: 60, h: 240 },
  { type: 'buffet', label: 'Buffet Counter', seatCount: 0, w: 72, h: 190 },
  { type: 'heater', label: 'Patio Heater', seatCount: 0, w: 32, h: 32 },
  { type: 'entrance', label: 'Entrance', seatCount: 0, w: 140, h: 44 },
  { type: 'exit', label: 'Exit', seatCount: 0, w: 64, h: 86 },
  { type: 'parking_zone', label: 'Parking / Drop-off Zone', seatCount: 0, w: 190, h: 120 },
  { type: 'comfort_zone', label: 'Winter Comfort Zone', seatCount: 0, w: 260, h: 200 },
];

function buildSeatsForObject(
  objectId: string,
  label: string,
  type: ObjectType,
  count: number,
  w: number,
  h: number,
): SeatNode[] {
  if (count <= 0) return [];
  const seats: SeatNode[] = [];
  if (type === 'round_table' || type === 'square_table') {
    const r = Math.min(w, h) / 2 - 8;
    const cx = w / 2;
    const cy = h / 2;
    for (let i = 0; i < count; i++) {
      const a = (2 * Math.PI * i) / count - Math.PI / 2;
      seats.push({
        seatId: `${objectId}_s${i + 1}`,
        label: `${label}-S${i + 1}`,
        relX: Math.round(cx + r * Math.cos(a)),
        relY: Math.round(cy + r * Math.sin(a)),
        isAccessible: i === 0,
      });
    }
    return seats;
  }
  if (type === 'rect_table') {
    const perSide = Math.max(1, Math.ceil(count / 2));
    const step = (w - 28) / perSide;
    let idx = 1;
    for (let i = 0; i < perSide && idx <= count; i++) {
      const sx = 14 + step * (i + 0.5);
      seats.push({
        seatId: `${objectId}_s${idx}`,
        label: `${label}-S${idx}`,
        relX: Math.round(sx),
        relY: 14,
        isAccessible: idx === 1,
      });
      idx++;
      if (idx <= count) {
        seats.push({
          seatId: `${objectId}_s${idx}`,
          label: `${label}-S${idx}`,
          relX: Math.round(sx),
          relY: Math.round(h - 14),
          isAccessible: false,
        });
        idx++;
      }
    }
    return seats;
  }
  const step = count === 1 ? 0 : (w - 40) / (count - 1);
  for (let i = 0; i < count; i++) {
    seats.push({
      seatId: `${objectId}_s${i + 1}`,
      label: `${label}-${i + 1}`,
      relX: Math.round(count === 1 ? w / 2 : 20 + i * step),
      relY: Math.round(h / 2),
      isAccessible: i === 0,
    });
  }
  return seats;
}

export default function VenueDesignerPage() {
  const { weddingId, eventId } = useParams();
  const navigate = useNavigate();
  const { activeEvent } = useOutletContext<WorkspaceContextValue>();
  const { decorativeEnabled, toggleDecorative } = useMotionPreference();

  const [layout, setLayout] = useState<Layout | null>(null);
  const [history, setHistory] = useState<Layout[]>([]);
  const [future, setFuture] = useState<Layout[]>([]);
  const [guests, setGuests] = useState<Guest[]>([]);
  const [versions, setVersions] = useState<LayoutVersion[]>([]);
  const [lastOptResult, setLastOptResult] = useState<OptimizationResult | null>(null);

  const [viewMode, setViewMode] = useState<'2d' | '3d'>('2d');
  const [paletteTheme, setPaletteTheme] = useState<VenuePaletteTheme>('sage_blush');
  const [groundStyle, setGroundStyle] = useState<GroundStyle>('ivory_hall');
  const [zoom, setZoom] = useState(0.88);
  const [snapToGrid, setSnapToGrid] = useState(true);
  const [templateChoice, setTemplateChoice] = useState<TemplateType>('round_table');

  const [selectedObjectId, setSelectedObjectId] = useState<string | null>(null);
  const [selectedSeatId, setSelectedSeatId] = useState<string | null>(null);
  const [selectedGuestId, setSelectedGuestId] = useState<string | null>(null);
  const [movingGuestMode, setMovingGuestMode] = useState(false);
  const [rightTab, setRightTab] = useState<'properties' | 'guests'>('guests');

  const [saving, setSaving] = useState(false);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [moveWarnings, setMoveWarnings] = useState<{ severity: string; message: string }[]>([]);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);

  const {
    phase: animPhase,
    setPhase: setAnimPhase,
    frames: animatedFrames,
    completionPulse,
    snapToLayout,
    animateOptimization,
    animateSingleMove,
  } = useSeatingAnimation(decorativeEnabled);

  const loadData = async () => {
    if (!weddingId || !eventId) return;
    const [lay, gst, vers] = await Promise.all([
      api.getLayout(eventId),
      api.listGuests(weddingId),
      api.listLayoutVersions(eventId),
    ]);
    setLayout(lay);
    setGuests(gst);
    setVersions(vers);
    setHistory([]);
    setFuture([]);
    snapToLayout(lay);
    if (lay.templateUsed) {
      setTemplateChoice(lay.templateUsed as TemplateType);
    }
    api
      .getLatestOptimization(eventId)
      .then((res) => setLastOptResult(res))
      .catch(() => {});
  };

  useEffect(() => {
    loadData();
  }, [weddingId, eventId]);

  const guestMap = useMemo(
    () => Object.fromEntries(guests.map((g) => [g.guestId, g])),
    [guests],
  );

  const assignedGuestToSeat = useMemo(() => {
    const rev: Record<string, string> = {};
    if (!layout) return rev;
    Object.entries(layout.assignments).forEach(([sid, gid]) => {
      if (gid) rev[gid] = sid;
    });
    return rev;
  }, [layout]);

  const seatLookup = useMemo(() => {
    const map: Record<string, { objectLabel: string; seatLabel: string; objectId: string }> = {};
    layout?.objects.forEach((o) => {
      o.seats.forEach((s) => {
        map[s.seatId] = { objectLabel: o.label, seatLabel: s.label, objectId: o.objectId };
      });
    });
    return map;
  }, [layout]);

  const commitLocalLayout = (next: Layout, skipSnap = false) => {
    if (layout) {
      setHistory((prev) => [...prev.slice(-24), layout]);
      setFuture([]);
    }
    setLayout(next);
    if (!skipSnap) {
      snapToLayout(next);
    }
  };

  const handleUndo = () => {
    if (!layout || history.length === 0) return;
    const prev = history[history.length - 1];
    setHistory((h) => h.slice(0, -1));
    setFuture((f) => [layout, ...f]);
    setLayout(prev);
    snapToLayout(prev);
  };

  const handleRedo = () => {
    if (!layout || future.length === 0) return;
    const nxt = future[0];
    setFuture((f) => f.slice(1));
    setHistory((h) => [...h, layout]);
    setLayout(nxt);
    snapToLayout(nxt);
  };

  const applyTemplateByKey = async (
    tmpl: TemplateType,
    nextTheme?: VenuePaletteTheme,
    nextGround?: GroundStyle,
  ) => {
    if (!eventId) return;
    setSaving(true);
    try {
      const updated = await api.applyTemplate(eventId, {
        template: tmpl,
        guestCountHint: Math.max(guests.length + 6, activeEvent?.expectedAttendance || 32),
      });
      setLayout(updated);
      snapToLayout(updated);
      setTemplateChoice(tmpl);
      if (nextTheme) setPaletteTheme(nextTheme);
      if (nextGround) setGroundStyle(nextGround);
      setSelectedObjectId(null);
      setMoveWarnings([]);
      setStatusBanner(`Applied '${tmpl.replace('_', ' ')}' seating layout.`);
      setVersions(await api.listLayoutVersions(eventId));
    } finally {
      setSaving(false);
    }
  };

  const handleAddPaletteObject = (item: (typeof PALETTE_ITEMS)[number]) => {
    if (!layout) return;
    const oid = `obj_${Date.now().toString(36)}`;
    const newObj: LayoutObject = {
      objectId: oid,
      type: item.type,
      label: item.label.replace(/\s*\(\d+\)$/, ''),
      x: 120 + (layout.objects.length % 5) * 28,
      y: 120 + (layout.objects.length % 4) * 28,
      width: item.w,
      height: item.h,
      rotation: 0,
      comfortType: item.type === 'heater' ? 'heated' : 'indoor',
      capacity: item.seatCount,
      seats: buildSeatsForObject(
        oid,
        item.label.split(' (')[0],
        item.type,
        item.seatCount,
        item.w,
        item.h,
      ),
    };
    commitLocalLayout({ ...layout, objects: [...layout.objects, newObj] });
    setSelectedObjectId(oid);
    setRightTab('properties');
  };

  const handleMoveObject = (objectId: string, x: number, y: number) => {
    if (!layout) return;
    commitLocalLayout({
      ...layout,
      objects: layout.objects.map((o) => (o.objectId === objectId ? { ...o, x, y } : o)),
    });
  };

  const updateSelectedObject = (patch: Partial<LayoutObject>) => {
    if (!layout || !selectedObjectId) return;
    commitLocalLayout({
      ...layout,
      objects: layout.objects.map((o) => (o.objectId === selectedObjectId ? { ...o, ...patch } : o)),
    });
  };

  const handleChangeSeatCount = (nextCount: number) => {
    if (!layout || !selectedObj) return;
    const clamped = Math.max(0, Math.min(24, nextCount));
    const newWidth =
      selectedObj.type === 'rect_table'
        ? Math.max(120, Math.ceil(clamped / 2) * 34 + 24)
        : selectedObj.type === 'chair' || selectedObj.type === 'sofa'
        ? Math.max(48, clamped * 36 + 16)
        : selectedObj.width;
    const newSeats = buildSeatsForObject(
      selectedObj.objectId,
      selectedObj.label,
      selectedObj.type,
      clamped,
      newWidth,
      selectedObj.height,
    );
    updateSelectedObject({ capacity: clamped, width: newWidth, seats: newSeats });
  };

  const assignGuestToSeat = async (guestId: string, seatId: string) => {
    if (!layout || !eventId) return;
    const prevLayout = layout;
    const nextAssignments = { ...layout.assignments };
    Object.keys(nextAssignments).forEach((sid) => {
      if (nextAssignments[sid] === guestId) delete nextAssignments[sid];
    });
    nextAssignments[seatId] = guestId;
    const nextLayout: Layout = { ...layout, assignments: nextAssignments };

    commitLocalLayout(nextLayout, true);
    animateSingleMove(prevLayout, nextLayout, guestId, seatId);
    setMovingGuestMode(false);

    try {
      const check = await api.validateMove(eventId, {
        guestId,
        targetSeatId: seatId,
        assignments: nextAssignments,
      });
      setMoveWarnings(check.conflicts);
    } catch {
      // ignore offline validation glitch
    }
  };

  const handleSelectSeat = (seatId: string, objectId: string) => {
    setSelectedObjectId(objectId);
    setSelectedSeatId(seatId);
    if (!layout) return;
    if (selectedGuestId && (movingGuestMode || !layout.assignments[seatId])) {
      assignGuestToSeat(selectedGuestId, seatId);
      return;
    }
    const existingGuest = layout.assignments[seatId];
    if (existingGuest) {
      setSelectedGuestId(existingGuest);
      setRightTab('guests');
    }
  };

  const handleSelectCharacter = (guestId: string, seatId: string) => {
    setSelectedGuestId(guestId);
    setSelectedSeatId(seatId);
    setMovingGuestMode(false);
    setRightTab('guests');
  };

  const handleUnassignSeat = (seatId: string) => {
    if (!layout) return;
    const next = { ...layout.assignments };
    delete next[seatId];
    commitLocalLayout({ ...layout, assignments: next });
    setMoveWarnings([]);
  };

  const handleSaveLayout = async () => {
    if (!layout || !eventId) return;
    setSaving(true);
    try {
      const saved = await api.saveLayout(eventId, {
        objects: layout.objects,
        assignments: layout.assignments,
        templateUsed: layout.templateUsed,
        saveVersionNote: `Saved (${Object.keys(layout.assignments).length} seated)`,
      });
      setLayout(saved);
      snapToLayout(saved);
      setVersions(await api.listLayoutVersions(eventId));
      setStatusBanner(`Saved layout v${saved.version}.`);
    } finally {
      setSaving(false);
    }
  };

  /**
   * Animated Seating Generation Sequence:
   * 1. Enter optimizing state
   * 2. Persist layout & call real backend solver (or frontend preview fallback)
   * 3. Read actual assignments from backend response
   * 4. Staggered character walk from entrance -> assigned seats -> seated pose
   */
  const handleGenerateSeating = async () => {
    if (!layout || !eventId) return;
    const previousLayout = layout;
    setAnimPhase('optimizing');
    setStatusBanner(null);
    setMoveWarnings([]);
    try {
      await api.saveLayout(eventId, {
        objects: layout.objects,
        assignments: layout.assignments,
        templateUsed: layout.templateUsed,
      });
      const res = await api.optimizeEvent(eventId, { preserveExisting: false });
      const fresh = await api.getLayout(eventId);
      setLastOptResult(res);
      setLayout(fresh);
      setMoveWarnings(res.hardViolations);

      // Kick off entrance-to-seat character animation using real assignments
      animateOptimization({ ...previousLayout, assignments: {} }, fresh);
      setStatusBanner(
        `${res.assignedCount} guests seated${
          res.unassignedGuests.length > 0
            ? ` · ${res.unassignedGuests.length} remaining unassigned`
            : ' · All active guests seated'
        }`,
      );
    } catch (err: any) {
      setAnimPhase('idle');
      setStatusBanner(err.message || 'Could not generate seating');
    }
  };

  const handleReplayAnimation = () => {
    if (!layout) return;
    animateOptimization({ ...layout, assignments: {} }, layout);
  };

  const handleDuplicateSelected = () => {
    if (!layout || !selectedObj) return;
    const nid = `obj_${Date.now().toString(36)}`;
    const cloned: LayoutObject = {
      ...selectedObj,
      objectId: nid,
      label: `${selectedObj.label} Copy`,
      x: selectedObj.x + 28,
      y: selectedObj.y + 28,
      seats: selectedObj.seats.map((s, idx) => ({
        ...s,
        seatId: `${nid}_s${idx + 1}`,
        label: `${selectedObj.label} Copy-S${idx + 1}`,
        reservedForGuestId: null,
      })),
    };
    commitLocalLayout({ ...layout, objects: [...layout.objects, cloned] });
    setSelectedObjectId(nid);
  };

  const handleDeleteSelected = () => {
    if (!layout || !selectedObj) return;
    const seatIds = new Set(selectedObj.seats.map((s) => s.seatId));
    const nextAssign = { ...layout.assignments };
    seatIds.forEach((sid) => delete nextAssign[sid]);
    commitLocalLayout({
      ...layout,
      objects: layout.objects.filter((o) => o.objectId !== selectedObj.objectId),
      assignments: nextAssign,
    });
    setSelectedObjectId(null);
  };

  const selectedObj = layout?.objects.find((o) => o.objectId === selectedObjectId) || null;
  const selectedGuest = selectedGuestId ? guestMap[selectedGuestId] : null;
  const selectedGuestSeatId = selectedGuestId ? assignedGuestToSeat[selectedGuestId] : undefined;
  const totalSeats = layout?.objects.reduce((sum, o) => sum + o.seats.length, 0) || 0;
  const occupiedCount = layout ? Object.keys(layout.assignments).length : 0;

  return (
    <div className="space-y-4">
      {/* Top Toolbar */}
      <Card tone="ivory" className="flex flex-wrap items-center justify-between gap-2.5 p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={templateChoice}
            onChange={(e) => setTemplateChoice(e.target.value as TemplateType)}
            className="rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-3 py-2 text-xs font-medium text-[#10291F]"
          >
            {TEMPLATE_OPTIONS.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </select>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => applyTemplateByKey(templateChoice)}
            disabled={saving}
          >
            Apply Template
          </Button>
          <Button size="sm" variant="secondary" onClick={() => setGalleryOpen(true)}>
            <ImageIcon className="h-3.5 w-3.5 text-[#9F7B38]" />
            Style Gallery
          </Button>
          <div className="mx-0.5 h-5 w-px bg-[#DFD9C9]" />
          <Button size="sm" variant="ghost" onClick={handleUndo} disabled={history.length === 0} title="Undo">
            <Undo2 className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" onClick={handleRedo} disabled={future.length === 0} title="Redo">
            <Redo2 className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setZoom((z) => Math.max(0.5, z - 0.1))}>
            <ZoomOut className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setZoom((z) => Math.min(1.4, z + 0.1))}>
            <ZoomIn className="h-4 w-4" />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setZoom(0.88)} title="Fit canvas">
            <Maximize2 className="h-4 w-4" />
          </Button>
          <Button
            size="sm"
            variant={snapToGrid ? 'secondary' : 'ghost'}
            onClick={() => setSnapToGrid((s) => !s)}
          >
            <Grid className="h-3.5 w-3.5" />
            Snap
          </Button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            value={paletteTheme}
            onChange={(e) => setPaletteTheme(e.target.value as VenuePaletteTheme)}
            className="rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#10291F]"
            title="Pastel linen palette"
          >
            <option value="sage_blush">Sage &amp; Blush</option>
            <option value="ivory_gold">Ivory &amp; Gold</option>
            <option value="sky_marigold">Sky &amp; Marigold</option>
            <option value="peach_coral">Coral Peach</option>
          </select>
          <select
            value={groundStyle}
            onChange={(e) => setGroundStyle(e.target.value as GroundStyle)}
            className="rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-2.5 py-1.5 text-xs font-medium text-[#10291F]"
            title="Venue surface"
          >
            <option value="ivory_hall">Ivory Hall</option>
            <option value="garden_lawn">Garden Lawn</option>
          </select>

          <div className="inline-flex rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] p-0.5">
            <button
              onClick={() => setViewMode('2d')}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === '2d' ? 'bg-[#193B2D] text-white' : 'text-[#4D5A52]'
              }`}
            >
              2D Studio
            </button>
            <button
              onClick={() => setViewMode('3d')}
              className={`inline-flex items-center gap-1 rounded-lg px-3 py-1.5 text-xs font-semibold cursor-pointer ${
                viewMode === '3d' ? 'bg-[#193B2D] text-white' : 'text-[#4D5A52]'
              }`}
            >
              <Box className="h-3.5 w-3.5" /> 3D View
            </button>
          </div>

          <button
            type="button"
            onClick={toggleDecorative}
            className="rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-2.5 py-1.5 text-[11px] font-medium text-[#4D5A52] hover:bg-[#E9F0E6] cursor-pointer"
            title="Enable or disable character walk animations"
          >
            Animations: {decorativeEnabled ? 'On' : 'Off'}
          </button>

          <Button size="sm" variant="secondary" onClick={() => setVersionsOpen(true)}>
            <History className="h-3.5 w-3.5" />
            ({versions.length})
          </Button>
          <Button size="sm" variant="secondary" onClick={handleSaveLayout} disabled={saving}>
            <Save className="h-3.5 w-3.5" />
            Save
          </Button>
          <Button
            size="sm"
            variant="gold"
            onClick={handleGenerateSeating}
            disabled={animPhase === 'optimizing'}
          >
            {animPhase === 'optimizing' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Cpu className="h-3.5 w-3.5" />
            )}
            {animPhase === 'optimizing' ? 'Generating...' : 'Generate Seating'}
          </Button>
        </div>
      </Card>

      {/* Animation Phase & Solver Status Banner */}
      {animPhase === 'optimizing' && (
        <Card tone="peach" className="flex items-center gap-3 px-4 py-3 text-xs font-medium text-[#784A1E]">
          <Loader2 className="h-4 w-4 animate-spin shrink-0" />
          <span>
            Validating guest constraints and computing optimal seat assignments...
          </span>
        </Card>
      )}
      {animPhase === 'animating' && (
        <Card tone="lavender" className="flex items-center justify-between gap-3 px-4 py-2.5 text-xs font-medium text-[#473B66]">
          <span className="inline-flex items-center gap-2">
            <Sparkles className="h-4 w-4" />
            Guests are walking from the entrance to their assigned seats...
          </span>
          <button
            onClick={() => layout && snapToLayout(layout)}
            className="underline cursor-pointer"
          >
            Skip to Seated
          </button>
        </Card>
      )}
      {statusBanner && animPhase !== 'optimizing' && (
        <Card tone="sage" className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs font-medium text-[#10291F]">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-[#193B2D]" />
            <span>{statusBanner}</span>
            {lastOptResult?.solver && (
              <Badge tone="neutral">{lastOptResult.solver.split(' (')[0]}</Badge>
            )}
          </div>
          <div className="flex items-center gap-3">
            {occupiedCount > 0 && viewMode === '2d' && (
              <button
                onClick={handleReplayAnimation}
                className="inline-flex items-center gap-1 font-semibold text-[#193B2D] underline cursor-pointer"
              >
                <Play className="h-3 w-3" /> Replay Walk-In
              </button>
            )}
            <button
              onClick={() =>
                navigate(`/app/weddings/${weddingId}/events/${eventId}/optimization`)
              }
              className="underline cursor-pointer"
            >
              Optimization Studio
            </button>
          </div>
        </Card>
      )}
      {movingGuestMode && selectedGuest && (
        <Card tone="peach" className="flex items-center justify-between px-4 py-2.5 text-xs text-[#784A1E]">
          <span>
            Moving <strong>{selectedGuest.name}</strong> — click any available seat on the canvas to reassign them.
          </span>
          <button onClick={() => setMovingGuestMode(false)} className="font-semibold underline cursor-pointer">
            Cancel Move
          </button>
        </Card>
      )}
      {moveWarnings.length > 0 && (
        <Card tone="blush" className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-xs text-[#78342E]">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{moveWarnings.map((w) => w.message).join(' · ')}</span>
          </div>
          <button onClick={handleUndo} className="font-semibold underline cursor-pointer">
            Revert Last Move
          </button>
        </Card>
      )}

      {/* 3-Panel Studio Workspace */}
      <div className="grid gap-4 xl:grid-cols-12">
        {/* Left Panel: Object Library */}
        <Card tone="ivory" className="space-y-3 p-4 xl:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-[#4D5A52]">
              Venue Library
            </h2>
            <Badge tone="sage">
              {occupiedCount}/{totalSeats}
            </Badge>
          </div>
          <div className="grid grid-cols-2 gap-1.5 xl:grid-cols-1">
            {PALETTE_ITEMS.map((item) => (
              <button
                key={item.label}
                onClick={() => handleAddPaletteObject(item)}
                className="flex items-center justify-between rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-3 py-2 text-left text-xs font-medium text-[#10291F] transition hover:border-[#193B2D] hover:bg-[#E9F0E6] cursor-pointer"
              >
                <span>{item.label}</span>
                <Plus className="h-3.5 w-3.5 text-[#193B2D]" />
              </button>
            ))}
          </div>
        </Card>

        {/* Center: Primary 2D Animated Canvas or Synced 3D Preview */}
        <div className="xl:col-span-7">
          {!layout ? (
            <div className="h-[620px] animate-pulse rounded-2xl bg-[#EFE9DA]" />
          ) : viewMode === '2d' ? (
            <VenueCanvas2D
              canvasWidth={layout.canvasWidth}
              canvasHeight={layout.canvasHeight}
              objects={layout.objects}
              assignments={layout.assignments}
              guestMap={guestMap}
              animatedFrames={animatedFrames}
              completionPulse={completionPulse}
              selectedObjectId={selectedObjectId}
              selectedGuestId={selectedGuestId}
              selectedSeatId={selectedSeatId}
              zoom={zoom}
              snapToGrid={snapToGrid}
              paletteTheme={paletteTheme}
              groundStyle={groundStyle}
              onSelectObject={(id) => {
                setSelectedObjectId(id);
                if (id) setRightTab('properties');
              }}
              onSelectSeat={handleSelectSeat}
              onSelectCharacter={handleSelectCharacter}
              onMoveObject={handleMoveObject}
              onDropGuestOnSeat={assignGuestToSeat}
            />
          ) : (
            <Suspense
              fallback={
                <div className="flex h-[620px] items-center justify-center rounded-2xl border border-[#DFD9C9] bg-[#FBF8F1] text-sm text-[#5C6860]">
                  Loading 3D venue preview...
                </div>
              }
            >
              <VenuePreview3D
                canvasWidth={layout.canvasWidth}
                canvasHeight={layout.canvasHeight}
                objects={layout.objects}
                assignments={layout.assignments}
                guestMap={guestMap}
                selectedObjectId={selectedObjectId}
                paletteTheme={paletteTheme}
                groundStyle={groundStyle}
                onSelectObject={setSelectedObjectId}
              />
            </Suspense>
          )}
        </div>

        {/* Right Panel: Properties & Interactive Guest Characters */}
        <Card tone="ivory" className="flex flex-col p-4 xl:col-span-3">
          <div className="mb-3 grid grid-cols-2 gap-1 rounded-xl bg-[#EFE9DA] p-1">
            <button
              onClick={() => setRightTab('guests')}
              className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                rightTab === 'guests' ? 'bg-[#193B2D] text-white' : 'text-[#4D5A52]'
              }`}
            >
              Guests ({guests.length})
            </button>
            <button
              onClick={() => setRightTab('properties')}
              className={`rounded-lg py-1.5 text-xs font-semibold cursor-pointer ${
                rightTab === 'properties' ? 'bg-[#193B2D] text-white' : 'text-[#4D5A52]'
              }`}
            >
              Properties
            </button>
          </div>

          {rightTab === 'properties' ? (
            selectedObj ? (
              <div className="space-y-3 text-xs">
                <Input
                  label="Object Label"
                  value={selectedObj.label}
                  onChange={(e) => updateSelectedObject({ label: e.target.value })}
                />

                <div className="grid grid-cols-2 gap-2">
                  <Input
                    label="X"
                    type="number"
                    value={Math.round(selectedObj.x)}
                    onChange={(e) => updateSelectedObject({ x: Number(e.target.value) })}
                  />
                  <Input
                    label="Y"
                    type="number"
                    value={Math.round(selectedObj.y)}
                    onChange={(e) => updateSelectedObject({ y: Number(e.target.value) })}
                  />
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <Input
                    label="Width"
                    type="number"
                    value={Math.round(selectedObj.width)}
                    onChange={(e) =>
                      updateSelectedObject({ width: Math.max(24, Number(e.target.value)) })
                    }
                  />
                  <Input
                    label="Height"
                    type="number"
                    value={Math.round(selectedObj.height)}
                    onChange={(e) =>
                      updateSelectedObject({ height: Math.max(24, Number(e.target.value)) })
                    }
                  />
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1">
                    <Input
                      label="Rotation (°)"
                      type="number"
                      value={selectedObj.rotation}
                      onChange={(e) =>
                        updateSelectedObject({ rotation: Number(e.target.value) % 360 })
                      }
                    />
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() =>
                      updateSelectedObject({ rotation: (selectedObj.rotation + 15) % 360 })
                    }
                  >
                    <RotateCw className="h-3.5 w-3.5" /> +15°
                  </Button>
                </div>

                <Select
                  label="Winter Comfort Zone"
                  value={selectedObj.comfortType}
                  onChange={(e) =>
                    updateSelectedObject({ comfortType: e.target.value as ComfortZoneType })
                  }
                >
                  <option value="indoor">Indoor</option>
                  <option value="covered">Covered Pavilion</option>
                  <option value="sheltered">Sheltered</option>
                  <option value="heated">Heated</option>
                  <option value="outdoor_exposed">Outdoor &amp; Exposed</option>
                  <option value="wind_exposed">Wind-Exposed</option>
                  <option value="protected_route">Protected Walking Route</option>
                </Select>

                {['round_table', 'square_table', 'rect_table', 'chair', 'sofa', 'armchair'].includes(
                  selectedObj.type,
                ) && (
                  <Input
                    label="Seats / Capacity"
                    type="number"
                    min={1}
                    max={24}
                    value={selectedObj.seats.length}
                    onChange={(e) => handleChangeSeatCount(Number(e.target.value))}
                  />
                )}

                {selectedObj.seats.length > 0 && (
                  <div className="max-h-44 space-y-1.5 overflow-y-auto rounded-xl border border-[#E4DEC9] bg-[#FFFFFF] p-2.5">
                    <div className="font-semibold text-[#4D5A52]">Seats &amp; Accessibility</div>
                    {selectedObj.seats.map((seat) => {
                      const gid = layout?.assignments[seat.seatId];
                      const g = gid ? guestMap[gid] : null;
                      return (
                        <div
                          key={seat.seatId}
                          className="flex items-center justify-between gap-1 rounded-lg bg-[#FBF8F1] px-2 py-1"
                        >
                          <div className="truncate">
                            <span className="font-medium">{seat.label}: </span>
                            <span className="text-[#5C6860]">{g ? g.name : 'Vacant'}</span>
                          </div>
                          <div className="flex items-center gap-1">
                            <button
                              title="Toggle accessible seat"
                              onClick={() =>
                                updateSelectedObject({
                                  seats: selectedObj.seats.map((s) =>
                                    s.seatId === seat.seatId
                                      ? { ...s, isAccessible: !s.isAccessible }
                                      : s,
                                  ),
                                })
                              }
                              className={`rounded p-1 cursor-pointer ${
                                seat.isAccessible
                                  ? 'bg-[#ECE8F3] text-[#473B66]'
                                  : 'text-[#8A8982] hover:bg-[#EFE9DA]'
                              }`}
                            >
                              <Accessibility className="h-3 w-3" />
                            </button>
                            {g && (
                              <button
                                onClick={() => handleUnassignSeat(seat.seatId)}
                                className="text-[11px] font-medium text-[#78342E] hover:underline cursor-pointer"
                              >
                                Clear
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}

                <div className="flex gap-2 pt-2">
                  <Button
                    size="sm"
                    variant="secondary"
                    className="flex-1"
                    onClick={handleDuplicateSelected}
                  >
                    <Copy className="h-3.5 w-3.5" /> Duplicate
                  </Button>
                  <Button size="sm" variant="danger" onClick={handleDeleteSelected}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center py-12 text-center text-xs text-[#5C6860]">
                <p>Click any table, row, heater, or zone on the 2D/3D canvas to edit its properties.</p>
                <p className="mt-2">
                  Or click <strong>Generate Seating</strong> to watch your guests walk to their seats.
                </p>
              </div>
            )
          ) : (
            <div className="flex flex-1 flex-col gap-3">
              {/* Selected Guest Character Inspector Card */}
              {selectedGuest && (
                <div className="rounded-2xl border border-[#CBD8C6] bg-[#E9F0E6]/75 p-3 text-xs">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#FFFFFF] border border-[#DFD9C9]">
                      <GuestCharacterSvg
                        guest={selectedGuest}
                        pose={selectedGuestSeatId ? 'seated' : 'standing'}
                        size={42}
                      />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-[#10291F]">
                        {selectedGuest.name}
                      </div>
                      <div className="text-[11px] text-[#394A40]">
                        {selectedGuest.familyGroupName || selectedGuest.category}
                      </div>
                      <div className="text-[11px] text-[#5C6860]">
                        {selectedGuestSeatId && seatLookup[selectedGuestSeatId]
                          ? `${seatLookup[selectedGuestSeatId].objectLabel} · ${seatLookup[selectedGuestSeatId].seatLabel}`
                          : 'Unassigned — click a vacant seat'}
                      </div>
                    </div>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    <Button
                      size="sm"
                      variant={movingGuestMode ? 'gold' : 'secondary'}
                      className="flex-1"
                      onClick={() => setMovingGuestMode((v) => !v)}
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5" />
                      {movingGuestMode ? 'Click Target Seat' : 'Move Seat'}
                    </Button>
                    {selectedGuestSeatId && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => handleUnassignSeat(selectedGuestSeatId)}
                      >
                        Unseat
                      </Button>
                    )}
                  </div>
                </div>
              )}

              <div className="flex-1 space-y-1.5 overflow-y-auto max-h-[420px] pr-1">
                <p className="text-[11px] text-[#5C6860]">
                  Click a character or drag a guest onto any seat circle to assign or move them.
                </p>
                {guests.map((g) => {
                  const seatedId = assignedGuestToSeat[g.guestId];
                  const isSelected = selectedGuestId === g.guestId;
                  return (
                    <div
                      key={g.guestId}
                      draggable
                      onDragStart={(e) => {
                        e.dataTransfer.setData('text/guest-id', g.guestId);
                        setSelectedGuestId(g.guestId);
                      }}
                      onClick={() => {
                        setSelectedGuestId(isSelected ? null : g.guestId);
                        setMovingGuestMode(false);
                      }}
                      className={`flex items-center gap-2.5 rounded-xl border px-2.5 py-2 text-xs transition cursor-grab ${
                        isSelected
                          ? 'border-[#193B2D] bg-[#E9F0E6]'
                          : 'border-[#E4DEC9] bg-[#FFFFFF] hover:bg-[#FBF8F1]'
                      }`}
                    >
                      <GuestCharacterSvg
                        guest={g}
                        pose={seatedId ? 'seated' : 'standing'}
                        size={30}
                        className="shrink-0"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium text-[#10291F]">{g.name}</div>
                        <div className="truncate text-[11px] text-[#5C6860]">
                          {g.familyGroupName || g.category}
                          {g.requiresAccessibleSeat ? ' · Accessible' : ''}
                        </div>
                      </div>
                      {seatedId ? (
                        <Badge tone="sage">Seated</Badge>
                      ) : (
                        <Badge tone="neutral">Waiting</Badge>
                      )}
                    </div>
                  );
                })}
                {guests.length === 0 && (
                  <div className="py-8 text-center text-xs text-[#5C6860]">
                    <Users className="mx-auto mb-2 h-5 w-5" />
                    Add guests in the Guests page first.
                  </div>
                )}
              </div>
            </div>
          )}
        </Card>
      </div>

      {/* Seating Style Inspiration Gallery Modal */}
      <Modal
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        title="Seating Style Gallery"
        maxWidth="max-w-4xl"
      >
        <p className="mb-4 text-sm text-[#5C6860]">
          Choose a real-world wedding seating style to apply its matching 2D + 3D layout template and pastel palette. Every object remains fully editable afterward.
        </p>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {STYLE_GALLERY.map((item) => (
            <button
              key={item.title}
              onClick={async () => {
                setGalleryOpen(false);
                await applyTemplateByKey(item.template, item.theme, item.ground);
              }}
              className="group overflow-hidden rounded-2xl border border-[#DFD9C9] bg-[#FFFFFF] text-left transition hover:-translate-y-0.5 hover:border-[#193B2D] cursor-pointer"
            >
              <div className="h-40 w-full overflow-hidden bg-[#EFE9DA]">
                <img
                  src={item.img}
                  alt={item.title}
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                />
              </div>
              <div className="p-3.5">
                <div className="font-serif-display text-xl font-semibold text-[#10291F]">
                  {item.title}
                </div>
                <p className="mt-1 text-xs text-[#5C6860]">{item.subtitle}</p>
              </div>
            </button>
          ))}
        </div>
      </Modal>

      {/* Layout Versions Modal */}
      <Modal
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        title="Saved Layout Versions"
      >
        <div className="space-y-3">
          {versions.length === 0 ? (
            <p className="text-sm text-[#5C6860]">
              No saved snapshots yet. Click Save or Generate Seating to store recoverable versions.
            </p>
          ) : (
            versions.map((v) => (
              <div
                key={v.versionId}
                className="flex items-center justify-between rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] p-3 text-sm"
              >
                <div>
                  <div className="font-medium text-[#10291F]">
                    Version {v.versionNumber} — {v.note}
                  </div>
                  <div className="text-xs text-[#5C6860]">
                    {new Date(v.createdAt).toLocaleString()}
                  </div>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={async () => {
                    if (!eventId) return;
                    const restored = await api.restoreLayoutVersion(eventId, v.versionId);
                    setLayout(restored);
                    snapToLayout(restored);
                    setVersionsOpen(false);
                    setStatusBanner(`Restored layout version ${v.versionNumber}.`);
                  }}
                >
                  Restore
                </Button>
              </div>
            ))
          )}
        </div>
      </Modal>
    </div>
  );
}
