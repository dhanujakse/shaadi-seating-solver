import React, { useRef, useState } from 'react';
import { motion, useMotionValueEvent, useScroll, useTransform } from 'framer-motion';
import { CheckCircle2 } from 'lucide-react';

const STEPS = [
  {
    num: '01',
    title: 'Create your celebration.',
    caption: 'Set up your events, dates, and venues in under a minute.',
    previewTitle: 'Mehendi · Sangeet · Ceremony',
    previewDetail: 'Independent timelines or shared physical venues.',
    previewImg: '/assets/seating/ref-4.jpeg',
  },
  {
    num: '02',
    title: 'Organize your guests and venue.',
    caption: 'Add families, comfort preferences, and seating clusters.',
    previewTitle: 'Shared Family Directory & 2D Studio',
    previewDetail: 'Two-block rows, round tables, lounges, or custom zones.',
    previewImg: '/assets/seating/ref-8.jpg',
  },
  {
    num: '03',
    title: 'Generate and finalize your plan.',
    caption: 'Optimize constraints, inspect in 3D, and export plans.',
    previewTitle: 'OR-Tools Verified Seating & Parking',
    previewDetail: 'Zero hard conflicts with printable event sheets.',
    previewImg: '/assets/seating/ref-3.jpg',
  },
];

export default function SceneFiveTimeline({
  animationsActive,
}: {
  animationsActive: boolean;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const [activeStep, setActiveStep] = useState(0);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start 70%', 'end 40%'],
  });
  const lineScale = useTransform(scrollYProgress, [0, 1], [0.1, 1]);

  useMotionValueEvent(scrollYProgress, 'change', (v) => {
    if (v < 0.35) setActiveStep(0);
    else if (v < 0.72) setActiveStep(1);
    else setActiveStep(2);
  });

  const current = STEPS[activeStep];

  return (
    <section
      id="how-it-works"
      ref={ref}
      className="relative border-t border-[#E4DEC9] bg-[#F8F5ED] py-24 sm:py-32"
    >
      <div className="mx-auto max-w-6xl px-4 sm:px-6 lg:px-8">
        <div className="max-w-xl">
          <h2 className="font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
            How VivahSthan works
          </h2>
        </div>

        <div className="mt-14 grid items-center gap-12 lg:grid-cols-12">
          <div className="relative pl-8 lg:col-span-6">
            <div className="absolute top-2 bottom-2 left-2.5 w-0.5 bg-[#DFD9C9]" />
            <motion.div
              style={{
                scaleY: animationsActive ? lineScale : 1,
                transformOrigin: 'top',
              }}
              className="absolute top-2 bottom-2 left-2.5 w-0.5 bg-[#193B2D]"
            />

            <div className="space-y-8">
              {STEPS.map((s, idx) => {
                const isActive = idx === activeStep;
                return (
                  <button
                    key={s.num}
                    type="button"
                    onClick={() => setActiveStep(idx)}
                    className={`relative block w-full rounded-2xl border p-5 text-left transition-all cursor-pointer ${
                      isActive
                        ? 'border-[#193B2D] bg-[#FFFFFF] shadow-sm'
                        : 'border-transparent bg-transparent opacity-70 hover:opacity-100'
                    }`}
                  >
                    <span
                      className={`absolute top-6 -left-[29px] flex h-4 w-4 items-center justify-center rounded-full border-2 ${
                        isActive
                          ? 'border-[#193B2D] bg-[#C6A66A]'
                          : 'border-[#B9AE96] bg-[#F8F5ED]'
                      }`}
                    />
                    <div className="flex items-baseline gap-3">
                      <span className="font-serif-display text-2xl font-semibold text-[#9F7B38]">
                        {s.num}
                      </span>
                      <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                        {s.title}
                      </h3>
                    </div>
                    <p className="mt-1.5 text-sm text-[#4D5A52]">{s.caption}</p>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="lg:col-span-6">
            <motion.div
              key={current.num}
              initial={animationsActive ? { opacity: 0, y: 12 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35 }}
              className="overflow-hidden rounded-3xl border border-[#DFD9C9] bg-[#FBF8F1] p-3 shadow-sm"
            >
              <img
                src={current.previewImg}
                alt={current.previewTitle}
                loading="lazy"
                decoding="async"
                className="h-72 w-full rounded-2xl object-cover"
              />
              <div className="flex items-center justify-between px-3 pt-4 pb-2">
                <div>
                  <div className="font-serif-display text-2xl font-semibold text-[#10291F]">
                    {current.previewTitle}
                  </div>
                  <div className="text-xs text-[#5C6860]">{current.previewDetail}</div>
                </div>
                <CheckCircle2 className="h-5 w-5 shrink-0 text-[#193B2D]" />
              </div>
            </motion.div>
          </div>
        </div>
      </div>
    </section>
  );
}

