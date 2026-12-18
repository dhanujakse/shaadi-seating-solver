import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MotionConfig, motion, useScroll, useTransform } from 'framer-motion';
import {
  ArrowRight,
  Calendar,
  Car,
  CheckCircle2,
  Compass,
  Cpu,
  LayoutGrid,
  MailCheck,
  Menu,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from 'lucide-react';
import { Button, Modal, Input } from '../components/ui';
import { api } from '../api';
import { useMotionPreference } from '../hooks/useMotionPreference';
import type { Wedding } from '../types';

const PETALS = [
  { src: '/assets/petal-1.png', left: '12%', delay: '0s', duration: '15s', size: 20 },
  { src: '/assets/petal-2.png', left: '34%', delay: '3.5s', duration: '17s', size: 17 },
  { src: '/assets/petal-4.png', left: '62%', delay: '1.8s', duration: '16s', size: 18 },
  { src: '/assets/petal-5.png', left: '84%', delay: '4.8s', duration: '15.5s', size: 19 },
];

const EXPERIENCE_CARDS = [
  {
    title: 'Event Planning',
    desc: 'Organize Mehendi, Sangeet, Ceremony, Reception, or any custom celebration with independent timelines and layouts.',
    icon: Calendar,
    bg: 'bg-[#E9F0E6] border-[#CBD8C6]',
  },
  {
    title: 'Guest Management',
    desc: 'Maintain one shared guest directory across families, elders, friends, and children without requiring guests to install an app.',
    icon: Users,
    bg: 'bg-[#F4E5E2] border-[#E5CECA]',
  },
  {
    title: 'Venue Layout',
    desc: 'Design in an interactive 2D studio and inspect in synced 3D across community halls, lawns, and heritage courtyards.',
    icon: LayoutGrid,
    bg: 'bg-[#F8EBDD] border-[#E9D5BE]',
  },
  {
    title: 'Intelligent Seating',
    desc: 'Google OR-Tools CP-SAT balances hard accessibility and separation rules with family-together preferences.',
    icon: Cpu,
    bg: 'bg-[#ECE8F3] border-[#D7D0E4]',
  },
  {
    title: 'Parking Coordination',
    desc: 'Model cars, two-wheelers, buses, valet, and accessible bays—including overlapping time slots on shared venues.',
    icon: Car,
    bg: 'bg-[#E2EFE8] border-[#C5DDD0]',
  },
  {
    title: 'RSVP Management',
    desc: 'Optional shareable RSVP links for selected events alongside manual attendance estimates for traditional invitations.',
    icon: MailCheck,
    bg: 'bg-[#FBF8F1] border-[#DFD9C9]',
  },
];

export default function HomePage() {
  const navigate = useNavigate();
  const heroRef = useRef<HTMLElement | null>(null);
  const { decorativeEnabled, animationsActive, toggleDecorative } = useMotionPreference();
  const { scrollYProgress } = useScroll({
    target: heroRef,
    offset: ['start start', 'end start'],
  });
  const bgParallaxY = useTransform(scrollYProgress, [0, 1], [0, animationsActive ? 64 : 0]);
  const fgParallaxY = useTransform(scrollYProgress, [0, 1], [0, animationsActive ? -36 : 0]);

  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [signInOpen, setSignInOpen] = useState(false);
  const [organizerEmail, setOrganizerEmail] = useState('');
  const [weddings, setWeddings] = useState<Wedding[]>([]);
  const [loadingSample, setLoadingSample] = useState(false);

  useEffect(() => {
    api.listWeddings().then(setWeddings).catch(() => {});
  }, []);

  const handleOpenSample = async () => {
    setLoadingSample(true);
    try {
      const existing = await api.listWeddings();
      if (existing.length > 0) {
        navigate(`/app/weddings/${existing[0].weddingId}/overview`);
        return;
      }
      const created = await api.seedSampleWedding();
      navigate(`/app/weddings/${created.weddingId}/overview`);
    } catch {
      navigate('/app');
    } finally {
      setLoadingSample(false);
    }
  };

  return (
    <MotionConfig reducedMotion={decorativeEnabled ? 'user' : 'always'}>
      <div className="min-h-screen bg-[#F8F5ED] text-[#10291F] overflow-x-hidden">
        {/* Top Navigation */}
        <header className="sticky top-0 z-40 border-b border-[#DFD9C9]/80 bg-[#F8F5ED]/92 backdrop-blur-md">
          <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
            <Link to="/" className="flex items-center gap-3">
              <img
                src="/assets/logo-transparent.png"
                alt="VivahSthan"
                className="h-9 w-auto object-contain sm:h-10"
              />
            </Link>

            <nav className="hidden items-center gap-7 text-sm font-medium text-[#193B2D] md:flex">
              <a href="#hero" className="hover:text-[#9F7B38] transition-colors">
                Home
              </a>
              <a href="#features" className="hover:text-[#9F7B38] transition-colors">
                Features
              </a>
              <a href="#how-it-works" className="hover:text-[#9F7B38] transition-colors">
                How It Works
              </a>
              <a href="#about" className="hover:text-[#9F7B38] transition-colors">
                About
              </a>
            </nav>

            <div className="hidden items-center gap-2.5 md:flex">
              <button
                type="button"
                onClick={toggleDecorative}
                className="rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-2.5 py-1.5 text-[11px] font-medium text-[#4D5A52] hover:bg-[#E9F0E6] cursor-pointer"
                title="Toggle decorative motion"
              >
                Motion: {decorativeEnabled ? 'On' : 'Reduced'}
              </button>
              <Button variant="ghost" size="sm" onClick={() => setSignInOpen(true)}>
                Sign In
              </Button>
              <Button size="sm" onClick={() => navigate('/app')}>
                Start Planning
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>

            <button
              className="rounded-xl p-2 text-[#193B2D] hover:bg-[#E9F0E6] md:hidden cursor-pointer"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle navigation menu"
            >
              {mobileMenuOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
            </button>
          </div>

          {mobileMenuOpen && (
            <div className="border-t border-[#DFD9C9] bg-[#FBF8F1] px-4 py-4 md:hidden">
              <div className="flex flex-col gap-3 text-sm font-medium">
                <a href="#hero" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Home
                </a>
                <a href="#features" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  Features
                </a>
                <a href="#how-it-works" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  How It Works
                </a>
                <a href="#about" onClick={() => setMobileMenuOpen(false)} className="py-1.5">
                  About
                </a>
                <button
                  type="button"
                  onClick={toggleDecorative}
                  className="w-fit rounded-lg border border-[#DFD9C9] px-3 py-1 text-xs text-[#4D5A52]"
                >
                  Motion: {decorativeEnabled ? 'On' : 'Reduced'}
                </button>
                <div className="mt-2 flex gap-2">
                  <Button
                    variant="secondary"
                    className="flex-1"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setSignInOpen(true);
                    }}
                  >
                    Sign In
                  </Button>
                  <Button className="flex-1" onClick={() => navigate('/app')}>
                    Start Planning
                  </Button>
                </div>
              </div>
            </div>
          )}
        </header>

        {/* Hero Section — Layered Parallax, Non-Overlapping Perimeter Garlands & Gentle Petals */}
        <section
          id="hero"
          ref={heroRef}
          className="relative isolate flex min-h-[600px] lg:min-h-[680px] items-center overflow-hidden bg-[#EFE7D6]"
        >
          {/* Layer 1: Background Courtyard Architecture (Slow Parallax) */}
          <motion.img
            src="/assets/hero-courtyard.png"
            alt="Decorated Indian wedding courtyard entrance"
            style={{ y: bgParallaxY, scale: 1.05 }}
            className="pointer-events-none absolute inset-0 h-full w-full object-cover object-center"
          />

          {/* Readability Scrim on Left, Keeping Archway Crisp on Right */}
          <div
            className="pointer-events-none absolute inset-0"
            style={{
              background:
                'linear-gradient(94deg, rgba(248,245,237,0.95) 0%, rgba(248,245,237,0.86) 38%, rgba(248,245,237,0.20) 68%, rgba(248,245,237,0.04) 100%)',
            }}
          />
          <div
            className="pointer-events-none absolute inset-x-0 bottom-0 h-24"
            style={{
              background: 'linear-gradient(to top, #F8F5ED 0%, rgba(248,245,237,0) 100%)',
            }}
          />

          {/* Layer 2: Non-Overlapping Left Edge Hanging Garland (2xl+ only, clear of text & archway) */}
          <motion.img
            src="/assets/marigold-garland.png"
            alt=""
            aria-hidden="true"
            animate={animationsActive ? { rotate: [-1.4, 1.4, -1.4] } : { rotate: 0 }}
            transition={{ duration: 6.5, repeat: Infinity, ease: 'easeInOut' }}
            style={{ transformOrigin: 'top center' }}
            className="pointer-events-none absolute -top-2 left-3 hidden w-14 opacity-90 drop-shadow-md 2xl:block"
          />

          {/* Layer 3: Subtle Warm Glow over Courtyard Diyas/Lanterns */}
          {animationsActive && (
            <motion.div
              aria-hidden="true"
              animate={{ opacity: [0.22, 0.42, 0.22], scale: [0.97, 1.05, 0.97] }}
              transition={{ duration: 3.8, repeat: Infinity, ease: 'easeInOut' }}
              className="pointer-events-none absolute top-[28%] right-[36%] hidden h-28 w-28 rounded-full bg-[#F5BA5B]/35 blur-2xl lg:block"
            />
          )}

          {/* Layer 4: Subtle Floating Marigold Petals */}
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

          {/* Layer 5: Gentle Bottom-Left Floral Accent at Different Parallax Speed (far outside text & right archway) */}
          <motion.img
            src="/assets/floral-cluster.png"
            alt=""
            aria-hidden="true"
            style={{ y: fgParallaxY }}
            className="pointer-events-none absolute -bottom-4 left-0 hidden w-36 object-contain opacity-90 drop-shadow-md 2xl:block"
          />

          {/* Hero Copy with Staggered Motion Entrance */}
          <div className="relative z-10 mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 lg:px-8 2xl:pl-20">
            <motion.div
              initial={animationsActive ? { opacity: 0, y: 18 } : false}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="max-w-xl"
            >
              <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-[#CBD8C6] bg-[#E9F0E6]/95 px-3.5 py-1.5 text-xs font-semibold text-[#193B2D] shadow-xs">
                <Sparkles className="h-3.5 w-3.5 text-[#9F7B38]" />
                2D &amp; 3D Multi-Event Wedding Planning Studio
              </div>

              <h1 className="font-serif-display text-5xl font-semibold leading-[1.06] text-[#10291F] sm:text-6xl lg:text-[4.25rem]">
                Every seat has a story.
              </h1>
              <p className="mt-3 font-serif-display text-2xl font-medium italic text-[#193B2D] sm:text-3xl">
                Every celebration deserves a beautiful plan.
              </p>
              <p className="mt-5 max-w-lg text-base leading-relaxed text-[#36463D] sm:text-lg">
                Bring your wedding celebrations, guests, venues, and seating arrangements together
                in one thoughtfully designed space.
              </p>

              <div className="mt-8 flex flex-wrap items-center gap-3.5">
                <Button size="lg" onClick={() => navigate('/app')}>
                  Start Planning
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <a
                  href="#how-it-works"
                  className="inline-flex items-center gap-2 rounded-xl border border-[#DFD9C9] bg-[#FBF8F1]/95 px-6 py-3.5 text-base font-medium text-[#193B2D] shadow-xs transition hover:bg-[#E9F0E6]"
                >
                  Explore How It Works
                </a>
                <button
                  onClick={handleOpenSample}
                  disabled={loadingSample}
                  className="inline-flex items-center gap-1.5 rounded-xl px-3 py-3 text-sm font-medium text-[#193B2D] underline decoration-[#C6A66A] underline-offset-4 hover:text-[#10291F] cursor-pointer"
                >
                  {loadingSample ? 'Opening Studio...' : 'Explore Live Sample Workspace'}
                </button>
              </div>
            </motion.div>
          </div>
        </section>

        {/* Section A — The Experience */}
        <motion.section
          initial={animationsActive ? { opacity: 0, y: 24 } : false}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8"
        >
          <div className="mx-auto max-w-3xl text-center">
            <h2 className="font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
              A beautiful celebration begins with a thoughtful plan.
            </h2>
            <p className="mt-4 text-base leading-relaxed text-[#4D5A52] sm:text-lg">
              VivahSthan unifies multi-event schedules, family guest directories, physical venue
              layouts, winter-comfort zones, and deterministic seating optimization for celebrations
              of every tradition and budget.
            </p>
          </div>

          <div className="mt-12 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {EXPERIENCE_CARDS.map((card, i) => {
              const Icon = card.icon;
              return (
                <motion.div
                  key={card.title}
                  initial={animationsActive ? { opacity: 0, y: 16 } : false}
                  whileInView={{ opacity: 1, y: 0 }}
                  viewport={{ once: true, amount: 0.2 }}
                  transition={{ duration: 0.45, delay: i * 0.05 }}
                  className={`rounded-2xl border p-6 transition-transform duration-200 hover:-translate-y-0.5 ${card.bg}`}
                >
                  <div className="mb-4 inline-flex h-11 w-11 items-center justify-center rounded-xl bg-[#FFFFFF]/85 text-[#193B2D] shadow-xs">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                    {card.title}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#3E4C44]">{card.desc}</p>
                </motion.div>
              );
            })}
          </div>
        </motion.section>

        {/* Section B — How It Works (Product-Focused Step Cards) */}
        <motion.section
          id="how-it-works"
          initial={animationsActive ? { opacity: 0, y: 24 } : false}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.15 }}
          transition={{ duration: 0.6 }}
          className="border-y border-[#E4DEC9] bg-[#FBF8F1] py-20"
        >
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
                How VivahSthan Works
              </h2>
              <p className="mt-3 text-base text-[#4D5A52]">
                Move from ceremony ideas to an animated 2D + 3D seating and parking plan in three clear steps.
              </p>
            </div>

            <div className="mt-14 grid gap-6 md:grid-cols-3">
              {/* Step 1 */}
              <div className="flex flex-col rounded-2xl border border-[#CBD8C6] bg-[#E9F0E6]/75 p-6">
                <div className="mb-5 rounded-xl border border-[#CBD8C6] bg-[#FFFFFF]/85 p-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#193B2D]">
                    <span>Celebration Events</span>
                    <Calendar className="h-4 w-4" />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="rounded-full bg-[#F4E5E2] px-2.5 py-1 text-[11px] font-medium text-[#78342E]">
                      Mehendi · Lawn
                    </span>
                    <span className="rounded-full bg-[#F8EBDD] px-2.5 py-1 text-[11px] font-medium text-[#784A1E]">
                      Sangeet · Lawn
                    </span>
                    <span className="rounded-full bg-[#ECE8F3] px-2.5 py-1 text-[11px] font-medium text-[#473B66]">
                      Ceremony · Hall
                    </span>
                  </div>
                </div>
                <div className="mb-2 inline-flex w-fit items-center rounded-full bg-[#193B2D] px-3 py-1 text-xs font-semibold text-[#FFFFFF]">
                  Step 1
                </div>
                <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                  Create Your Celebration
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#3E4C44]">
                  Set up your wedding project, add custom or traditional events, and configure halls,
                  community venues, or outdoor lawns.
                </p>
              </div>

              {/* Step 2 */}
              <div className="flex flex-col rounded-2xl border border-[#E9D5BE] bg-[#F8EBDD]/75 p-6">
                <div className="mb-5 rounded-xl border border-[#E9D5BE] bg-[#FFFFFF]/85 p-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#784A1E]">
                    <span>Guests &amp; Seating Studio</span>
                    <Users className="h-4 w-4" />
                  </div>
                  <div className="mt-3 space-y-1.5 text-[11px]">
                    <div className="flex items-center justify-between rounded-lg bg-[#FBF8F1] px-2.5 py-1.5">
                      <span className="font-medium text-[#10291F]">Family Groups</span>
                      <span className="text-[#193B2D]">Keep Together</span>
                    </div>
                    <div className="flex items-center justify-between rounded-lg bg-[#FBF8F1] px-2.5 py-1.5">
                      <span className="font-medium text-[#10291F]">Accessibility &amp; Comfort</span>
                      <span className="text-[#473B66]">Verified Bays</span>
                    </div>
                  </div>
                </div>
                <div className="mb-2 inline-flex w-fit items-center rounded-full bg-[#193B2D] px-3 py-1 text-xs font-semibold text-[#FFFFFF]">
                  Step 2
                </div>
                <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                  Organize Your Guests and Venue
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#3E4C44]">
                  Add individuals, couples, or whole families manually, pick a seating layout
                  template, and arrange tables, stages, and comfort zones in 2D.
                </p>
              </div>

              {/* Step 3 */}
              <div className="flex flex-col rounded-2xl border border-[#E5CECA] bg-[#F4E5E2]/70 p-6">
                <div className="mb-5 rounded-xl border border-[#E5CECA] bg-[#FFFFFF]/85 p-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-[#78342E]">
                    <span>Animated Seating &amp; 3D</span>
                    <ShieldCheck className="h-4 w-4" />
                  </div>
                  <div className="mt-3 flex items-center justify-between rounded-lg bg-[#E9F0E6] px-3 py-2 text-[11px] font-medium text-[#193B2D]">
                    <span>Live Guest Seating · 3D Synced</span>
                    <span>Export PDF</span>
                  </div>
                </div>
                <div className="mb-2 inline-flex w-fit items-center rounded-full bg-[#193B2D] px-3 py-1 text-xs font-semibold text-[#FFFFFF]">
                  Step 3
                </div>
                <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                  Build Your Perfect Plan
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-[#3E4C44]">
                  Generate seating, watch guest characters walk to their assigned seats, inspect in
                  3D, check parking capacity, and export event plans.
                </p>
              </div>
            </div>
          </div>
        </motion.section>

        {/* Section C — Feature Showcase & Seating Styles */}
        <motion.section
          id="features"
          initial={animationsActive ? { opacity: 0, y: 24 } : false}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.1 }}
          transition={{ duration: 0.6 }}
          className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8"
        >
          <div className="mx-auto max-w-2xl text-center">
            <h2 className="font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
              Designed for real celebrations
            </h2>
            <p className="mt-3 text-base text-[#4D5A52]">
              Every module connects directly to real venue layouts, guest constraints, and parking capacities.
            </p>
          </div>

          <div className="mt-14 space-y-10">
            <div className="grid items-center gap-8 rounded-3xl border border-[#CBD8C6] bg-[#E9F0E6]/65 p-6 sm:p-10 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <h3 className="font-serif-display text-3xl font-semibold text-[#10291F] sm:text-4xl">
                  Multiple wedding events, one unified workspace
                </h3>
                <p className="mt-3 text-base leading-relaxed text-[#3E4C44]">
                  Whether two celebrations share the same garden on different evenings or span separate
                  halls, duplicate layouts in one click and customize every seating zone independently.
                </p>
                <ul className="mt-5 space-y-2 text-sm text-[#193B2D]">
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Custom cultural and regional event names</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Shared physical venues with time-slot awareness</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Instant layout duplication without starting over</li>
                </ul>
              </div>
              <div className="overflow-hidden rounded-2xl border border-[#CBD8C6] bg-[#FFFFFF] lg:col-span-5">
                <img
                  src="/assets/seating/ref-6.jpeg"
                  alt="Winter outdoor mixed seating with patio heaters and lounge sofas"
                  className="h-64 w-full object-cover"
                />
              </div>
            </div>

            <div className="grid items-center gap-8 rounded-3xl border border-[#E5CECA] bg-[#F4E5E2]/60 p-6 sm:p-10 lg:grid-cols-12">
              <div className="lg:col-span-7 lg:order-2">
                <h3 className="font-serif-display text-3xl font-semibold text-[#10291F] sm:text-4xl">
                  Animated 2D studio with synced 3D preview
                </h3>
                <p className="mt-3 text-base leading-relaxed text-[#3E4C44]">
                  Watch illustrated guest characters walk smoothly from the entrance to their
                  optimized seats, transition into seated poses, and move between tables when you
                  make manual adjustments.
                </p>
                <ul className="mt-5 space-y-2 text-sm text-[#193B2D]">
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Drag-and-drop guests directly onto seats and tables</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Winter comfort zones: indoor, covered, heated, or exposed</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Full undo, redo, and recoverable layout versions</li>
                </ul>
              </div>
              <div className="overflow-hidden rounded-2xl border border-[#E5CECA] bg-[#FFFFFF] lg:col-span-5 lg:order-1">
                <img
                  src="/assets/seating/ref-5.jpeg"
                  alt="Pastel sage and blush U-shaped courtyard lounge seating"
                  className="h-64 w-full object-cover"
                />
              </div>
            </div>

            <div className="grid items-center gap-8 rounded-3xl border border-[#D7D0E4] bg-[#ECE8F3]/60 p-6 sm:p-10 lg:grid-cols-12">
              <div className="lg:col-span-7">
                <h3 className="font-serif-display text-3xl font-semibold text-[#10291F] sm:text-4xl">
                  Verifiable seating optimization &amp; parking plans
                </h3>
                <p className="mt-3 text-base leading-relaxed text-[#3E4C44]">
                  See every stage of the constraint solver, accommodate late guests with minimum
                  disruption, check shared-venue parking overlap, and export event-specific final
                  seating reports.
                </p>
                <ul className="mt-5 space-y-2 text-sm text-[#193B2D]">
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Google OR-Tools CP-SAT deterministic solver</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Minimum-disruption reallocation for late additions</li>
                  <li className="flex items-center gap-2"><CheckCircle2 className="h-4 w-4" /> Printable event plans with guest lookup and warnings</li>
                </ul>
              </div>
              <div className="overflow-hidden rounded-2xl border border-[#D7D0E4] bg-[#FFFFFF] lg:col-span-5">
                <img
                  src="/assets/seating/ref-3.jpg"
                  alt="Mixed round, long, and curved wedding seating layout"
                  className="h-64 w-full object-cover"
                />
              </div>
            </div>
          </div>

          <div className="mt-14 rounded-3xl border border-[#DFD9C9] bg-[#FBF8F1] p-6 sm:p-10">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h3 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                  Seating styles for every celebration
                </h3>
                <p className="mt-1 text-sm text-[#4D5A52]">
                  Switch between lounge clusters, winter heated lawns, curved arcs, and traditional aisle blocks across events.
                </p>
              </div>
              <Button size="sm" variant="secondary" onClick={() => navigate('/app')}>
                Open Seating Studio
                <ArrowRight className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {[
                { img: '/assets/seating/ref-4.jpeg', label: 'Pastel Round Tables' },
                { img: '/assets/seating/ref-7.jpeg', label: 'Peach Courtyard U-Shape' },
                { img: '/assets/seating/ref-2.jpg', label: 'Semi-Circular Lawn Arcs' },
                { img: '/assets/seating/ref-8.jpg', label: 'Two-Block Floral Aisle' },
              ].map((s) => (
                <div
                  key={s.label}
                  className="overflow-hidden rounded-2xl border border-[#E4DEC9] bg-[#FFFFFF]"
                >
                  <img src={s.img} alt={s.label} className="h-44 w-full object-cover" />
                  <div className="px-3.5 py-2.5 text-sm font-medium text-[#10291F]">{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </motion.section>

        {/* Section D — Final CTA */}
        <motion.section
          id="about"
          initial={animationsActive ? { opacity: 0, y: 20 } : false}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.2 }}
          transition={{ duration: 0.55 }}
          className="border-t border-[#E4DEC9] bg-[#E9F0E6]/65 py-20"
        >
          <div className="mx-auto max-w-5xl px-4 sm:px-6 lg:px-8">
            <div className="rounded-3xl border border-[#CBD8C6] bg-[#FBF8F1] px-6 py-14 text-center shadow-sm sm:px-12">
              <h2 className="font-serif-display text-4xl font-semibold text-[#10291F] sm:text-5xl">
                Let&apos;s make room for every celebration.
              </h2>
              <p className="mx-auto mt-4 max-w-xl text-base text-[#4D5A52]">
                Built for families and wedding planners across every community, venue scale, and
                winter season arrangement.
              </p>
              <div className="mt-8 flex flex-wrap justify-center gap-3">
                <Button size="lg" onClick={() => navigate('/app')}>
                  Start Planning
                  <ArrowRight className="h-4 w-4" />
                </Button>
                <Button variant="secondary" size="lg" onClick={handleOpenSample}>
                  <Compass className="h-4 w-4" />
                  Try Sample Celebration
                </Button>
              </div>
            </div>
          </div>
        </motion.section>

        {/* Footer */}
        <footer className="border-t border-[#DFD9C9] bg-[#193B2D] text-[#F8F5ED]">
          <div className="mx-auto grid max-w-7xl gap-10 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
            <div className="md:col-span-2">
              <div className="inline-block rounded-xl bg-[#F8F5ED] px-3.5 py-2">
                <img
                  src="/assets/logo-transparent.png"
                  alt="VivahSthan"
                  className="h-8 w-auto object-contain"
                />
              </div>
              <p className="mt-4 max-w-md text-sm leading-relaxed text-[#DCE5D9]">
                VivahSthan (Shaadi Seating Solver) is a multi-event wedding venue, seating
                optimization, and parking coordination studio.
              </p>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#C6A66A]">
                Navigation
              </h4>
              <ul className="mt-3 space-y-2 text-sm text-[#DCE5D9]">
                <li><a href="#hero" className="hover:text-white">Home</a></li>
                <li><a href="#features" className="hover:text-white">Features</a></li>
                <li><a href="#how-it-works" className="hover:text-white">How It Works</a></li>
                <li><a href="#about" className="hover:text-white">About</a></li>
              </ul>
            </div>

            <div>
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[#C6A66A]">
                Planning Studio
              </h4>
              <ul className="mt-3 space-y-2 text-sm text-[#DCE5D9]">
                <li><Link to="/app" className="hover:text-white">My Celebrations</Link></li>
                <li><button onClick={handleOpenSample} className="hover:text-white cursor-pointer">Sample Workspace</button></li>
                <li><button onClick={() => setSignInOpen(true)} className="hover:text-white cursor-pointer">Organizer Sign In</button></li>
              </ul>
            </div>
          </div>
          <div className="border-t border-[#295241] py-5 text-center text-xs text-[#DCE5D9]/80">
            &copy; {new Date().getFullYear()} VivahSthan &middot; Plan every celebration. Arrange every seat. Manage every space.
          </div>
        </footer>

        {/* Organizer Sign In / Workspace Quick Access Modal */}
        <Modal
          open={signInOpen}
          onClose={() => setSignInOpen(false)}
          title="Enter Planning Workspace"
        >
          <div className="space-y-4">
            <p className="text-sm text-[#4D5A52]">
              Continue an existing celebration workspace or create a new wedding project. No guest app
              download or mandatory registration required.
            </p>
            <Input
              label="Organizer Name or Email (Optional)"
              placeholder="e.g., ananya@family.example"
              value={organizerEmail}
              onChange={(e) => setOrganizerEmail(e.target.value)}
            />
            {weddings.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-semibold uppercase tracking-wide text-[#4D5A52]">
                  Existing Celebrations
                </div>
                {weddings.map((w) => (
                  <button
                    key={w.weddingId}
                    onClick={() => {
                      setSignInOpen(false);
                      navigate(`/app/weddings/${w.weddingId}/overview`);
                    }}
                    className="flex w-full items-center justify-between rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-4 py-3 text-left hover:bg-[#E9F0E6] cursor-pointer"
                  >
                    <div>
                      <div className="font-medium text-[#10291F]">{w.name}</div>
                      <div className="text-xs text-[#5C6860]">
                        {w.startDate} to {w.endDate}
                      </div>
                    </div>
                    <ArrowRight className="h-4 w-4 text-[#193B2D]" />
                  </button>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="secondary" onClick={() => setSignInOpen(false)}>
                Cancel
              </Button>
              <Button
                onClick={() => {
                  setSignInOpen(false);
                  navigate('/app');
                }}
              >
                Open Celebrations Hub
              </Button>
            </div>
          </div>
        </Modal>
      </div>
    </MotionConfig>
  );
}
