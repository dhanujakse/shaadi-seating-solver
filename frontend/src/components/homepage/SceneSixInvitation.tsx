import React from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowRight } from 'lucide-react';
import { Button } from '../ui';

export default function SceneSixInvitation({
  animationsActive,
  onOpenSignIn,
}: {
  animationsActive: boolean;
  onOpenSignIn: () => void;
}) {
  const navigate = useNavigate();

  return (
    <>
      {/* Final Scene — The Invitation (Clean, Seamless Pastel Warmth) */}
      <section className="relative overflow-hidden border-t border-[#E4DEC9] bg-gradient-to-b from-[#F8F5ED] via-[#E9F0E6]/70 to-[#DCE5D9]/55 py-28 sm:py-36">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 left-1/2 h-96 w-96 -translate-x-1/2 -translate-y-1/2 rounded-full bg-[#F5D69E]/35 blur-3xl"
        />

        <div className="relative z-10 mx-auto max-w-3xl px-4 text-center sm:px-6">
          <motion.div
            initial={animationsActive ? { opacity: 0, y: 20 } : false}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.3 }}
            transition={{ duration: 0.65 }}
          >
            <h2 className="font-serif-display text-4xl font-semibold leading-[1.08] text-[#10291F] sm:text-5xl lg:text-6xl">
              Let&apos;s make room for every celebration.
            </h2>
            <p className="mx-auto mt-5 max-w-xl text-base leading-relaxed text-[#394A40] sm:text-lg">
              Your celebration deserves a plan as thoughtful as the moments it brings together.
            </p>
            <div className="mt-9 flex justify-center">
              <Button size="lg" onClick={() => navigate('/app')}>
                Start Planning
                <ArrowRight className="h-4 w-4" />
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
            <a href="#experience" className="hover:text-white">
              Experience
            </a>
            <a href="#features" className="hover:text-white">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white">
              How It Works
            </a>
            <button onClick={onOpenSignIn} className="hover:text-white cursor-pointer">
              Sign In
            </button>
            <Link to="/app" className="font-semibold text-[#C6A66A] hover:text-white">
              Open Studio
            </Link>
            <span className="text-[#DCE5D9]/65">&copy; {new Date().getFullYear()} VivahSthan</span>
          </div>
        </div>
      </footer>
    </>
  );
}

