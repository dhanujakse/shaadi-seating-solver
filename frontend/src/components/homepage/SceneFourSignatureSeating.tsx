import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMotionValueEvent, useScroll } from 'framer-motion';
import { ArrowRight, CheckCircle2, Cpu, Play, RotateCcw } from 'lucide-react';
import { Button } from '../ui';
import type { Guest } from '../../types';
import { getCharacterAppearance } from '../../utils/characterAppearance';

const DEMO_GUESTS: Guest[] = [
  ['Raghavan N.', 'Nair Family', 'elderly', true],
  ['Lakshmi N.', 'Nair Family', 'elderly', false],
  ['Suresh N.', 'Nair Family', 'adult', false],
  ['Kavita N.', 'Nair Family', 'adult', false],
  ['Aarav N.', 'Nair Family', 'child', false],
  ['Meera N.', 'Nair Family', 'adult', false],
  ['Ananya N.', 'Nair Family', 'adult', false],
  ['Rishi N.', 'Nair Family', 'child', false],
  ['Harpreet M.', 'Malhotra Family', 'elderly', true],
  ['Simran M.', 'Malhotra Family', 'adult', false],
  ['Vikram M.', 'Malhotra Family', 'adult', false],
  ['Zoya M.', 'Malhotra Family', 'child', false],
  ['Kabir M.', 'Malhotra Family', 'adult', false],
  ['Devika M.', 'Malhotra Family', 'adult', false],
  ['Arjun M.', 'Malhotra Family', 'adult', false],
  ['Tara M.', 'Malhotra Family', 'adult', false],
  ['Farhan Q.', 'Close Friends', 'adult', false],
  ['Amina Q.', 'Close Friends', 'adult', false],
  ['Rohan D.', 'Close Friends', 'adult', false],
  ['Neha K.', 'Close Friends', 'adult', false],
  ['Siddharth I.', 'Close Friends', 'adult', false],
  ['Priya M.', 'Close Friends', 'adult', false],
  ['Dr. Mathew', 'VIP', 'elderly', false],
  ['Grace M.', 'VIP', 'adult', false],
].map(([name, fam, age, acc], idx) => ({
  guestId: `home_demo_${idx + 1}`,
  weddingId: 'home_preview',
  name: name as string,
  familyGroupId: fam as string,
  familyGroupName: fam as string,
  category: fam as string,
  ageCategory: age as 'adult' | 'elderly' | 'child',
  requiresAccessibleSeat: acc as boolean,
  comfortPreferences: { preferSheltered: false, preferShortWalk: false, preferNearIndoor: false },
  incompatibleGuestIds: [],
  preferredCompanionIds: [],
  createdAt: '',
}));

const TABLES = [
  { id: 'T1', label: 'Table 1 · Nair Family', cx: 205, cy: 265, r: 44 },
  { id: 'T2', label: 'Table 2 · Malhotra Family', cx: 450, cy: 265, r: 44 },
  { id: 'T3', label: 'Table 3 · Friends & VIP', cx: 695, cy: 265, r: 44 },
];

