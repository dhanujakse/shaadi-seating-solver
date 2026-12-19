import React, { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useScroll, useTransform } from 'framer-motion';
import { ArrowRight, Compass } from 'lucide-react';
import { Button } from '../ui';

const LIGHT_MOTES = [
  { left: '14%', top: '72%', size: 8, delay: 0, dur: 6.5 },
  { left: '24%', top: '34%', size: 6, delay: 1.2, dur: 7.4 },
  { left: '38%', top: '80%', size: 7, delay: 2.1, dur: 6.8 },
  { left: '54%', top: '26%', size: 5, delay: 0.8, dur: 8.1 },
  { left: '68%', top: '76%', size: 8, delay: 1.7, dur: 7.0 },
  { left: '80%', top: '38%', size: 6, delay: 2.8, dur: 6.4 },
  { left: '88%', top: '68%', size: 7, delay: 0.5, dur: 7.6 },
];

export default function SceneSixInvitation({
  animationsActive,
}: {
  animationsActive: boolean;
}) {
  const navigate = useNavigate();
  const sectionRef = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: sectionRef,
    offset: ['start end', 'end end'],
  });

  const haloScale = useTransform(scrollYProgress, [0, 1], [0.8, animationsActive ? 1.18 : 1]);
  const ringRotate = useTransform(scrollYProgress, [0, 1], [-18, animationsActive ? 12 : 0]);
  const leftAuraX = useTransform(scrollYProgress, [0, 1], [-40, animationsActive ? 24 : 0]);
  const rightAuraX = useTransform(scrollYProgress, [0, 1], [40, animationsActive ? -24 : 0]);

  return (
    <>
      {/* Final Scene — Living Ambient Motion Background */}
      <section
        id="about"
        ref={sectionRef}
        className="relative overflow-hidden border-t border-[#E4DEC9] bg-gradient-to-b from-[#F8F5ED] via-[#EEF3EA] to-[#DCE5D9]/80 py-28 sm:py-36"
      >
        {/* Multi-Layered Parallax Pastel Auras */}
        <motion.div
          aria-hidden="true"
          style={{ scale: haloScale }}
          className="pointer-events-none absolute top-1/2 left-1/2 h-[520px] w-[520px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F5D69E]/40 blur-3xl"
        />
        <motion.div
          aria-hidden="true"
          style={{ x: leftAuraX }}
          className="pointer-events-none absolute top-1/4 -left-16 h-80 w-80 rounded-full bg-[#F4E5E2]/65 blur-3xl"
        />
        <motion.div
          aria-hidden="true"
          style={{ x: rightAuraX }}
          className="pointer-events-none absolute bottom-8 -right-16 h-80 w-80 rounded-full bg-[#D7E6D4]/75 blur-3xl"
        />

        {/* Rotating Heritage Courtyard Mandala Ring */}
        <motion.svg
          aria-hidden="true"
          viewBox="0 0 600 600"
          style={{ rotate: ringRotate, scale: haloScale }}
          className="pointer-events-none absolute inset-0 m-auto h-[110%] w-auto opacity-30"
        >
          <circle
            cx="300"
            cy="300"
            r="245"
            fill="none"
            stroke="#C6A66A"
            strokeWidth="1.2"
            strokeDasharray="6 10"
          />
          <circle
            cx="300"
            cy="300"
            r="195"
            fill="none"
            stroke="#193B2D"
            strokeOpacity="0.28"
            strokeWidth="1"
          />
          <circle
            cx="300"
            cy="300"
            r="142"
            fill="none"
            stroke="#C6A66A"
            strokeOpacity="0.5"
            strokeWidth="1"
            strokeDasharray="3 6"
          />
        </motion.svg>

        {/* Floating Warm Courtyard Lantern Motes */}
        {animationsActive && (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
            {LIGHT_MOTES.map((m, idx) => (
              <motion.div
                key={idx}
                style={{ left: m.left, top: m.top, width: m.size, height: m.size }}
                animate={{
                  y: [0, -28, 0],
                  opacity: [0.25, 0.78, 0.25],
                  scale: [0.9, 1.25, 0.9],
                }}
                transition={{
                  duration: m.dur,
                  delay: m.delay,
                  repeat: Infinity,
                  ease: 'easeInOut',
                }}
                className="absolute rounded-full bg-[#E6B86A] blur-[1.5px]"
              />
            ))}
          </div>
        )}

        <div className="relative z-10 mx-auto max-w-3xl px-4 text-center sm:px-6">
          <motion.div
            initial={animationsActive ? { opacity: 0, y: 20 } : false}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.65 }}
          >
            <h2 className="font-serif-display text-4xl font-semibold leading-[1.08] text-[#10291F] sm:text-5xl lg:text-6xl">
              Let&apos;s plan every celebration together.
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-[#394A40] sm:text-lg">
              Make room for every guest, every ceremony, and every detail in one calm space.
            </p>
            <div className="mt-9 flex flex-wrap justify-center gap-3">
              <Button size="lg" onClick={() => navigate('/app')}>
                Start Planning
                <ArrowRight className="h-4 w-4" />
              </Button>
              <Button variant="secondary" size="lg" onClick={() => navigate('/app')}>
                <Compass className="h-4 w-4" />
                Open Workspace
              </Button>
            </div>
          </motion.div>
        </div>
      </section>

      {/* Compact, Unobtrusive Footer */}
      <footer className="border-t border-[#CBD8C6] bg-[#193B2D] text-[#F8F5ED]">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-6 px-4 py-7 sm:px-6 lg:px-8">
          <div className="flex items-center gap-4">
            <div className="rounded-xl bg-[#F8F5ED] px-3 py-1.5">
              <img
                src="/assets/logo-transparent.png"
                alt="VivahSthan"
                width={130}
                height={25}
                className="h-6 w-auto object-contain"
              />
            </div>
            <span className="hidden text-xs text-[#DCE5D9] sm:inline">
              Plan every celebration. Arrange every seat. Manage every space.
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-5 text-xs text-[#DCE5D9]">
            <a href="#hero" className="hover:text-white">
              Home
            </a>
            <a href="#features" className="hover:text-white">
              Features
            </a>
            <a href="#seating-demo" className="hover:text-white">
              How It Works
            </a>
            <a href="#about" className="hover:text-white">
              About
            </a>
            <span className="text-[#DCE5D9]/65">&copy; {new Date().getFullYear()} VivahSthan</span>
          </div>
        </div>
      </footer>
    </>
  );
}
