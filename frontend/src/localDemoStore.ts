import type {
  AttendanceStatus,
  EventGuest,
  EventItem,
  Guest,
  Layout,
  LayoutObject,
  LayoutVersion,
  OptimizationResult,
  ParkingAnalysis,
  ParkingConfig,
  SeatNode,
  TemplateType,
  VehicleEstimates,
  VehicleMode,
  Venue,
  Wedding,
  WeddingOverview,
} from './types';

const KEY = 'vivahsthan_frontend_store_v1';

interface LocalDb {
  weddings: Record<string, Wedding>;
  events: Record<string, EventItem>;
  guests: Record<string, Guest>;
  eventGuests: Record<string, EventGuest>;
  venues: Record<string, Venue>;
  layouts: Record<string, Layout>;
  versions: Record<string, LayoutVersion[]>;
  parking: Record<string, ParkingConfig>;
  optimizations: Record<string, OptimizationResult>;
}

function uid(prefix: string) {
  return `${prefix}_${Math.random().toString(36).slice(2, 10)}`;
}

function now() {
  return new Date().toISOString();
}

function readDb(): LocalDb {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw) as LocalDb;
  } catch {
    // ignore
  }
  return {
    weddings: {},
    events: {},
    guests: {},
    eventGuests: {},
    venues: {},
    layouts: {},
    versions: {},
    parking: {},
    optimizations: {},
  };
}

function writeDb(db: LocalDb) {
  try {
    localStorage.setItem(KEY, JSON.stringify(db));
  } catch {
    // ignore storage quota errors
  }
}

