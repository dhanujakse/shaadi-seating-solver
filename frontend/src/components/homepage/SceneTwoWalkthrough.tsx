import React, { useRef } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { Car, Clock, LayoutGrid, Snowflake, Users } from 'lucide-react';
import GuestCharacterSvg from '../GuestCharacterSvg';
import type { DemoGuest as Guest } from '../../types';

const MICRO_GUESTS: Guest[] = [
  {
    guestId: 's2_g1',
    weddingId: 'demo',
    name: 'Guest 1',
    familyGroupName: 'Family',
    category: 'Family',
    ageCategory: 'elderly',
    requiresAccessibleSeat: true,
    comfortPreferences: { preferSheltered: true, preferShortWalk: true, preferNearIndoor: true },
    incompatibleGuestIds: [],
    preferredCompanionIds: [],
    createdAt: '',
  },
  {
    guestId: 's2_g2',
    weddingId: 'demo',
    name: 'Guest 2',
    familyGroupName: 'Family',
    category: 'Family',
    ageCategory: 'adult',
    requiresAccessibleSeat: false,
    comfortPreferences: { preferSheltered: false, preferShortWalk: false, preferNearIndoor: false },
    incompatibleGuestIds: [],
    preferredCompanionIds: [],
    createdAt: '',
  },
  {
    guestId: 's2_g3',
    weddingId: 'demo',
    name: 'Guest 3',
    familyGroupName: 'Friends',
    category: 'Friends',
    ageCategory: 'child',
    requiresAccessibleSeat: false,
    comfortPreferences: { preferSheltered: false, preferShortWalk: false, preferNearIndoor: false },
    incompatibleGuestIds: [],
    preferredCompanionIds: [],
    createdAt: '',
  },
];

