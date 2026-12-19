import React from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft } from 'lucide-react';

interface AuthLayoutProps {
  title: string;
  subtitle: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
}

export default function AuthLayout({
  title,
  subtitle,
  children,
  footer,
}: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-[#F8F5ED] text-[#10291F] flex flex-col lg:flex-row">
      {/* Left Desktop Visual Column */}
      <div className="hidden lg:flex lg:w-[46%] xl:w-[48%] relative overflow-hidden bg-[#10291F] text-[#F8F5ED] flex-col justify-between p-10 xl:p-14">
        <img
          src="/assets/hero-courtyard.png"
          alt="Decorated Indian wedding courtyard"
          className="absolute inset-0 w-full h-full object-cover object-center"
        />
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(16,41,31,0.34) 0%, rgba(16,41,31,0.18) 42%, rgba(16,41,31,0.86) 100%)',
          }}
        />

        <div className="relative z-10 flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center rounded-xl border border-[#DFD9C9]/80 bg-[#F8F5ED]/95 px-4 py-2 shadow-sm backdrop-blur-sm transition hover:bg-white focus:outline-none"
          >
            <img
              src="/assets/logo-transparent.png"
              alt="VivahSthan"
              className="h-7 w-auto object-contain"
            />
          </Link>
        </div>

        <div className="relative z-10 max-w-md space-y-4">
          <div className="h-0.5 w-12 rounded-full bg-[#C6A66A]" />
          <h2 className="font-serif-display text-3xl xl:text-[2.5rem] font-semibold leading-[1.14] text-[#F8F5ED]">
            Every seat has a story.
          </h2>
          <p className="font-serif-display text-xl italic text-[#E8D5B0]">
            Every celebration deserves a thoughtful plan.
          </p>
          <p className="text-sm leading-relaxed text-[#F8F5ED]/85">
            Arrange every event, guest table, venue layout, and arrival detail together in one calm place.
          </p>
        </div>
      </div>

      {/* Right / Mobile Form Column */}
      <div className="flex-1 flex flex-col justify-between px-5 py-6 sm:px-10 sm:py-8 lg:px-14 xl:px-20">
        {/* Top Bar (Mobile Logo + Back to Home on all sizes) */}
        <div className="flex items-center justify-between mb-6 lg:mb-4">
          <Link to="/" className="inline-flex items-center gap-2 lg:invisible">
            <img
              src="/assets/logo-transparent.png"
              alt="VivahSthan"
              className="h-9 w-auto object-contain"
            />
          </Link>
          <Link
            to="/"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-[#193B2D] hover:text-[#9F7B38] transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Home</span>
          </Link>
        </div>

        <div className="my-auto w-full max-w-md mx-auto">
          <div className="bg-white/95 border border-[#DFD9C9] rounded-2xl shadow-[0_12px_36px_-18px_rgba(16,41,31,0.18)] p-6 sm:p-8">
            <div className="mb-6">
              <div className="h-0.5 w-10 bg-[#C6A66A] mb-3 rounded-full" />
              <h1 className="font-serif-display text-3xl font-semibold text-[#10291F]">
                {title}
              </h1>
              <p className="mt-1.5 text-sm text-[#5A635D]">{subtitle}</p>
            </div>

            {children}
          </div>

          {footer && (
            <div className="mt-5 text-center text-sm text-[#5A635D]">
              {footer}
            </div>
          )}
        </div>

        <div className="mt-8 text-center text-xs text-[#8A8982]">
          VivahSthan &middot; Plan every celebration, arrange every seat
        </div>
      </div>
    </div>
  );
}