export function generateFrontendTemplate(
  template: TemplateType,
  guestCountHint = 32,
): LayoutObject[] {
  const objs: LayoutObject[] = [
    {
      objectId: uid('ent'),
      type: 'entrance',
      label: 'Main Entrance',
      x: 430,
      y: 616,
      width: 140,
      height: 44,
      rotation: 0,
      comfortType: 'protected_route',
      capacity: 0,
      seats: [],
    },
    {
      objectId: uid('exit'),
      type: 'exit',
      label: 'Side Exit',
      x: 918,
      y: 290,
      width: 62,
      height: 86,
      rotation: 0,
      comfortType: 'protected_route',
      capacity: 0,
      seats: [],
    },
  ];

  const makeRound = (label: string, x: number, y: number, n = 8, comfort: LayoutObject['comfortType'] = 'indoor'): LayoutObject => {
    const oid = uid('tbl');
    const r = 40;
    const size = (r + 24) * 2;
    const cx = size / 2;
    const seats: SeatNode[] = Array.from({ length: n }, (_, i) => {
      const a = (2 * Math.PI * i) / n - Math.PI / 2;
      return {
        seatId: `${oid}_s${i + 1}`,
        label: `${label}-S${i + 1}`,
        relX: Math.round(cx + (r + 16) * Math.cos(a)),
        relY: Math.round(cx + (r + 16) * Math.sin(a)),
        isAccessible: i === 0 || i === 4,
      };
    });
    return {
      objectId: oid,
      type: 'round_table',
      label,
      x,
      y,
      width: size,
      height: size,
      rotation: 0,
      comfortType: comfort,
      capacity: n,
      seats,
    };
  };

  const makeRect = (label: string, x: number, y: number, perSide = 4, comfort: LayoutObject['comfortType'] = 'indoor'): LayoutObject => {
    const oid = uid('rect');
    const w = perSide * 34 + 24;
    const h = 96;
    const seats: SeatNode[] = [];
    const step = (w - 28) / perSide;
    let idx = 1;
    for (let i = 0; i < perSide; i++) {
      const sx = Math.round(14 + step * (i + 0.5));
      seats.push({ seatId: `${oid}_s${idx}`, label: `${label}-S${idx}`, relX: sx, relY: 14, isAccessible: idx === 1 });
      idx++;
      seats.push({ seatId: `${oid}_s${idx}`, label: `${label}-S${idx}`, relX: sx, relY: h - 14, isAccessible: false });
      idx++;
    }
    return { objectId: oid, type: 'rect_table', label, x, y, width: w, height: h, rotation: 0, comfortType: comfort, capacity: seats.length, seats };
  };

  const makeRow = (label: string, x: number, y: number, count = 6, accEdges = false): LayoutObject => {
    const oid = uid('row');
    const w = count * 34 + 16;
    const h = 42;
    const seats: SeatNode[] = Array.from({ length: count }, (_, i) => ({
      seatId: `${oid}_s${i + 1}`,
      label: `${label}-${i + 1}`,
      relX: 25 + i * 34,
      relY: 21,
      isAccessible: accEdges && (i === 0 || i === count - 1),
    }));
    return { objectId: oid, type: 'chair', label, x, y, width: w, height: h, rotation: 0, comfortType: 'indoor', capacity: count, seats };
  };

  const makeSofa = (label: string, x: number, y: number, count = 3, comfort: LayoutObject['comfortType'] = 'covered'): LayoutObject => {
    const oid = uid('sofa');
    const w = count * 38 + 18;
    const h = 56;
    const seats: SeatNode[] = Array.from({ length: count }, (_, i) => ({
      seatId: `${oid}_s${i + 1}`,
      label: `${label}-S${i + 1}`,
      relX: 28 + i * 38,
      relY: 28,
      isAccessible: i === 0,
    }));
    return { objectId: oid, type: 'sofa', label, x, y, width: w, height: h, rotation: 0, comfortType: comfort, capacity: count, seats };
  };

  if (template === 'two_block') {
    objs.push({ objectId: uid('stg'), type: 'stage', label: 'Ceremony / Focal Stage', x: 310, y: 32, width: 380, height: 92, rotation: 0, comfortType: 'covered', capacity: 0, seats: [] });
    objs.push({ objectId: uid('ais'), type: 'aisle', label: 'Central Floral Aisle', x: 470, y: 134, width: 60, height: 466, rotation: 0, comfortType: 'protected_route', capacity: 0, seats: [] });
    const rows = Math.max(3, Math.min(6, Math.ceil(guestCountHint / 12)));
    for (let r = 0; r < rows; r++) {
      objs.push(makeRow(`Side A Row ${r + 1}`, 210, 160 + r * 62, 6, r >= rows - 2));
      objs.push(makeRow(`Side B Row ${r + 1}`, 565, 160 + r * 62, 6, r >= rows - 2));
    }
    return objs;
  }

  if (template === 'round_table') {
    objs.push({ objectId: uid('stg'), type: 'stage', label: 'Focal Stage', x: 335, y: 30, width: 330, height: 80, rotation: 0, comfortType: 'indoor', capacity: 0, seats: [] });
    objs.push({ objectId: uid('buf'), type: 'buffet', label: 'Dining & Buffet', x: 48, y: 175, width: 70, height: 260, rotation: 0, comfortType: 'indoor', capacity: 0, seats: [] });
    const count = Math.max(4, Math.min(9, Math.ceil(guestCountHint / 8)));
    for (let i = 0; i < count; i++) {
      objs.push(makeRound(`Table ${i + 1}`, 185 + (i % 3) * 240, 155 + Math.floor(i / 3) * 155, 8));
    }
    return objs;
  }

  if (template === 'long_table') {
    objs.push({ objectId: uid('stg'), type: 'stage', label: 'Head Stage', x: 330, y: 34, width: 340, height: 74, rotation: 0, comfortType: 'indoor', capacity: 0, seats: [] });
    for (let r = 0; r < 3; r++) {
      objs.push(makeRect(`Wing A-${r + 1}`, 160, 148 + r * 124, 4));
      objs.push(makeRect(`Wing B-${r + 1}`, 520, 148 + r * 124, 4));
    }
    return objs;
  }

  if (template === 'u_shape') {
    objs.push({ objectId: uid('stg'), type: 'stage', label: 'Central Courtyard Stage', x: 360, y: 210, width: 280, height: 140, rotation: 0, comfortType: 'covered', capacity: 0, seats: [] });
    objs.push(makeRect('Top Wing', 325, 56, 5));
    objs.push(makeRect('Left Wing 1', 110, 180, 4));
    objs.push(makeRect('Left Wing 2', 110, 360, 4));
    objs.push(makeRect('Right Wing 1', 670, 180, 4));
    objs.push(makeRect('Right Wing 2', 670, 360, 4));
    return objs;
  }

  if (template === 'semi_circular') {
    objs.push({ objectId: uid('stg'), type: 'stage', label: 'Central Mandap / Stage', x: 400, y: 56, width: 200, height: 88, rotation: 0, comfortType: 'indoor', capacity: 0, seats: [] });
    const rings = [
      { name: 'Arc Row 1', r: 160, cnt: 7, acc: true },
      { name: 'Arc Row 2', r: 240, cnt: 10, acc: false },
      { name: 'Arc Row 3', r: 320, cnt: 13, acc: true },
    ];
    rings.forEach((ring) => {
      const oid = uid('arc');
      const pts = Array.from({ length: ring.cnt }, (_, i) => {
        const th = Math.PI * (0.15 + 0.7 * (i / Math.max(1, ring.cnt - 1)));
        return { x: 500 + ring.r * Math.cos(th), y: 120 + ring.r * Math.sin(th) };
      });
      const minX = Math.min(...pts.map((p) => p.x)) - 22;
      const minY = Math.min(...pts.map((p) => p.y)) - 22;
      const maxX = Math.max(...pts.map((p) => p.x)) + 22;
      const maxY = Math.max(...pts.map((p) => p.y)) + 22;
      objs.push({
        objectId: oid,
        type: 'chair',
        label: ring.name,
        x: Math.round(minX),
        y: Math.round(minY),
        width: Math.round(maxX - minX),
        height: Math.round(maxY - minY),
        rotation: 0,
        comfortType: 'indoor',
        capacity: ring.cnt,
        seats: pts.map((p, i) => ({
          seatId: `${oid}_s${i + 1}`,
          label: `${ring.name}-${i + 1}`,
          relX: Math.round(p.x - minX),
          relY: Math.round(p.y - minY),
          isAccessible: ring.acc && (i === 0 || i === ring.cnt - 1),
        })),
      });
    });
    return objs;
  }

  if (template === 'lounge') {
    objs.push({ objectId: uid('stg'), type: 'stage', label: 'Acoustic & Welcome Stage', x: 355, y: 36, width: 290, height: 76, rotation: 0, comfortType: 'covered', capacity: 0, seats: [] });
    objs.push({ objectId: uid('cz'), type: 'comfort_zone', label: 'Pastel Canopy Courtyard', x: 90, y: 130, width: 820, height: 440, rotation: 0, comfortType: 'heated', capacity: 0, seats: [] });
    [
      [140, 170],
      [540, 170],
      [140, 360],
      [540, 360],
    ].forEach(([cx, cy], idx) => {
      objs.push(makeSofa(`Lounge Sofa ${idx + 1}`, cx, cy, 4, 'heated'));
      objs.push(makeSofa(`Loveseat ${idx + 1}`, cx + 185, cy + 52, 3, 'heated'));
      objs.push({ objectId: uid('htr'), type: 'heater', label: `Heater ${idx + 1}`, x: cx + 145, y: cy - 12, width: 32, height: 32, rotation: 0, comfortType: 'heated', capacity: 0, seats: [] });
    });
    return objs;
  }

  // Mixed winter lawn layout (inspired by seating/ref-6 & ref-3)
  objs.push({ objectId: uid('stg'), type: 'stage', label: 'Ceremony & Celebration Stage', x: 330, y: 30, width: 340, height: 84, rotation: 0, comfortType: 'covered', capacity: 0, seats: [] });
  objs.push({ objectId: uid('ais'), type: 'aisle', label: 'Central Walkway', x: 472, y: 124, width: 56, height: 475, rotation: 0, comfortType: 'protected_route', capacity: 0, seats: [] });
  objs.push({ objectId: uid('cz1'), type: 'comfort_zone', label: 'Heated Pavilion Zone', x: 70, y: 135, width: 390, height: 430, rotation: 0, comfortType: 'heated', capacity: 0, seats: [] });
  objs.push({ objectId: uid('cz2'), type: 'comfort_zone', label: 'Outdoor Lawn Lounge', x: 545, y: 135, width: 390, height: 430, rotation: 0, comfortType: 'outdoor_exposed', capacity: 0, seats: [] });
  objs.push(makeSofa('VIP Sofa A', 130, 165, 4, 'heated'));
  objs.push(makeRect('Banquet Wing 1', 120, 265, 4, 'heated'));
  objs.push(makeRound('Family Table 1', 140, 405, 8, 'heated'));
  objs.push(makeRound('Family Table 2', 310, 405, 8, 'heated'));
  objs.push(makeSofa('Lawn Sofa B', 595, 165, 4, 'outdoor_exposed'));
  objs.push(makeRound('Friends Table 3', 590, 300, 8, 'outdoor_exposed'));
  objs.push(makeRound('Friends Table 4', 765, 300, 8, 'outdoor_exposed'));
  objs.push({ objectId: uid('htr'), type: 'heater', label: 'Patio Heater A', x: 265, y: 365, width: 32, height: 32, rotation: 0, comfortType: 'heated', capacity: 0, seats: [] });
  objs.push({ objectId: uid('htr'), type: 'heater', label: 'Patio Heater B', x: 725, y: 265, width: 32, height: 32, rotation: 0, comfortType: 'heated', capacity: 0, seats: [] });
  return objs;
}