export default function SceneTwoWalkthrough({
  animationsActive,
}: {
  animationsActive: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });

  // Multi-speed picture-free parallax planes
  const orbY = useTransform(scrollYProgress, [0, 1], [-60, animationsActive ? 80 : 0]);
  const archScale = useTransform(scrollYProgress, [0, 1], [0.76, animationsActive ? 1.28 : 1]);
  const archRotate = useTransform(scrollYProgress, [0, 1], [-4, animationsActive ? 4 : 0]);
  const pillarLeftX = useTransform(scrollYProgress, [0, 1], [-38, animationsActive ? 20 : 0]);
  const pillarRightX = useTransform(scrollYProgress, [0, 1], [38, animationsActive ? -20 : 0]);
  const titleY = useTransform(scrollYProgress, [0, 1], [36, animationsActive ? -22 : 0]);

  const col1Y = useTransform(scrollYProgress, [0, 1], [75, animationsActive ? -35 : 0]);
  const col2Y = useTransform(scrollYProgress, [0, 1], [135, animationsActive ? -80 : 0]);
  const col3Y = useTransform(scrollYProgress, [0, 1], [195, animationsActive ? -125 : 0]);

  const cardY = [col1Y, col2Y, col3Y];

  return (
    <section
      id="experience"
      ref={ref}
      className="relative flex min-h-[92vh] items-center overflow-hidden bg-gradient-to-b from-[#F8F5ED] via-[#FAF6EC] to-[#F4EFE3] py-24 sm:py-32"
    >
      {/* Plane 1: Ambient Sunlit + Sage Pastel Orbs */}
      <motion.div
        aria-hidden="true"
        style={{ y: orbY }}
        className="pointer-events-none absolute top-1/3 left-1/2 h-[480px] w-[480px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F5D69E]/35 blur-3xl"
      />
      <motion.div
        aria-hidden="true"
        style={{ y: titleY }}
        className="pointer-events-none absolute bottom-12 left-1/4 h-72 w-72 rounded-full bg-[#DCE5D9]/55 blur-3xl"
      />

      {/* Plane 2: Expanding Architectural Arch & Compass Geometry (No Pictures) */}
      <motion.svg
        aria-hidden="true"
        viewBox="0 0 800 520"
        style={{ scale: archScale, rotate: archRotate }}
        className="pointer-events-none absolute inset-0 m-auto h-[94%] w-auto opacity-35"
      >
        <circle
          cx="400"
          cy="255"
          r="210"
          fill="none"
          stroke="#C6A66A"
          strokeOpacity="0.45"
          strokeWidth="1"
          strokeDasharray="4 8"
        />
        <path
          d="M 140 500 V 260 C 140 165, 220 120, 290 105 C 340 94, 375 68, 400 32 C 425 68, 460 94, 510 105 C 580 120, 660 165, 660 260 V 500"
          fill="none"
          stroke="#C6A66A"
          strokeWidth="1.8"
        />
        <path
          d="M 180 500 V 270 C 180 190, 245 150, 305 135 C 350 124, 380 100, 400 68 C 420 100, 450 124, 495 135 C 555 150, 620 190, 620 270 V 500"
          fill="none"
          stroke="#193B2D"
          strokeOpacity="0.3"
          strokeWidth="1.2"
          strokeDasharray="6 6"
        />
      </motion.svg>

      {/* Plane 3: Counter-Drifting Side Colonnade Lines */}
      <motion.div
        aria-hidden="true"
        style={{ x: pillarLeftX }}
        className="pointer-events-none absolute inset-y-16 left-6 hidden w-px bg-gradient-to-b from-transparent via-[#C6A66A]/60 to-transparent lg:block"
      />
      <motion.div
        aria-hidden="true"
        style={{ x: pillarRightX }}
        className="pointer-events-none absolute inset-y-16 right-6 hidden w-px bg-gradient-to-b from-transparent via-[#C6A66A]/60 to-transparent lg:block"
      />

      <div className="relative z-10 mx-auto w-full max-w-6xl px-4 sm:px-6 lg:px-8">
        <motion.div style={{ y: titleY }} className="mx-auto max-w-2xl text-center">
          <h2 className="font-serif-display text-4xl font-semibold leading-[1.08] text-[#10291F] sm:text-5xl lg:text-6xl">
            Behind every celebration is a thoughtful plan.
          </h2>
        </motion.div>

        {/* Three Staggered Parallax Pillars — Pure Scannable Visuals, Zero Paragraphs */}
        <div className="mt-14 grid gap-6 md:grid-cols-3">
          {/* 01 — Every Event */}
          <motion.div
            style={{ y: cardY[0] }}
            className="rounded-3xl border border-[#CBD8C6] bg-[#E9F0E6]/88 p-6 shadow-[0_16px_36px_-18px_rgba(16,41,31,0.16)] backdrop-blur-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-serif-display text-4xl font-semibold text-[#9F7B38]">01</span>
              <Clock className="h-4 w-4 text-[#193B2D]" />
            </div>
            <h3 className="mt-2 font-serif-display text-2xl font-semibold text-[#10291F]">
              Every Event
            </h3>
            <div className="mt-4 space-y-2 text-xs">
              {[
                ['Mehendi', '2:00 PM · Lawn'],
                ['Sangeet', '6:30 PM · Courtyard'],
                ['Ceremony', '10:00 AM · Hall'],
              ].map(([ev, meta]) => (
                <div
                  key={ev}
                  className="flex items-center justify-between rounded-xl bg-[#FFFFFF]/92 px-3 py-2 font-medium text-[#10291F]"
                >
                  <span>{ev}</span>
                  <span className="text-[11px] text-[#5C6860]">{meta}</span>
                </div>
              ))}
            </div>
          </motion.div>

          {/* 02 — Every Guest */}
          <motion.div
            style={{ y: cardY[1] }}
            className="rounded-3xl border border-[#E5CECA] bg-[#F4E5E2]/86 p-6 shadow-[0_16px_36px_-18px_rgba(16,41,31,0.16)] backdrop-blur-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-serif-display text-4xl font-semibold text-[#9F7B38]">02</span>
              <Users className="h-4 w-4 text-[#78342E]" />
            </div>
            <h3 className="mt-2 font-serif-display text-2xl font-semibold text-[#10291F]">
              Every Guest
            </h3>
            <div className="mt-4 flex items-center justify-between rounded-2xl bg-[#FFFFFF]/92 px-3 py-2.5">
              <div className="flex -space-x-2">
                {MICRO_GUESTS.map((g) => (
                  <div
                    key={g.guestId}
                    className="rounded-full border border-[#E5CECA] bg-[#FBF8F1] p-0.5"
                  >
                    <GuestCharacterSvg guest={g} pose="seated" size={34} />
                  </div>
                ))}
              </div>
              <span className="text-[11px] font-semibold text-[#78342E]">Families · Elders · VIP</span>
            </div>
            <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-medium text-[#193B2D]">
              <span className="rounded-full bg-[#FFFFFF]/88 px-2.5 py-1">Grouped Together</span>
              <span className="rounded-full bg-[#FFFFFF]/88 px-2.5 py-1">Optional RSVP</span>
            </div>
          </motion.div>

          {/* 03 — Every Detail */}
          <motion.div
            style={{ y: cardY[2] }}
            className="rounded-3xl border border-[#E9D5BE] bg-[#F8EBDD]/88 p-6 shadow-[0_16px_36px_-18px_rgba(16,41,31,0.16)] backdrop-blur-xs"
          >
            <div className="flex items-center justify-between">
              <span className="font-serif-display text-4xl font-semibold text-[#9F7B38]">03</span>
              <LayoutGrid className="h-4 w-4 text-[#784A1E]" />
            </div>
            <h3 className="mt-2 font-serif-display text-2xl font-semibold text-[#10291F]">
              Every Detail
            </h3>
            <div className="mt-4 grid grid-cols-3 gap-2 text-center text-[11px] font-medium text-[#10291F]">
              <div className="rounded-xl bg-[#FFFFFF]/92 p-2.5">
                <LayoutGrid className="mx-auto mb-1 h-4 w-4 text-[#193B2D]" />
                2D + 3D
              </div>
              <div className="rounded-xl bg-[#FFFFFF]/92 p-2.5">
                <Car className="mx-auto mb-1 h-4 w-4 text-[#784A1E]" />
                Parking
              </div>
              <div className="rounded-xl bg-[#FFFFFF]/92 p-2.5">
                <Snowflake className="mx-auto mb-1 h-4 w-4 text-[#473B66]" />
                Comfort
              </div>
            </div>
            <div className="mt-2.5 rounded-xl bg-[#E9F0E6] px-3 py-1.5 text-center text-[11px] font-semibold text-[#193B2D]">
              0 Hard Conflicts
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
