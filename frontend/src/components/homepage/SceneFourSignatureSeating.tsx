import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMotionValueEvent, useScroll } from 'framer-motion';
import { ArrowRight, CheckCircle2, Play, RotateCcw } from 'lucide-react';
import { Button } from '../ui';
import type { DemoGuest as Guest } from '../../types';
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
  ['Dr. Mathew', 'VIP Elders', 'elderly', false],
  ['Grace M.', 'VIP Elders', 'adult', false],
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

type DemoPattern = 'ceremony_mixed' | 'u_courtyard';

interface SeatTarget {
  x: number;
  y: number;
  seatLabel: string;
  zoneLabel: string;
  inwardTilt: number;
}

const ENTRANCE = { x: 450, y: 440 };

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
  const [pattern, setPattern] = useState<DemoPattern>('ceremony_mixed');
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

  // Authentic Indian Wedding Seat Coordinates (24 seats, zero generic round conference tables)
  const seatTargets = useMemo<SeatTarget[]>(() => {
    const out: SeatTarget[] = [];

    if (pattern === 'ceremony_mixed') {
      // Block A (Left rectangular rows facing stage: 2 rows x 4 seats = 8 seats)
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          out.push({
            x: 175 + c * 52,
            y: 162 + r * 66,
            seatLabel: `Left Row ${r + 1}-${c + 1}`,
            zoneLabel: 'Side A Ceremony Block',
            inwardTilt: 4,
          });
        }
      }
      // Block B (Right rectangular rows facing stage: 2 rows x 4 seats = 8 seats)
      for (let r = 0; r < 2; r++) {
        for (let c = 0; c < 4; c++) {
          out.push({
            x: 565 + c * 52,
            y: 162 + r * 66,
            seatLabel: `Right Row ${r + 1}-${c + 1}`,
            zoneLabel: 'Side B Ceremony Block',
            inwardTilt: -4,
          });
        }
      }
      // Rear Left Lounge Sofa (4 seats)
      for (let c = 0; c < 4; c++) {
        out.push({
          x: 168 + c * 54,
          y: 334,
          seatLabel: `Lounge A-${c + 1}`,
          zoneLabel: 'Family Lounge Sofa',
          inwardTilt: 3,
        });
      }
      // Rear Right Lounge Sofa (4 seats)
      for (let c = 0; c < 4; c++) {
        out.push({
          x: 572 + c * 54,
          y: 334,
          seatLabel: `Lounge B-${c + 1}`,
          zoneLabel: 'Elders & VIP Sofa',
          inwardTilt: -3,
        });
      }
      return out;
    }

    // U-Shaped Courtyard Banquet Formation around Central Focal Floor (24 seats)
    // Left Wing (8 seats along rectangular banquet table)
    for (let i = 0; i < 4; i++) {
      out.push({
        x: 138,
        y: 150 + i * 58,
        seatLabel: `West Wing-${i + 1}`,
        zoneLabel: 'West Banquet Wing',
        inwardTilt: 6,
      });
      out.push({
        x: 242,
        y: 150 + i * 58,
        seatLabel: `West Inner-${i + 1}`,
        zoneLabel: 'West Banquet Wing',
        inwardTilt: -6,
      });
    }
    // Right Wing (8 seats along rectangular banquet table)
    for (let i = 0; i < 4; i++) {
      out.push({
        x: 658,
        y: 150 + i * 58,
        seatLabel: `East Inner-${i + 1}`,
        zoneLabel: 'East Banquet Wing',
        inwardTilt: 6,
      });
      out.push({
        x: 762,
        y: 150 + i * 58,
        seatLabel: `East Wing-${i + 1}`,
        zoneLabel: 'East Banquet Wing',
        inwardTilt: -6,
      });
    }
    // Front Top Lounge / Head Wing (8 seats along lower U-curve)
    for (let i = 0; i < 8; i++) {
      out.push({
        x: 286 + i * 47,
        y: 368,
        seatLabel: `South Wing-${i + 1}`,
        zoneLabel: 'Courtyard U-Wing',
        inwardTilt: 0,
      });
    }
    return out;
  }, [pattern]);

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
      ? 'Venue ready — rectangular rows & lounge seats awaiting guests'
      : progress < 0.24
      ? 'Optimizing family groups, aisle access & comfort preferences...'
      : progress < 0.82
      ? 'Guests walking up the central aisle to their assigned seats...'
      : 'Every guest finds their place — 24/24 seated · 0 conflicts';

  const seatedCount = DEMO_GUESTS.filter((_, idx) => {
    const startAt = 0.2 + idx * 0.02;
    return progress >= startAt + 0.14;
  }).length;

  return (
    <section
      id="seating-demo"
      ref={containerRef}
      className="relative bg-[#FBF8F1] py-16 lg:min-h-[210vh] lg:py-0"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:sticky lg:top-16 lg:flex lg:min-h-[calc(100vh-4rem)] lg:flex-col lg:justify-center lg:px-8 lg:py-10">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="inline-flex items-center rounded-full border border-[#CBD8C6] bg-[#E9F0E6] px-3 py-1 text-xs font-semibold text-[#193B2D]">
              Interactive Sample Preview
            </div>
            <h2 className="mt-3 font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
              Every guest finds their place.
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Switch between Indian Ceremony + Lounge and U-Shaped Courtyard */}
            <div className="inline-flex rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] p-0.5 text-xs">
              <button
                type="button"
                onClick={() => setPattern('ceremony_mixed')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold cursor-pointer ${
                  pattern === 'ceremony_mixed'
                    ? 'bg-[#193B2D] text-white'
                    : 'text-[#4D5A52] hover:bg-[#F2ECE0]'
                }`}
              >
                Two-Block + Lounge
              </button>
              <button
                type="button"
                onClick={() => setPattern('u_courtyard')}
                className={`rounded-lg px-2.5 py-1.5 font-semibold cursor-pointer ${
                  pattern === 'u_courtyard'
                    ? 'bg-[#193B2D] text-white'
                    : 'text-[#4D5A52] hover:bg-[#F2ECE0]'
                }`}
              >
                U-Shaped Courtyard
              </button>
            </div>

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
            <svg viewBox="0 0 900 475" className="h-auto w-full select-none">
              <defs>
                <pattern id="homeGrid" width="30" height="30" patternUnits="userSpaceOnUse">
                  <path d="M 30 0 L 0 0 0 30" fill="none" stroke="#EDE6D6" strokeWidth="1" />
                </pattern>
                <radialGradient id="stageWarmth" cx="50%" cy="50%" r="50%">
                  <stop offset="0%" stopColor="#F5DBA6" stopOpacity="0.45" />
                  <stop offset="100%" stopColor="#F5DBA6" stopOpacity="0" />
                </radialGradient>
              </defs>
              <rect width="900" height="475" fill="url(#homeGrid)" />

              <ellipse cx="450" cy="64" rx="250" ry="74" fill="url(#stageWarmth)" />

              {/* Ceremony / Celebration Stage */}
              <rect
                x="265"
                y="22"
                width="370"
                height="72"
                rx="14"
                fill="#E9DEC8"
                stroke="#C6A66A"
                strokeWidth="2"
              />
              <rect
                x="285"
                y="32"
                width="330"
                height="52"
                rx="9"
                fill="none"
                stroke="#C6A66A"
                strokeOpacity="0.45"
                strokeDasharray="4 4"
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

              {pattern === 'ceremony_mixed' ? (
                <>
                  {/* Wide Open Central Processional Aisle */}
                  <rect
                    x="412"
                    y="108"
                    width="76"
                    height="292"
                    rx="10"
                    fill="#F4E5E2"
                    stroke="#DFC1BB"
                    strokeDasharray="5 5"
                  />
                  <text
                    x="450"
                    y="256"
                    textAnchor="middle"
                    fill="#8C514B"
                    fontSize="10"
                    fontWeight="600"
                  >
                    Central Aisle
                  </text>

                  {/* Left & Right Rectangular Seating Zones */}
                  <rect
                    x="130"
                    y="124"
                    width="246"
                    height="146"
                    rx="14"
                    fill="#E9F0E6"
                    fillOpacity="0.55"
                    stroke="#CBD8C6"
                  />
                  <text x="253" y="142" textAnchor="middle" fill="#193B2D" fontSize="10" fontWeight="600">
                    Side A Rectangular Rows
                  </text>

                  <rect
                    x="524"
                    y="124"
                    width="246"
                    height="146"
                    rx="14"
                    fill="#E9F0E6"
                    fillOpacity="0.55"
                    stroke="#CBD8C6"
                  />
                  <text x="647" y="142" textAnchor="middle" fill="#193B2D" fontSize="10" fontWeight="600">
                    Side B Rectangular Rows
                  </text>

                  {/* Pastel Rear Lounge Sofas */}
                  <rect
                    x="136"
                    y="302"
                    width="234"
                    height="62"
                    rx="16"
                    fill="#DCE5D9"
                    stroke="#B6C9B2"
                    strokeWidth="1.5"
                  />
                  <text x="253" y="382" textAnchor="middle" fill="#5C6860" fontSize="10">
                    Family Lounge Sofa
                  </text>

                  <rect
                    x="530"
                    y="302"
                    width="234"
                    height="62"
                    rx="16"
                    fill="#F4E5E2"
                    stroke="#DEC0BA"
                    strokeWidth="1.5"
                  />
                  <text x="647" y="382" textAnchor="middle" fill="#5C6860" fontSize="10">
                    Elders &amp; VIP Lounge Sofa
                  </text>
                </>
              ) : (
                <>
                  {/* U-Shaped Courtyard: Central Open Celebration Space + Rectangular Banquet Wings */}
                  <rect
                    x="306"
                    y="124"
                    width="288"
                    height="196"
                    rx="18"
                    fill="#F4E5E2"
                    fillOpacity="0.55"
                    stroke="#DFC1BB"
                    strokeDasharray="6 5"
                  />
                  <text
                    x="450"
                    y="224"
                    textAnchor="middle"
                    fill="#78342E"
                    fontSize="12"
                    fontWeight="600"
                  >
                    Open Courtyard Space
                  </text>

                  {/* Left Rectangular Banquet Table */}
                  <rect
                    x="166"
                    y="132"
                    width="48"
                    height="210"
                    rx="10"
                    fill="#E9F0E6"
                    stroke="#C6A66A"
                    strokeWidth="1.8"
                  />
                  <text x="190" y="122" textAnchor="middle" fill="#193B2D" fontSize="10" fontWeight="600">
                    West Wing
                  </text>

                  {/* Right Rectangular Banquet Table */}
                  <rect
                    x="686"
                    y="132"
                    width="48"
                    height="210"
                    rx="10"
                    fill="#E9F0E6"
                    stroke="#C6A66A"
                    strokeWidth="1.8"
                  />
                  <text x="710" y="122" textAnchor="middle" fill="#193B2D" fontSize="10" fontWeight="600">
                    East Wing
                  </text>

                  {/* South Connecting Courtyard Table */}
                  <rect
                    x="266"
                    y="346"
                    width="368"
                    height="44"
                    rx="10"
                    fill="#F8EBDD"
                    stroke="#C6A66A"
                    strokeWidth="1.8"
                  />
                </>
              )}

              {/* Entrance */}
              <rect
                x="375"
                y="418"
                width="150"
                height="38"
                rx="10"
                fill="#E2EFE8"
                stroke="#B8D3C3"
              />
              <text
                x="450"
                y="441"
                textAnchor="middle"
                fill="#193B2D"
                fontSize="12"
                fontWeight="600"
              >
                Venue Entrance
              </text>

              {/* Seat Cushions / Chairs */}
              {seatTargets.map((s, idx) => {
                const startAt = 0.2 + idx * 0.02;
                const isApproaching = progress >= startAt && progress < startAt + 0.14;
                const isClaimed = progress >= startAt + 0.14;
                return (
                  <g key={idx}>
                    {isApproaching && (
                      <rect
                        x={s.x - 16}
                        y={s.y - 16}
                        width="32"
                        height="32"
                        rx="10"
                        fill="rgba(198,166,106,0.22)"
                        stroke="#C6A66A"
                        strokeWidth="1.2"
                      />
                    )}
                    <rect
                      x={s.x - 12}
                      y={s.y - 12}
                      width="24"
                      height="24"
                      rx="7"
                      fill={isClaimed ? '#DCE5D9' : '#FFFFFF'}
                      stroke={isClaimed ? '#193B2D' : '#9AA29C'}
                      strokeDasharray={isClaimed ? undefined : '3 2'}
                    />
                  </g>
                );
              })}

              {/* Realistic Illustrated Guest Characters Walking Up the Central Aisle */}
              {DEMO_GUESTS.map((guest, idx) => {
                const startAt = 0.2 + idx * 0.02;
                const travelSpan = 0.14;
                if (progress < 0.15) return null;

                const t = clamp01((progress - startAt) / travelSpan);
                const u = easeInOut(t);
                const target = seatTargets[idx];
                const startX = ENTRANCE.x + ((idx % 5) - 2) * 12;
                const startY = ENTRANCE.y - 6;

                // Walk up the open middle aisle first, then turn toward left/right seat
                const ctrlX = 450;
                const ctrlY = Math.min(startY - 35, target.y + 36);
                const inv = 1 - u;

                const x = inv * inv * startX + 2 * inv * u * ctrlX + u * u * target.x;
                const y = inv * inv * startY + 2 * inv * u * ctrlY + u * u * target.y;
                const isSeated = t >= 1;
                const walkPhase = t * Math.PI * 8;
                const stride = !isSeated && t > 0 ? Math.sin(walkPhase) : 0;
                const bob = !isSeated && t > 0 ? -Math.abs(stride) * 2.6 : 0;

                const idleSway =
                  isSeated && animationsActive ? Math.sin(idlePhase + idx * 1.3) * 1.2 : 0;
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
                    <ellipse
                      cx="0"
                      cy={isSeated ? 9.5 : 13.5}
                      rx={isSeated ? 8.5 : 6.2 - Math.abs(stride) * 1.1}
                      ry="2.3"
                      fill="rgba(16,41,31,0.20)"
                    />
                    {!isSeated ? (
                      <>
                        <rect x="-4" y={3.8 + stride * 1.6} width="2.9" height="8.2" rx="1.4" fill="#353E38" />
                        <ellipse cx="-2.6" cy={12.4 + stride * 1.6} rx="2" ry="1" fill="#232925" />
                        <rect x="1.1" y={3.8 - stride * 1.6} width="2.9" height="8.2" rx="1.4" fill="#353E38" />
                        <ellipse cx="2.5" cy={12.4 - stride * 1.6} rx="2" ry="1" fill="#232925" />
                        <rect x="-1.6" y="-6.6" width="3.2" height="2.8" rx="1.2" fill={app.skin} />
                        <rect x="-5.8" y="-4.8" width="11.6" height="10" rx="3.8" fill={app.outfitPrimary} />
                        {app.hasStole && (
                          <path d="M -3.8 -4.4 L -0.8 4.8" stroke={app.outfitAccent} strokeWidth="2.2" strokeLinecap="round" />
                        )}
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

                    {app.hairStyle === 'bun' && <circle cx="0" cy="-13.4" r="2.6" fill={app.hairColor} />}
                    {app.hairStyle === 'wavy' && (
                      <rect x="-5.4" y="-13" width="10.8" height="8" rx="4.2" fill={app.hairColor} />
                    )}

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