const ENTRANCE = { x: 450, y: 432 };

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function easeInOut(t: number) {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

export default function SceneFourSignatureSeating({
  animationsActive,
}: {
  animationsActive: boolean;
}) {
  const navigate = useNavigate();
  const containerRef = useRef<HTMLElement | null>(null);
  const [scrollProg, setScrollProg] = useState(0);
  const [manualProg, setManualProg] = useState<number | null>(null);
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [idlePhase, setIdlePhase] = useState(0);
  const animTimerRef = useRef<number | null>(null);

  const { scrollYProgress } = useScroll({
    target: containerRef,
    offset: ['start start', 'end end'],
  });

  useMotionValueEvent(scrollYProgress, 'change', (latest) => {
    if (manualProg === null) {
      setScrollProg(latest);
    }
  });

  // Gentle real-presence breathing / conversation micro-sway for seated guests
  useEffect(() => {
    if (!animationsActive) return;
    let raf: number;
    const loop = (now: number) => {
      setIdlePhase(now * 0.0022);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [animationsActive]);

  const progress = manualProg !== null ? manualProg : animationsActive ? scrollProg : 0.85;

  const seatTargets = useMemo(() => {
    const out: {
      x: number;
      y: number;
      tableCx: number;
      tableCy: number;
      tableLabel: string;
      seatLabel: string;
      inwardTilt: number;
    }[] = [];
    TABLES.forEach((tbl) => {
      for (let i = 0; i < 8; i++) {
        const angle = (2 * Math.PI * i) / 8 - Math.PI / 2;
        const sx = tbl.cx + (tbl.r + 23) * Math.cos(angle);
        const sy = tbl.cy + (tbl.r + 23) * Math.sin(angle);
        // Subtle head/shoulder lean toward table center so guests feel gathered around the table
        const inwardTilt = Math.max(-9, Math.min(9, ((tbl.cx - sx) / 60) * 8));
        out.push({
          x: sx,
          y: sy,
          tableCx: tbl.cx,
          tableCy: tbl.cy,
          tableLabel: tbl.label,
          seatLabel: `${tbl.id}-S${i + 1}`,
          inwardTilt,
        });
      }
    });
    return out;
  }, []);

  const triggerPlayDemo = () => {
    if (animTimerRef.current) cancelAnimationFrame(animTimerRef.current);
    setManualProg(0);
    const start = performance.now();
    const duration = 3800;
    const tick = (now: number) => {
      const p = clamp01((now - start) / duration);
      setManualProg(p);
      if (p < 1) {
        animTimerRef.current = requestAnimationFrame(tick);
      }
    };
    animTimerRef.current = requestAnimationFrame(tick);
  };

  const resetDemo = () => {
    if (animTimerRef.current) cancelAnimationFrame(animTimerRef.current);
    setManualProg(null);
  };

  const stageStatus =
    progress < 0.14
      ? 'Tables ready — 24 vacant seats awaiting optimization'
      : progress < 0.24
        ? 'Optimizing family groups & accessibility constraints...'
        : progress < 0.82
          ? 'Assigning seats — guests moving from entrance to tables...'
          : 'Every guest finds their place — 24/24 seated · 0 conflicts';

  const seatedCount = DEMO_GUESTS.filter((_, idx) => {
    const startAt = 0.2 + idx * 0.02;
    return progress >= startAt + 0.14;
  }).length;

  return (
    <section
      ref={containerRef}
      className="relative bg-[#FBF8F1] py-16 lg:min-h-[210vh] lg:py-0"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:sticky lg:top-16 lg:flex lg:min-h-[calc(100vh-4rem)] lg:flex-col lg:justify-center lg:px-8 lg:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center gap-2 rounded-full border border-[#CBD8C6] bg-[#E9F0E6] px-3 py-1 text-xs font-semibold text-[#193B2D]">
              <Cpu className="h-3.5 w-3.5" />
              Interactive Sample Preview
            </div>
            <h2 className="mt-3 font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
              Every guest finds their place.
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Button size="sm" variant="secondary" onClick={triggerPlayDemo}>
              <Play className="h-3.5 w-3.5" />
              Animate Seating
            </Button>
            {manualProg !== null && (
              <Button size="sm" variant="ghost" onClick={resetDemo}>
                <RotateCcw className="h-3.5 w-3.5" />
                Sync to Scroll
              </Button>
            )}
            <Button size="sm" onClick={() => navigate('/app')}>
              Explore Seating Planner
              <ArrowRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        <div className="mt-6 rounded-3xl border border-[#DFD9C9] bg-[#F4EFE3] p-4 shadow-[0_14px_40px_-18px_rgba(16,41,31,0.18)] sm:p-6">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="inline-flex items-center gap-2 font-medium text-[#193B2D]">
              {progress >= 0.82 ? (
                <CheckCircle2 className="h-4 w-4 text-[#193B2D]" />
              ) : (
                <span className="h-2.5 w-2.5 rounded-full bg-[#C6A66A]" />
              )}
              <span>{stageStatus}</span>
            </div>
            <div className="font-semibold text-[#4D5A52] tabular-nums">
              {seatedCount} / 24 Seated
            </div>
          </div>

          <div className="relative overflow-hidden rounded-2xl border border-[#DFD9C9] bg-[#FBF8F1]">
            <svg viewBox="0 0 900 470" className="h-auto w-full select-none">
              <defs>
                <pattern id="homeGrid" width="30" height="30" patternUnits="userSpaceOnUse">
                  <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#EDE6D6" strokeWidth="1" />
                </pattern>
                <radialGradient id="stageWarmth" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F5DBA6" stopOpacity="0.4" />
                  <stop offset="100%" stopColor="#F5DBA6" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect width="900" height="470" fill="url(#homeGrid)" />

              {/* Soft ambient lighting pools around stage and tables */}
              <ellipse cx="450" cy="60" rx="220" ry="70" fill="url(#stageWarmth)" />
              {TABLES.map((t) => (
                <circle key={`glow_${t.id}`} cx={t.cx} cy={t.cy} r={88} fill="url(#stageWarmth)" />
              ))}

              {/* Focal Stage */}
              <rect
                x="280"
                y="24"
                width="340"
                height="68"
                rx="12"
                fill="#E9DEC8"
                stroke="#C6A66A"
                strokeWidth="2"
              />
              <text
                x="450"
                y="63"
                textAnchor="middle"
                fill="#10291F"
                fontSize="14"
                fontWeight="600"
              >
                Ceremony &amp; Celebration Stage
              </text>

              {/* Central Processional Aisle */}
              <rect
                x="422"
                y="102"
                width="56"
                height="295"
                rx="8"
                fill="#F4E5E2"
                stroke="#DFC1BB"
                strokeDasharray="5 5"
              />

              {/* Entrance */}
              <rect
                x="375"
                y="412"
                width="150"
                height="38"
                rx="10"
                fill="#E2EFE8"
                stroke="#B8D3C3"
              />
              <text
                x="450"
                y="435"
                textAnchor="middle"
                fill="#193B2D"
                fontSize="12"
                fontWeight="600"
              >
                Venue Entrance
              </text>

              {/* Tables with Floral Centerpiece */}
              {TABLES.map((tbl) => (
                <g key={tbl.id}>
                  <circle
                    cx={tbl.cx}
                    cy={tbl.cy}
                    r={tbl.r + 3}
                    fill="#10291F"
                    opacity="0.06"
                  />
                  <circle
                    cx={tbl.cx}
                    cy={tbl.cy}
                    r={tbl.r}
                    fill="#E7EFE5"
                    stroke="#C6A66A"
                    strokeWidth="2"
                  />
                  {/* Centerpiece floral ring */}
                  <circle cx={tbl.cx} cy={tbl.cy} r={11} fill="#F4E5E2" stroke="#D9B9B2" strokeWidth="1" />
                  <circle cx={tbl.cx} cy={tbl.cy} r={4.5} fill="#E4A853" />
                  <text
                    x={tbl.cx}
                    y={tbl.cy + 26}
                    textAnchor="middle"
                    fill="#10291F"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {tbl.id}
                  </text>
                  <text
                    x={tbl.cx}
                    y={tbl.cy + 98}
                    textAnchor="middle"
                    fill="#5C6860"
                    fontSize="11"
                  >
                    {tbl.label}
                  </text>
                </g>
              ))}

              {/* Seat Cushions with Approaching Glow */}
              {seatTargets.map((s, idx) => {
                const startAt = 0.2 + idx * 0.02;
                const isApproaching = progress >= startAt && progress < startAt + 0.14;
                const isClaimed = progress >= startAt + 0.14;
                return (
                  <g key={idx}>
                    {isApproaching && (
                      <circle
                        cx={s.x}
                        cy={s.y}
                        r="15"
                        fill="rgba(198,166,106,0.22)"
                        stroke="#C6A66A"
                        strokeWidth="1.2"
                      />
                    )}
                    <circle
                      cx={s.x}
                      cy={s.y}
                      r="11"
                      fill={isClaimed ? '#DCE5D9' : '#FFFFFF'}
                      stroke={isClaimed ? '#193B2D' : '#9AA29C'}
                      strokeDasharray={isClaimed ? undefined : '3 2'}
                    />
                  </g>
                );
              })}

              {/* Realistic Illustrated SVG Guest Characters */}
              {DEMO_GUESTS.map((guest, idx) => {
                const startAt = 0.2 + idx * 0.02;
                const travelSpan = 0.14;
                if (progress < 0.15) return null;

                const t = clamp01((progress - startAt) / travelSpan);
                const u = easeInOut(t);
                const target = seatTargets[idx];
                const startX = ENTRANCE.x + ((idx % 5) - 2) * 14;
                const startY = ENTRANCE.y - 6;
                const ctrlX = (startX + target.x) / 2 + (idx % 2 === 0 ? 24 : -24);
                const ctrlY = (startY + target.y) / 2 - 22;
                const inv = 1 - u;

                const x = inv * inv * startX + 2 * inv * u * ctrlX + u * u * target.x;
                const y = inv * inv * startY + 2 * inv * u * ctrlY + u * u * target.y;
                const isSeated = t >= 1;
                const walkPhase = t * Math.PI * 8;
                const stride = !isSeated && t > 0 ? Math.sin(walkPhase) : 0;
                const bob = !isSeated && t > 0 ? -Math.abs(stride) * 2.6 : 0;

                // Subtle live seated conversation/breathing sway once seated
                const idleSway =
                  isSeated && animationsActive
                    ? Math.sin(idlePhase + idx * 1.3) * 1.4
                    : 0;
                const leanAngle = isSeated ? target.inwardTilt * 0.45 + idleSway : stride * 2.5;

                const app = getCharacterAppearance(guest);
                const isHovered = hoveredIdx === idx;

                return (
                  <g
                    key={guest.guestId}
                    transform={`translate(${x}, ${y + bob}) scale(${app.isChildScale}) rotate(${leanAngle})`}
                    onMouseEnter={() => setHoveredIdx(idx)}
                    onMouseLeave={() => setHoveredIdx(null)}
                    style={{ cursor: 'pointer' }}
                  >
                    {isHovered && (
                      <circle r="18" fill="rgba(198,166,106,0.26)" stroke="#C6A66A" strokeWidth="2" />
                    )}
                    {/* Ground contact shadow */}
                    <ellipse
                      cx="0"
                      cy={isSeated ? 9.5 : 13.5}
                      rx={isSeated ? 8.5 : 6.2 - Math.abs(stride) * 1.1}
                      ry="2.3"
                      fill="rgba(16,41,31,0.20)"
                    />
                    {!isSeated ? (
                      <>
                        {/* Walking stride legs + shoes */}
                        <rect x="-4" y={3.8 + stride * 1.6} width="2.9" height="8.2" rx="1.4" fill="#353E38" />
                        <ellipse cx="-2.6" cy={12.4 + stride * 1.6} rx="2" ry="1" fill="#232925" />
                        <rect x="1.1" y={3.8 - stride * 1.6} width="2.9" height="8.2" rx="1.4" fill="#353E38" />
                        <ellipse cx="2.5" cy={12.4 - stride * 1.6} rx="2" ry="1" fill="#232925" />

                        {/* Neck & Torso */}
                        <rect x="-1.6" y="-6.6" width="3.2" height="2.8" rx="1.2" fill={app.skin} />
                        <rect x="-5.8" y="-4.8" width="11.6" height="10" rx="3.8" fill={app.outfitPrimary} />
                        {app.hasStole && (
                          <path d="M -3.8 -4.4 L -0.8 4.8" stroke={app.outfitAccent} strokeWidth="2.2" strokeLinecap="round" />
                        )}

                        {/* Swinging arms */}
                        <line
                          x1="-5.8"
                          y1="-3"
                          x2="-7.6"
                          y2={2.6 - stride * 2}
                          stroke={app.outfitPrimary}
                          strokeWidth="2.4"
                          strokeLinecap="round"
                        />
                        <circle cx="-7.6" cy={2.8 - stride * 2} r="1.4" fill={app.skin} />
                        <line
                          x1="5.8"
                          y1="-3"
                          x2="7.6"
                          y2={2.6 + stride * 2}
                          stroke={app.outfitPrimary}
                          strokeWidth="2.4"
                          strokeLinecap="round"
                        />
                        <circle cx="7.6" cy={2.8 + stride * 2} r="1.4" fill={app.skin} />
                      </>
                    ) : (
                      <>
                        {/* Seated posture */}
                        <rect x="-6.6" y="3.4" width="13.2" height="5.2" rx="2.6" fill="#353E38" />
                        <rect x="-1.6" y="-6.2" width="3.2" height="2.6" rx="1.2" fill={app.skin} />
                        <rect x="-5.6" y="-4.4" width="11.2" height="9" rx="3.6" fill={app.outfitPrimary} />
                        {app.hasStole && (
                          <path d="M -3.4 -4 L -0.6 4.2" stroke={app.outfitAccent} strokeWidth="2.1" strokeLinecap="round" />
                        )}
                        <circle cx="-4.6" cy="4" r="1.45" fill={app.skin} />
                        <circle cx="4.6" cy="4" r="1.45" fill={app.skin} />
                      </>
                    )}

                    {/* Hair back */}
                    {app.hairStyle === 'bun' && <circle cx="0" cy="-13.4" r="2.6" fill={app.hairColor} />}
                    {app.hairStyle === 'wavy' && (
                      <rect x="-5.4" y="-13" width="10.8" height="8" rx="4.2" fill={app.hairColor} />
                    )}

                    {/* Head + Hair + Expression */}
                    <circle cx="0" cy="-8.9" r="4.5" fill={app.skin} />
                    <path d="M -4.4 -9.4 A 4.5 4.5 0 0 1 4.4 -9.4 Z" fill={app.hairColor} />
                    <circle cx="-1.5" cy="-8.8" r="0.55" fill="#1E2421" />
                    <circle cx="1.5" cy="-8.8" r="0.55" fill="#1E2421" />
                    <path
                      d="M -1.3 -7.1 Q 0 -6.3 1.3 -7.1"
                      fill="none"
                      stroke="#9E624D"
                      strokeWidth="0.7"
                      strokeLinecap="round"
                    />
                  </g>
                );
              })}
            </svg>

            {hoveredIdx !== null && (
              <div className="pointer-events-none absolute top-3 right-3 rounded-xl border border-[#DFD9C9] bg-[#10291F]/95 px-3.5 py-2 text-xs text-[#F8F5ED] shadow-md">
                <div className="font-semibold">{DEMO_GUESTS[hoveredIdx].name}</div>
                <div className="text-[11px] text-[#DCE5D9]">
                  {DEMO_GUESTS[hoveredIdx].familyGroupName} · {seatTargets[hoveredIdx].seatLabel}
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