export const localDemoStore = {
  seedSample(): Wedding {
    const db = readDb();
    const t = now();
    const wid = uid('wed');
    const wedding: Wedding = {
      weddingId: wid,
      name: 'Meera & Kabir — Winter Courtyard Celebrations',
      coupleOrFamilyNames: 'Meera Nair & Kabir Malhotra',
      startDate: '2026-12-26',
      endDate: '2026-12-28',
      organizerName: 'Ananya Nair & Family',
      description: 'Three-day celebration across a pastel garden courtyard and an indoor community hall.',
      customGroupLabels: ['Side A Family', 'Side B Family', 'Close Friends', 'Relatives', 'Elderly', 'VIP', 'Children'],
      createdAt: t,
      updatedAt: t,
    };
    db.weddings[wid] = wedding;

    const v1: Venue = {
      venueId: uid('ven'),
      weddingId: wid,
      name: 'Gulmohar Heritage Courtyard',
      venueType: 'outdoor_lawn',
      widthFt: 95,
      lengthFt: 70,
      classification: 'hybrid',
      seatingCapacity: 160,
      floorsOrSections: 2,
      accessibilitySummary: 'Step-free ramp at main entrance leading to heated pavilion.',
      zones: [
        { zoneId: 'z_cov', name: 'Heated Pavilion', zoneType: 'seating', comfortType: 'heated', x: 70, y: 135, width: 390, height: 430 },
        { zoneId: 'z_lawn', name: 'Garden Lounge', zoneType: 'lounge', comfortType: 'outdoor_exposed', x: 545, y: 135, width: 390, height: 430 },
      ],
      parkingCapacity: { car: 32, twoWheeler: 25, bus: 2, van: 3, accessible: 4, vip: 4, valet: 8, overflow: 12 },
      createdAt: t,
      updatedAt: t,
    };
    const v2: Venue = {
      venueId: uid('ven'),
      weddingId: wid,
      name: 'Shantiniketan Community Hall',
      venueType: 'community_hall',
      widthFt: 85,
      lengthFt: 65,
      classification: 'indoor',
      seatingCapacity: 220,
      floorsOrSections: 1,
      accessibilitySummary: 'Wide central aisle and ground-floor accessible rows.',
      zones: [{ zoneId: 'z_main', name: 'Main Indoor Hall', zoneType: 'seating', comfortType: 'indoor', x: 40, y: 40, width: 920, height: 600 }],
      parkingCapacity: { car: 45, twoWheeler: 40, bus: 3, van: 4, accessible: 5, vip: 6, valet: 0, overflow: 15 },
      createdAt: t,
      updatedAt: t,
    };
    db.venues[v1.venueId] = v1;
    db.venues[v2.venueId] = v2;

    const evSpecs: [string, string, string, string, string, string, TemplateType][] = [
      ['Afternoon Mehendi & Tea', 'Mehendi', '2026-12-26', '14:00', '17:30', v1.venueId, 'lounge'],
      ['Winter Evening Sangeet', 'Sangeet', '2026-12-26', '18:30', '22:30', v1.venueId, 'mixed'],
      ['Wedding Ceremony', 'Wedding Ceremony', '2026-12-27', '10:00', '13:30', v2.venueId, 'two_block'],
    ];
    const events: EventItem[] = evSpecs.map(([name, eventType, date, startTime, endTime, venueId, tmpl]) => {
      const eid = uid('evt');
      const lid = uid('lay');
      const layout: Layout = {
        layoutId: lid,
        eventId: eid,
        weddingId: wid,
        venueId,
        canvasWidth: 1000,
        canvasHeight: 680,
        templateUsed: tmpl,
        objects: generateFrontendTemplate(tmpl, 32),
        assignments: {},
        version: 1,
        updatedAt: t,
      };
      db.layouts[eid] = layout;
      const ev: EventItem = {
        eventId: eid,
        weddingId: wid,
        name,
        eventType,
        date,
        startTime,
        endTime,
        venueId,
        expectedAttendance: 24,
        rsvpEnabled: tmpl !== 'two_block',
        status: 'planned',
        activeLayoutId: lid,
        createdAt: t,
        updatedAt: t,
      };
      db.events[eid] = ev;
      db.parking[eid] = {
        parkingId: uid('prk'),
        eventId: eid,
        venueId,
        expectedGuests: 24,
        vehicleEstimates: { cars: 18, twoWheelers: 10, buses: 1, vans: 1, accessibleNeeded: 2, vipNeeded: 2 },
        useRsvpVehicleData: true,
        updatedAt: t,
      };
      return ev;
    });

    const sampleGuests: [string, string, string, 'adult' | 'elderly' | 'child', boolean, boolean][] = [
      ['Raghavan Nair', 'Nair Family', 'Side A Family', 'elderly', true, true],
      ['Lakshmi Nair', 'Nair Family', 'Side A Family', 'elderly', false, true],
      ['Suresh Nair', 'Nair Family', 'Side A Family', 'adult', false, false],
      ['Kavita Nair', 'Nair Family', 'Side A Family', 'adult', false, false],
      ['Aarav Nair', 'Nair Family', 'Children', 'child', false, true],
      ['Harpreet Malhotra', 'Malhotra Family', 'Side B Family', 'elderly', true, true],
      ['Simran Malhotra', 'Malhotra Family', 'Side B Family', 'adult', false, true],
      ['Vikram Malhotra', 'Malhotra Family', 'Side B Family', 'adult', false, false],
      ['Rohan Deshmukh', 'College Circle', 'Close Friends', 'adult', false, false],
      ['Neha Kulkarni', 'College Circle', 'Close Friends', 'adult', false, false],
      ['Siddharth Iyer', 'College Circle', 'Close Friends', 'adult', false, false],
      ['Priya Menon', 'College Circle', 'Close Friends', 'adult', false, false],
      ['Dr. Thomas Mathew', 'Mathew Family', 'VIP', 'elderly', false, true],
      ['Grace Mathew', 'Mathew Family', 'VIP', 'adult', false, false],
      ['Farhan Qureshi', 'Qureshi Family', 'Close Friends', 'adult', false, false],
      ['Amina Qureshi', 'Qureshi Family', 'Close Friends', 'adult', false, true],
    ];

    sampleGuests.forEach(([name, fg, cat, age, acc, shelter], idx) => {
      const gid = uid('gst');
      db.guests[gid] = {
        guestId: gid,
        weddingId: wid,
        name,
        familyGroupId: `fam_${fg.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
        familyGroupName: fg,
        category: cat,
        ageCategory: age,
        requiresAccessibleSeat: acc,
        comfortPreferences: { preferSheltered: shelter, preferShortWalk: age === 'elderly', preferNearIndoor: age === 'elderly' },
        incompatibleGuestIds: [],
        preferredCompanionIds: [],
        createdAt: t,
      };
      events.forEach((ev) => {
        db.eventGuests[`${ev.eventId}::${gid}`] = {
          eventId: ev.eventId,
          guestId: gid,
          attendingStatus: idx % 3 === 0 ? 'confirmed' : idx % 3 === 1 ? 'expected' : 'manually_estimated',
          vehicleMode: idx % 2 === 0 ? 'car' : 'two_wheeler',
          rsvpToken: uid('rsvp'),
          updatedAt: t,
        };
      });
    });

    writeDb(db);
    return wedding;
  },

  listWeddings: (): Wedding[] => Object.values(readDb().weddings),
  getWedding: (id: string): Wedding | null => readDb().weddings[id] || null,
  createWedding: (body: Partial<Wedding>): Wedding => {
    const db = readDb();
    const t = now();
    const w: Wedding = {
      weddingId: uid('wed'),
      name: body.name || 'New Celebration',
      coupleOrFamilyNames: body.coupleOrFamilyNames,
      startDate: body.startDate || '2026-12-26',
      endDate: body.endDate || '2026-12-28',
      organizerName: body.organizerName || 'Organizer',
      description: body.description,
      customGroupLabels: body.customGroupLabels || ['Family', 'Relatives', 'Friends', 'Colleagues', 'VIP', 'Elderly', 'Children'],
      createdAt: t,
      updatedAt: t,
    };
    db.weddings[w.weddingId] = w;
    writeDb(db);
    return w;
  },
  updateWedding: (id: string, body: Partial<Wedding>): Wedding => {
    const db = readDb();
    const cur = db.weddings[id];
    const upd = { ...cur, ...body, updatedAt: now() };
    db.weddings[id] = upd;
    writeDb(db);
    return upd;
  },
  getOverview: (id: string): WeddingOverview => {
    const db = readDb();
    const wedding = db.weddings[id];
    const events = Object.values(db.events).filter((e) => e.weddingId === id);
    const guests = Object.values(db.guests).filter((g) => g.weddingId === id);
    const venues = Object.values(db.venues).filter((v) => v.weddingId === id);
    return {
      wedding,
      totalEvents: events.length,
      totalGuests: guests.length,
      totalVenues: venues.length,
      events: events.map((ev) => {
        const lay = db.layouts[ev.eventId];
        const egs = Object.values(db.eventGuests).filter((eg) => eg.eventId === ev.eventId);
        return {
          event: ev,
          totalSeats: lay ? lay.objects.reduce((s, o) => s + o.seats.length, 0) : 0,
          assignedSeats: lay ? Object.keys(lay.assignments).length : 0,
          attendingCount: egs.filter((x) => ['expected', 'confirmed', 'manually_estimated'].includes(x.attendingStatus)).length,
          hasOptimization: Boolean(db.optimizations[ev.eventId]),
          optimizationStatus: db.optimizations[ev.eventId]?.status || null,
        };
      }),
      venues,
      pendingSetup: events.length === 0 ? ['Add your first event to start designing a venue layout.'] : [],
    };
  },

  listEvents: (weddingId: string): EventItem[] =>
    Object.values(readDb().events).filter((e) => e.weddingId === weddingId),
  createEvent: (weddingId: string, body: Partial<EventItem>): EventItem => {
    const db = readDb();
    const t = now();
    const eid = uid('evt');
    const lid = uid('lay');
    const ev: EventItem = {
      eventId: eid,
      weddingId,
      name: body.name || 'New Event',
      eventType: body.eventType || 'Custom Event',
      date: body.date || '2026-12-26',
      startTime: body.startTime || '18:00',
      endTime: body.endTime || '22:00',
      description: body.description,
      venueId: body.venueId,
      expectedAttendance: body.expectedAttendance ?? 100,
      rsvpEnabled: Boolean(body.rsvpEnabled),
      status: 'draft',
      activeLayoutId: lid,
      createdAt: t,
      updatedAt: t,
    };
    db.events[eid] = ev;
    db.layouts[eid] = {
      layoutId: lid,
      eventId: eid,
      weddingId,
      venueId: body.venueId,
      canvasWidth: 1000,
      canvasHeight: 680,
      objects: [],
      assignments: {},
      version: 1,
      updatedAt: t,
    };
    Object.values(db.guests)
      .filter((g) => g.weddingId === weddingId)
      .forEach((g) => {
        db.eventGuests[`${eid}::${g.guestId}`] = {
          eventId: eid,
          guestId: g.guestId,
          attendingStatus: 'expected',
          rsvpToken: uid('rsvp'),
          updatedAt: t,
        };
      });
    writeDb(db);
    return ev;
  },
  updateEvent: (eventId: string, body: Partial<EventItem>): EventItem => {
    const db = readDb();
    const upd = { ...db.events[eventId], ...body, updatedAt: now() };
    db.events[eventId] = upd;
    writeDb(db);
    return upd;
  },
  duplicateEvent: (eventId: string, body: { newName?: string }): EventItem => {
    const db = readDb();
    const src = db.events[eventId];
    const srcLay = db.layouts[eventId];
    const t = now();
    const eid = uid('evt');
    const lid = uid('lay');
    const dup: EventItem = { ...src, eventId: eid, name: body.newName || `${src.name} (Copy)`, activeLayoutId: lid, status: 'draft', createdAt: t, updatedAt: t };
    db.events[eid] = dup;
    db.layouts[eid] = srcLay
      ? { ...srcLay, layoutId: lid, eventId: eid, assignments: {}, version: 1, updatedAt: t }
      : { layoutId: lid, eventId: eid, weddingId: src.weddingId, canvasWidth: 1000, canvasHeight: 680, objects: [], assignments: {}, version: 1, updatedAt: t };
    writeDb(db);
    return dup;
  },
  deleteEvent: (eventId: string) => {
    const db = readDb();
    delete db.events[eventId];
    delete db.layouts[eventId];
    writeDb(db);
    return { deleted: true };
  },

  listGuests: (weddingId: string): Guest[] =>
    Object.values(readDb().guests).filter((g) => g.weddingId === weddingId),
  createGuest: (weddingId: string, body: Partial<Guest>): Guest => {
    const db = readDb();
    const t = now();
    const g: Guest = {
      guestId: uid('gst'),
      weddingId,
      name: body.name || 'Guest',
      phone: body.phone,
      familyGroupId: body.familyGroupId,
      familyGroupName: body.familyGroupName,
      category: body.category || 'Family',
      ageCategory: body.ageCategory,
      requiresAccessibleSeat: Boolean(body.requiresAccessibleSeat),
      comfortPreferences: body.comfortPreferences || { preferSheltered: false, preferShortWalk: false, preferNearIndoor: false },
      incompatibleGuestIds: body.incompatibleGuestIds || [],
      preferredCompanionIds: body.preferredCompanionIds || [],
      createdAt: t,
    };
    db.guests[g.guestId] = g;
    Object.values(db.events)
      .filter((e) => e.weddingId === weddingId)
      .forEach((ev) => {
        db.eventGuests[`${ev.eventId}::${g.guestId}`] = {
          eventId: ev.eventId,
          guestId: g.guestId,
          attendingStatus: 'expected',
          rsvpToken: uid('rsvp'),
          updatedAt: t,
        };
      });
    writeDb(db);
    return g;
  },
  bulkCreateGuests: (weddingId: string, items: Partial<Guest>[]): Guest[] =>
    items.map((it) => localDemoStore.createGuest(weddingId, it)),
  updateGuest: (guestId: string, body: Partial<Guest>): Guest => {
    const db = readDb();
    const upd = { ...db.guests[guestId], ...body };
    db.guests[guestId] = upd;
    writeDb(db);
    return upd;
  },
  deleteGuest: (guestId: string) => {
    const db = readDb();
    delete db.guests[guestId];
    writeDb(db);
    return { deleted: true };
  },
  listAttendance: (eventId: string): EventGuest[] => {
    const db = readDb();
    const ev = db.events[eventId];
    if (!ev) return [];
    const guests = Object.values(db.guests).filter((g) => g.weddingId === ev.weddingId);
    const t = now();
    let changed = false;
    const out = guests.map((g) => {
      const k = `${eventId}::${g.guestId}`;
      if (!db.eventGuests[k]) {
        db.eventGuests[k] = { eventId, guestId: g.guestId, attendingStatus: 'expected', rsvpToken: uid('rsvp'), updatedAt: t };
        changed = true;
      }
      return db.eventGuests[k];
    });
    if (changed) writeDb(db);
    return out;
  },
  updateAttendance: (eventId: string, updates: { guestId: string; attendingStatus: AttendanceStatus; vehicleMode?: VehicleMode | null; seatingNotes?: string }[]): EventGuest[] => {
    const db = readDb();
    const t = now();
    const out = updates.map((u) => {
      const k = `${eventId}::${u.guestId}`;
      const cur = db.eventGuests[k];
      const eg: EventGuest = {
        eventId,
        guestId: u.guestId,
        attendingStatus: u.attendingStatus,
        vehicleMode: u.vehicleMode ?? cur?.vehicleMode ?? null,
        seatingNotes: u.seatingNotes ?? cur?.seatingNotes,
        rsvpToken: cur?.rsvpToken || uid('rsvp'),
        updatedAt: t,
      };
      db.eventGuests[k] = eg;
      return eg;
    });
    writeDb(db);
    return out;
  },

  listVenues: (weddingId: string): Venue[] =>
    Object.values(readDb().venues).filter((v) => v.weddingId === weddingId),
  createVenue: (weddingId: string, body: Partial<Venue>): Venue => {
    const db = readDb();
    const t = now();
    const v: Venue = {
      venueId: uid('ven'),
      weddingId,
      name: body.name || 'Venue',
      venueType: body.venueType || 'community_hall',
      widthFt: body.widthFt ?? 80,
      lengthFt: body.lengthFt ?? 60,
      classification: body.classification || 'indoor',
      seatingCapacity: body.seatingCapacity ?? 180,
      floorsOrSections: body.floorsOrSections ?? 1,
      accessibilitySummary: body.accessibilitySummary,
      zones: body.zones || [],
      parkingCapacity: body.parkingCapacity || { car: 40, twoWheeler: 30, bus: 2, van: 3, accessible: 4, vip: 4, valet: 0, overflow: 15 },
      createdAt: t,
      updatedAt: t,
    };
    db.venues[v.venueId] = v;
    writeDb(db);
    return v;
  },
  deleteVenue: (venueId: string) => {
    const db = readDb();
    delete db.venues[venueId];
    writeDb(db);
    return { deleted: true };
  },

  getLayout: (eventId: string): Layout => {
    const db = readDb();
    if (db.layouts[eventId]) return db.layouts[eventId];
    const ev = db.events[eventId];
    const lay: Layout = {
      layoutId: uid('lay'),
      eventId,
      weddingId: ev?.weddingId || '',
      venueId: ev?.venueId,
      canvasWidth: 1000,
      canvasHeight: 680,
      objects: [],
      assignments: {},
      version: 1,
      updatedAt: now(),
    };
    db.layouts[eventId] = lay;
    writeDb(db);
    return lay;
  },
  saveLayout: (eventId: string, body: Partial<Layout> & { saveVersionNote?: string }): Layout => {
    const db = readDb();
    const cur = localDemoStore.getLayout(eventId);
    const t = now();
    const upd: Layout = {
      ...cur,
      ...body,
      version: cur.version + 1,
      updatedAt: t,
    };
    db.layouts[eventId] = upd;
    if (body.saveVersionNote) {
      const vers = db.versions[eventId] || [];
      vers.unshift({
        versionId: uid('ver'),
        layoutId: upd.layoutId,
        eventId,
        versionNumber: upd.version,
        note: body.saveVersionNote,
        snapshot: upd,
        createdAt: t,
      });
      db.versions[eventId] = vers;
    }
    writeDb(db);
    return upd;
  },
  applyTemplate: (eventId: string, template: TemplateType, guestHint?: number): Layout => {
    const objs = generateFrontendTemplate(template, guestHint || 32);
    return localDemoStore.saveLayout(eventId, {
      templateUsed: template,
      objects: objs,
      assignments: {},
      saveVersionNote: `Applied '${template}' template`,
    });
  },
  listVersions: (eventId: string): LayoutVersion[] => readDb().versions[eventId] || [],
  restoreVersion: (eventId: string, versionId: string): Layout => {
    const vers = localDemoStore.listVersions(eventId);
    const found = vers.find((v) => v.versionId === versionId);
    if (!found) return localDemoStore.getLayout(eventId);
    return localDemoStore.saveLayout(eventId, { ...found.snapshot, saveVersionNote: `Restored v${found.versionNumber}` });
  },

  getParkingConfig: (eventId: string): ParkingConfig => {
    const db = readDb();
    if (db.parking[eventId]) return db.parking[eventId];
    const ev = db.events[eventId];
    const cfg: ParkingConfig = {
      parkingId: uid('prk'),
      eventId,
      venueId: ev?.venueId,
      expectedGuests: ev?.expectedAttendance || 100,
      vehicleEstimates: { cars: 0, twoWheelers: 0, buses: 0, vans: 0, accessibleNeeded: 0, vipNeeded: 0 },
      useRsvpVehicleData: true,
      updatedAt: now(),
    };
    db.parking[eventId] = cfg;
    writeDb(db);
    return cfg;
  },
  updateParkingConfig: (eventId: string, body: { expectedGuests: number; vehicleEstimates: VehicleEstimates; useRsvpVehicleData: boolean; notes?: string }): ParkingConfig => {
    const db = readDb();
    const cur = localDemoStore.getParkingConfig(eventId);
    const upd = { ...cur, ...body, updatedAt: now() };
    db.parking[eventId] = upd;
    writeDb(db);
    return upd;
  },
  getParkingAnalysis: (eventId: string): ParkingAnalysis => {
    const db = readDb();
    const ev = db.events[eventId];
    const venue = ev?.venueId ? db.venues[ev.venueId] : undefined;
    const cfg = localDemoStore.getParkingConfig(eventId);
    const cap = venue?.parkingCapacity || { car: 40, twoWheeler: 30, bus: 2, van: 3, accessible: 4, vip: 4, valet: 0, overflow: 15 };
    const est = cfg.vehicleEstimates;
    const carPool = cap.car + cap.valet;
    const warnings: ParkingAnalysis['warnings'] = [];
    if (est.cars > carPool + cap.overflow) {
      warnings.push({ severity: 'critical', code: 'CAR_OVER_CAPACITY', message: `Car demand (${est.cars}) exceeds total car + overflow capacity (${carPool + cap.overflow}).` });
    }
    return {
      eventId,
      venueId: ev?.venueId,
      venueName: venue?.name,
      capacity: cap,
      directDemand: est,
      overlappingEvents: [],
      combinedDemand: est,
      remainingSpaces: {
        cars: carPool - est.cars,
        twoWheelers: cap.twoWheeler - est.twoWheelers,
        busesAndVans: cap.bus + cap.van - (est.buses + est.vans),
        accessible: cap.accessible - est.accessibleNeeded,
      },
      utilizationPercent: {
        cars: carPool ? Math.round((est.cars / carPool) * 1000) / 10 : 0,
        twoWheelers: cap.twoWheeler ? Math.round((est.twoWheelers / cap.twoWheeler) * 1000) / 10 : 0,
        busesAndVans: cap.bus + cap.van ? Math.round(((est.buses + est.vans) / (cap.bus + cap.van)) * 1000) / 10 : 0,
        accessible: cap.accessible ? Math.round((est.accessibleNeeded / cap.accessible) * 1000) / 10 : 0,
      },
      warnings,
    };
  },

  previewOptimizeOffline: (eventId: string): OptimizationResult => {
    const db = readDb();
    const lay = localDemoStore.getLayout(eventId);
    const ev = db.events[eventId];
    const guests = Object.values(db.guests).filter((g) => g.weddingId === ev?.weddingId);
    const flatSeats = lay.objects.flatMap((o) => o.seats.map((s) => ({ obj: o, seat: s })));
    const newAssign: Record<string, string> = {};
    const assignments: OptimizationResult['assignments'] = [];
    const sortedGuests = [...guests].sort((a, b) => (a.familyGroupName || '').localeCompare(b.familyGroupName || ''));
    const unassigned: OptimizationResult['unassignedGuests'] = [];
    let si = 0;
    for (const g of sortedGuests) {
      if (si >= flatSeats.length) {
        unassigned.push({ guestId: g.guestId, name: g.name, reason: 'Venue layout capacity reached.' });
        continue;
      }
      const { obj, seat } = flatSeats[si++];
      newAssign[seat.seatId] = g.guestId;
      assignments.push({
        seatId: seat.seatId,
        seatLabel: seat.label,
        objectId: obj.objectId,
        objectLabel: obj.label,
        guestId: g.guestId,
        guestName: g.name,
        familyGroupName: g.familyGroupName || g.category,
      });
    }
    localDemoStore.saveLayout(eventId, { assignments: newAssign });
    const res: OptimizationResult = {
      resultId: uid('opt'),
      eventId,
      layoutId: lay.layoutId,
      status: unassigned.length ? 'FEASIBLE' : 'OPTIMAL',
      solver: 'Frontend Preview Mode (Connect FastAPI + OR-Tools CP-SAT backend for constraint solving)',
      stages: [
        { stage: 'frontend_preview', label: 'Frontend local preview placement (backend offline)', status: 'warning', summary: `Grouped ${assignments.length} guests across ${flatSeats.length} seats. Start FastAPI backend for full OR-Tools CP-SAT verification.`, durationMs: 4 },
      ],
      assignments,
      unassignedGuests: unassigned,
      hardViolations: [],
      softSatisfactionPercent: 0,
      capacityUtilizationPercent: flatSeats.length ? Math.round((assignments.length / flatSeats.length) * 1000) / 10 : 0,
      totalSeats: flatSeats.length,
      assignedCount: assignments.length,
      guestsMovedCount: 0,
      explanations: [
        'Running in Frontend Preview Mode because the Python FastAPI + OR-Tools backend is not connected yet.',
      ],
      suggestedAlternatives: [],
      solveDurationMs: 4,
      createdAt: now(),
    };
    db.optimizations[eventId] = res;
    writeDb(db);
    return res;
  },

  getLatestOptimization: (eventId: string): OptimizationResult | null =>
    readDb().optimizations[eventId] || null,

  getFinalPlan: (eventId: string) => {
    const db = readDb();
    const ev = db.events[eventId];
    const wedding = ev ? db.weddings[ev.weddingId] : null;
    const venue = ev?.venueId ? db.venues[ev.venueId] : null;
    const layout = localDemoStore.getLayout(eventId);
    const guests = Object.values(db.guests).filter((g) => g.weddingId === ev?.weddingId);
    const guestMap = Object.fromEntries(guests.map((g) => [g.guestId, g]));
    return {
      wedding,
      event: ev,
      venue,
      layout,
      tableAssignments: layout.objects
        .filter((o) => o.seats.length > 0)
        .map((o) => ({
          objectId: o.objectId,
          label: o.label,
          type: o.type,
          comfortType: o.comfortType,
          capacity: o.capacity,
          occupied: o.seats.filter((s) => layout.assignments[s.seatId]).length,
          seats: o.seats.map((s) => {
            const g = layout.assignments[s.seatId] ? guestMap[layout.assignments[s.seatId]] : null;
            return {
              seatId: s.seatId,
              seatLabel: s.label,
              isAccessible: s.isAccessible,
              guestId: g?.guestId || null,
              guestName: g?.name || null,
              familyGroupName: g?.familyGroupName || null,
            };
          }),
        })),
      parking: localDemoStore.getParkingAnalysis(eventId),
      warnings: [],
      generatedAt: now(),
    };
  },
};
