import React, { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, useScroll, useTransform } from 'framer-motion';
import { ArrowRight, Sparkles } from 'lucide-react';
import { Button } from '../ui';

const PETALS = [
  { src: '/assets/petal-1.png', left: '14%', delay: '0s', duration: '14.5s', size: 20 },
  { src: '/assets/petal-2.png', left: '38%', delay: '3.1s', duration: '16.5s', size: 17 },
  { src: '/assets/petal-4.png', left: '64%', delay: '1.6s', duration: '15.5s', size: 18 },
  { src: '/assets/petal-5.png', left: '84%', delay: '4.4s', duration: '17s', size: 19 },
];

export default function SceneOneEntrance({
  animationsActive,
  loadingSample,
  onExploreSample,
}: {
  animationsActive: boolean;
  loadingSample: boolean;
  onExploreSample: () => void;
}) {
  const navigate = useNavigate();
  const ref = useRef<HTMLElement | null>(null);
  const { scrollYProgress } = useScroll({
    target: ref,
    offset: ['start start', 'end start'],
  });

  // Pure scale zoom (no vertical gap/seam) + gentle outward garland drift + text exit
  const bgScale = useTransform(scrollYProgress, [0, 1], [1.0, animationsActive ? 1.1 : 1.0]);
  const bgOpacity = useTransform(scrollYProgress, [0.45, 1], [1, animationsActive ? 0.35 : 1]);
  const leftGarlandX = useTransform(scrollYProgress, [0, 1], [0, animationsActive ? -24 : 0]);
  const rightGarlandX = useTransform(scrollYProgress, [0, 1], [0, animationsActive ? 24 : 0]);
  const textY = useTransform(scrollYProgress, [0, 0.8], [0, animationsActive ? -48 : 0]);
  const textOpacity = useTransform(scrollYProgress, [0, 0.7], [1, animationsActive ? 0.15 : 1]);

  return (
    <section
      id="hero"
      ref={ref}
      className="relative isolate flex min-h-[100svh] items-center overflow-hidden bg-[#F8F5ED] pt-16"
    >
      {/* Layer 1: Wedding Entrance Architecture (Edge-to-edge zoom with zero vertical offset seam) */}
      <motion.img
        src="/assets/hero-courtyard.png"
        alt="Sunlit Indian wedding courtyard entrance"
        width={1672}
        height={940}
        style={{ scale: bgScale, opacity: bgOpacity }}
        className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center will-change-transform"
      />

      {/* Soft Left Readability Veil */}
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            'linear-gradient(96deg, rgba(248,245,237,0.95) 0%, rgba(248,245,237,0.84) 35%, rgba(248,245,237,0.16) 66%, rgba(248,245,237,0.02) 100%)',
        }}
      />
      {/* Seamless Tall Bottom Dissolve Into Scene 2 (#F8F5ED) — Zero Hard Line */}
      <div
        className="pointer-events-none absolute inset-x-0 bottom-0 h-56"
        style={{
          background:
            'linear-gradient(to top, #F8F5ED 0%, rgba(248,245,237,0.9) 28%, rgba(248,245,237,0.45) 62%, rgba(248,245,237,0) 100%)',
        }}
      />

      {/* Layer 2: Hanging Marigold Garlands Framing Both Edges Without Overlap */}
      <motion.div
        style={{ x: leftGarlandX }}
        className="pointer-events-none absolute -top-2 left-2 hidden xl:block 2xl:left-5"
      >
        <motion.img
          src="/assets/marigold-garland.png"
          alt=""
          aria-hidden="true"
          width={174}
          height={1491}
          animate={animationsActive ? { rotate: [-1.4, 1.4, -1.4] } : { rotate: 0 }}
          transition={{ duration: 6.4, repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: 'top center' }}
          className="w-14 opacity-95 drop-shadow-md 2xl:w-16"
        />
      </motion.div>

      <motion.div
        style={{ x: rightGarlandX }}
        className="pointer-events-none absolute -top-2 right-12 hidden sm:block lg:right-16 xl:right-20"
      >
        <motion.img
          src="/assets/marigold-garland.png"
          alt=""
          aria-hidden="true"
          width={174}
          height={1491}
          animate={animationsActive ? { rotate: [1.4, -1.4, 1.4] } : { rotate: 0 }}
          transition={{ duration: 6.8, repeat: Infinity, ease: 'easeInOut' }}
          style={{ transformOrigin: 'top center' }}
          className="w-14 opacity-95 drop-shadow-md lg:w-16"
        />
      </motion.div>

      {/* Layer 3: Subtle Drifting Petals */}
      {animationsActive && (
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          {PETALS.map((petal, idx) => (
            <img
              key={idx}
              src={petal.src}
              alt=""
              style={{
                left: petal.left,
                width: `${petal.size}px`,
                animationDelay: petal.delay,
                animationDuration: petal.duration,
              }}
              className={`animate-petal absolute -top-10 h-auto object-contain opacity-0 ${
                idx > 1 ? 'hidden sm:block' : ''
              }`}
            />
          ))}
        </div>
      )}

      {/* Layer 4: Entrance Typography & CTAs */}
      <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 xl:pl-20 2xl:pl-28">
        <motion.div style={{ y: textY, opacity: textOpacity }} className="max-w-xl">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#CBD8C6] bg-[#E9F0E6]/95 px-3.5 py-1.5 text-xs font-semibold text-[#193B2D] shadow-xs">
            <Sparkles className="h-3.5 w-3.5 text-[#9F7B38]" />
            2D &amp; 3D Multi-Event Wedding Planning Studio
          </div>

          <h1 className="font-serif-display text-5xl font-semibold leading-[1.04] text-[#10291F] sm:text-6xl lg:text-[4.5rem]">
            Every seat has a story.
          </h1>
          <p className="mt-3 font-serif-display text-2xl font-medium italic text-[#193B2D] sm:text-3xl">
            Every celebration deserves a beautiful plan.
          </p>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-[#36463D] sm:text-lg">
            Bring your guests, celebrations, venues and seating together in one thoughtful
            experience.
          </p>

          <div className="mt-8 flex flex-wrap items-center gap-3.5">
            <Button size="lg" onClick={() => navigate('/app')}>
              Begin Your Celebration
              <ArrowRight className="h-4 w-4" />
            </Button>
            <a
              href="#experience"
              className="inline-flex items-center gap-2 rounded-xl border border-[#DFD9C9] bg-[#FBF8F1]/95 px-6 py-3.5 text-base font-medium text-[#193B2D] shadow-xs transition hover:bg-[#E9F0E6]"
            >
              Discover VivahSthan
            </a>
          </div>

          <button
            type="button"
            onClick={onExploreSample}
            disabled={loadingSample}
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-[#193B2D] underline decoration-[#C6A66A] underline-offset-4 hover:text-[#10291F] cursor-pointer"
          >
            {loadingSample ? 'Opening Studio...' : 'Or preview the live sample workspace'}
          </button>
        </motion.div>
      </div>
    </section>
  );
}

