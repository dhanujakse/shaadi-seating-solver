import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Menu, X } from 'lucide-react';
import { Button } from '../ui';

export default function FloatingNavbar({
  decorativeEnabled,
  onToggleDecorative,
  onOpenSignIn,
}: {
  decorativeEnabled: boolean;
  onToggleDecorative: () => void;
  onOpenSignIn: () => void;
}) {
  const navigate = useNavigate();
  const [scrolled, setScrolled] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 56);
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  return (
    <header
      className={`fixed inset-x-0 top-0 z-50 transition-all duration-300 ${
        scrolled
          ? 'border-b border-[#DFD9C9]/90 bg-[#F8F5ED]/92 shadow-[0_6px_24px_-14px_rgba(16,41,31,0.18)] backdrop-blur-md'
          : 'bg-gradient-to-b from-[#F8F5ED]/85 via-[#F8F5ED]/45 to-transparent'
      }`}
    >
      <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center">
          <img
            src="/assets/logo-transparent.png"
            alt="VivahSthan"
            width={168}
            height={32}
            className="h-8 w-auto object-contain sm:h-9"
          />
        </Link>

        <nav className="hidden items-center gap-8 text-sm font-medium text-[#193B2D] md:flex">
          <a href="#experience" className="transition-colors hover:text-[#9F7B38]">
            Experience
          </a>
          <a href="#features" className="transition-colors hover:text-[#9F7B38]">
            Features
          </a>
          <a href="#how-it-works" className="transition-colors hover:text-[#9F7B38]">
            How It Works
          </a>
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <button
            type="button"
            onClick={onToggleDecorative}
            className="rounded-xl border border-[#DFD9C9]/80 bg-[#FBF8F1]/85 px-2.5 py-1.5 text-[11px] font-medium text-[#4D5A52] transition hover:bg-[#E9F0E6] cursor-pointer"
            title="Toggle decorative motion"
          >
            Motion: {decorativeEnabled ? 'On' : 'Reduced'}
          </button>
          <Button variant="ghost" size="sm" onClick={onOpenSignIn}>
            Sign In
          </Button>
          <Button size="sm" onClick={() => navigate('/app')}>
            Start Planning
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>

        <button
          type="button"
          className="rounded-xl p-2 text-[#193B2D] hover:bg-[#E9F0E6]/80 md:hidden cursor-pointer"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label="Toggle navigation menu"
        >
          {mobileOpen ? <X className="h-6 w-6" /> : <Menu className="h-6 w-6" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-[#DFD9C9] bg-[#FBF8F1]/98 px-4 py-4 backdrop-blur-md md:hidden">
          <div className="flex flex-col gap-3 text-sm font-medium text-[#193B2D]">
            <a href="#experience" onClick={() => setMobileOpen(false)} className="py-1">
              Experience
            </a>
            <a href="#features" onClick={() => setMobileOpen(false)} className="py-1">
              Features
            </a>
            <a href="#how-it-works" onClick={() => setMobileOpen(false)} className="py-1">
              How It Works
            </a>
            <button
              type="button"
              onClick={onToggleDecorative}
              className="w-fit rounded-lg border border-[#DFD9C9] px-3 py-1 text-xs text-[#4D5A52]"
            >
              Motion: {decorativeEnabled ? 'On' : 'Reduced'}
            </button>
            <div className="mt-1 flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenSignIn();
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
  );
}

