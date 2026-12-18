import React, { useRef } from 'react';
import { motion, useScroll, useTransform } from 'framer-motion';
import { Accessibility, Car, Check, Cpu, MailCheck, Snowflake } from 'lucide-react';
import GuestCharacterSvg from '../GuestCharacterSvg';
import type { Guest } from '../../types';

const SAMPLE_FAMILY: Guest[] = [
  {
    guestId: 'demo_g1',
    weddingId: 'demo',
    name: 'Raghavan Nair',
    familyGroupName: 'Nair Family',
    category: 'Elderly',
    ageCategory: 'elderly',
    requiresAccessibleSeat: true,
    comfortPreferences: { preferSheltered: true, preferShortWalk: true, preferNearIndoor: true },
    incompatibleGuestIds: [],
    preferredCompanionIds: [],
    createdAt: '',
  },
  {
    guestId: 'demo_g2',
    weddingId: 'demo',
    name: 'Kavita Nair',
    familyGroupName: 'Nair Family',
    category: 'Family',
    ageCategory: 'adult',
    requiresAccessibleSeat: false,
    comfortPreferences: { preferSheltered: false, preferShortWalk: false, preferNearIndoor: false },
    incompatibleGuestIds: [],
    preferredCompanionIds: [],
    createdAt: '',
  },
  {
    guestId: 'demo_g3',
    weddingId: 'demo',
    name: 'Aarav Nair',
    familyGroupName: 'Nair Family',
    category: 'Children',
    ageCategory: 'child',
    requiresAccessibleSeat: false,
    comfortPreferences: { preferSheltered: true, preferShortWalk: false, preferNearIndoor: false },
    incompatibleGuestIds: [],
    preferredCompanionIds: [],
    createdAt: '',
  },
  {
    guestId: 'demo_g4',
    weddingId: 'demo',
    name: 'Farhan Qureshi',
    familyGroupName: 'Close Friends',
    category: 'Friends',
    ageCategory: 'adult',
    requiresAccessibleSeat: false,
    comfortPreferences: { preferSheltered: false, preferShortWalk: false, preferNearIndoor: false },
    incompatibleGuestIds: [],
    preferredCompanionIds: [],
    createdAt: '',
  },
];

