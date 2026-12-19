import React from 'react';
import { useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { Armchair, ArrowRight, Car, LayoutGrid, MailCheck } from 'lucide-react';
import { Button } from '../ui';

const MAIN_CAPABILITIES = [
  {
    title: 'Multi-Event & Shared Venues',
    tag: 'Mehendi · Sangeet · Ceremony',
    icon: LayoutGrid,
    tone: 'border-[#CBD8C6] bg-[#E9F0E6]/70',
  },
  {
    title: 'OR-Tools Seating Solver',
    tag: 'Families · Accessibility · Comfort',
    icon: Armchair,
    tone: 'border-[#D7D0E4] bg-[#ECE8F3]/70',
  },
  {
    title: 'Shared-Venue Parking',
    tag: 'Cars · 2-Wheelers · Buses · Overlap',
    icon: Car,
    tone: 'border-[#E9D5BE] bg-[#F8EBDD]/70',
  },
  {
    title: 'Optional Digital RSVP',
    tag: 'Zero App Install · Manual Friendly',
    icon: MailCheck,
    tone: 'border-[#E5CECA] bg-[#F4E5E2]/70',
  },
];

const SEATING_STYLES = [
  { img: '/assets/seating/ref-5.jpeg', label: 'Pastel Lounge Clusters' },
  { img: '/assets/seating/ref-6.jpeg', label: 'Winter Heated Mixed Lawn' },
  { img: '/assets/seating/ref-2.jpg', label: 'Semi-Circular Lawn Arcs' },
  { img: '/assets/seating/ref-8.jpg', label: 'Two-Block Floral Aisle' },
];

export default function SceneThreeUnfolds({
  animationsActive,
}: {
  animationsActive: boolean;
}) {
  const navigate = useNavigate();

  return (
    <section
      id="features"
      className="relative bg-gradient-to-b from-[#F4EFE3] via-[#F8F5ED] to-[#FBF8F1] py-20 sm:py-24"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
            Everything one celebration needs
          </h2>
          <Button size="sm" variant="secondary" onClick={() => navigate('/app')}>
            Open Seating Studio
            <ArrowRight className="h-3.5 w-3.5" />
          </Button>
        </div>

        {/* Concise Core Pillars — Zero Paragraphs */}
        <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {MAIN_CAPABILITIES.map((cap, idx) => {
            const Icon = cap.icon;
            return (
              <motion.div
                key={cap.title}
                initial={animationsActive ? { opacity: 0, y: 14 } : false}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.4, delay: idx * 0.06 }}
                className={`rounded-2xl border p-5 ${cap.tone}`}
              >
                <Icon className="h-5 w-5 text-[#193B2D]" />
                <h3 className="mt-3 font-serif-display text-2xl font-semibold text-[#10291F]">
                  {cap.title}
                </h3>
                <div className="mt-1.5 text-xs font-medium text-[#4D5A52]">{cap.tag}</div>
              </motion.div>
            );
          })}
        </div>

        {/* 4 Real Venue Seating Styles */}
        <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {SEATING_STYLES.map((s) => (
            <div
              key={s.label}
              className="overflow-hidden rounded-2xl border border-[#DFD9C9] bg-[#FFFFFF]"
            >
              <img
                src={s.img}
                alt={s.label}
                loading="lazy"
                decoding="async"
                className="h-44 w-full object-cover"
              />
              <div className="px-4 py-2.5 text-sm font-medium text-[#10291F]">{s.label}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