export default function SceneThreeUnfolds({
  animationsActive,
}: {
  animationsActive: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start end', 'end start'],
  });

  const layerShiftUp = useTransform(scrollYProgress, [0, 1], [32, animationsActive ? -36 : 0]);
  const layerShiftSide = useTransform(scrollYProgress, [0, 1], [-18, animationsActive ? 22 : 0]);

  return (
    <section
      id="features"
      ref={ref}
      className="relative overflow-hidden bg-gradient-to-b from-[#F4EFE3] via-[#F8F5ED] to-[#FBF8F1] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <motion.div
          initial={animationsActive ? { opacity: 0, y: 20 } : false}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.25 }}
          transition={{ duration: 0.6 }}
          className="max-w-2xl"
        >
          <h2 className="font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
            As the celebration unfolds, every space stays in harmony.
          </h2>
        </motion.div>

        {/* Editorial Band 1: Event Planning + Venue Layout */}
        <div className="mt-14 grid items-center gap-10 lg:grid-cols-12">
          <div className="relative lg:col-span-7">
            <div className="overflow-hidden rounded-3xl border border-[#DFD9C9] bg-[#FFFFFF] shadow-sm">
              <img
                src="/assets/seating/ref-6.jpeg"
                alt="Winter outdoor venue with round tables, lounge seating, and patio heaters"
                loading="lazy"
                decoding="async"
                className="h-72 w-full object-cover sm:h-88"
              />
            </div>

            <motion.div
              style={{ y: layerShiftUp }}
              className="mt-4 overflow-hidden rounded-2xl border border-[#CBD8C6] bg-[#FBF8F1] p-2 shadow-lg sm:absolute sm:-right-4 sm:-bottom-8 sm:mt-0 sm:w-64"
            >
              <img
                src="/assets/seating/ref-5.jpeg"
                alt="Pastel sage and blush lounge area"
                loading="lazy"
                decoding="async"
                className="h-28 w-full rounded-xl object-cover"
              />
              <div className="mt-2 flex items-center justify-between px-1.5 text-[11px] font-medium text-[#193B2D]">
                <span>Same Courtyard · 2 Layouts</span>
                <span className="rounded-full bg-[#E9F0E6] px-2 py-0.5">Mehendi &amp; Sangeet</span>
              </div>
            </motion.div>
          </div>

          <div className="space-y-7 lg:col-span-5 lg:pl-6">
            <div>
              <h3 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                Event planning
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4D5A52]">
                Run multiple ceremonies in separate halls or reuse the same courtyard with
                independent schedules and duplicated layouts.
              </p>
            </div>
            <div className="h-px bg-[#E4DEC9]" />
            <div>
              <h3 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                Venue layout
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4D5A52]">
                Arrange two-block aisles, round tables, lounges, stages, and winter comfort zones
                in an interactive 2D studio with synced 3D view.
              </p>
            </div>
          </div>
        </div>

        {/* Editorial Band 2: Guest Management + Intelligent Seating */}
        <div className="mt-24 grid items-center gap-10 lg:grid-cols-12">
          <div className="space-y-7 lg:col-span-5 lg:order-1">
            <div>
              <h3 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                Guest management
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4D5A52]">
                Organize families, elders, children, and friends in one shared directory without
                requiring guests to download an app.
              </p>
            </div>
            <div className="h-px bg-[#E4DEC9]" />
            <div>
              <h3 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                Intelligent seating
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-[#4D5A52]">
                Deterministic OR-Tools CP-SAT optimization respects accessibility and conflict
                rules while keeping families together.
              </p>
            </div>
          </div>

          <motion.div
            style={{ x: layerShiftSide }}
            className="rounded-3xl border border-[#CBD8C6] bg-[#E9F0E6]/65 p-6 shadow-sm lg:col-span-7 lg:order-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#CBD8C6] pb-4">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#193B2D]">
                <Cpu className="h-4 w-4" />
                <span>Shared Guest Roster &amp; Constraints</span>
              </div>
              <span className="rounded-full bg-[#FFFFFF] px-3 py-1 text-[11px] font-medium text-[#193B2D]">
                0 Hard Violations
              </span>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {SAMPLE_FAMILY.map((g) => (
                <div
                  key={g.guestId}
                  className="flex items-center gap-3 rounded-2xl border border-[#DFD9C9] bg-[#FFFFFF]/90 p-3"
                >
                  <GuestCharacterSvg guest={g} pose="seated" size={40} />
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold text-[#10291F]">{g.name}</div>
                    <div className="text-[11px] text-[#5C6860]">{g.familyGroupName}</div>
                  </div>
                </div>
              ))}
            </div>

            <div className="mt-4 flex flex-wrap gap-2 text-[11px] font-medium">
              <span className="inline-flex items-center gap-1 rounded-full bg-[#ECE8F3] px-3 py-1 text-[#473B66]">
                <Accessibility className="h-3.5 w-3.5" /> Step-Free Seat Matched
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F8EBDD] px-3 py-1 text-[#784A1E]">
                <Snowflake className="h-3.5 w-3.5" /> Heated Pavilion Preferred
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-[#F4E5E2] px-3 py-1 text-[#78342E]">
                <Check className="h-3.5 w-3.5" /> Incompatible Pairs Separated
              </span>
            </div>
          </motion.div>
        </div>

        {/* Editorial Band 3: Parking Coordination + RSVP Management */}
        <div className="mt-20 grid gap-8 lg:grid-cols-12">
          <div className="rounded-3xl border border-[#E9D5BE] bg-[#F8EBDD]/65 p-7 lg:col-span-7">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                Parking coordination
              </h3>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FFFFFF] px-3 py-1 text-xs font-medium text-[#784A1E]">
                <Car className="h-3.5 w-3.5" /> Shared-Venue Overlap Aware
              </span>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-[#4D5A52]">
              Estimate cars, two-wheelers, buses, and accessible bays—automatically aggregating
              demand when overlapping events share a venue.
            </p>
            <div className="mt-5 grid grid-cols-3 gap-3 text-center text-xs tabular-nums">
              <div className="rounded-2xl bg-[#FFFFFF]/90 p-3">
                <div className="font-serif-display text-2xl font-semibold text-[#10291F]">65</div>
                <div className="text-[#5C6860]">Cars Estimated</div>
              </div>
              <div className="rounded-2xl bg-[#FFFFFF]/90 p-3">
                <div className="font-serif-display text-2xl font-semibold text-[#10291F]">25</div>
                <div className="text-[#5C6860]">Two-Wheelers</div>
              </div>
              <div className="rounded-2xl bg-[#FFFFFF]/90 p-3">
                <div className="font-serif-display text-2xl font-semibold text-[#193B2D]">4</div>
                <div className="text-[#5C6860]">Accessible Bays</div>
              </div>
            </div>
          </div>

          <div className="flex flex-col justify-between rounded-3xl border border-[#D7D0E4] bg-[#ECE8F3]/65 p-7 lg:col-span-5">
            <div>
              <div className="flex items-center justify-between">
                <h3 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                  RSVP management
                </h3>
                <MailCheck className="h-5 w-5 text-[#473B66]" />
              </div>
              <p className="mt-2 text-sm leading-relaxed text-[#4D5A52]">
                Enable optional shareable browser RSVP links for selected events while keeping
                manual attendance estimates first-class.
              </p>
            </div>
            <div className="mt-5 rounded-2xl border border-[#D7D0E4] bg-[#FFFFFF]/90 px-4 py-3 text-xs text-[#473B66]">
              Shareable link · Optional vehicle mode · Non-responders remain eligible
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

