import React from 'react';

export function Button({
  variant = 'primary',
  size = 'md',
  className = '',
  children,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'gold' | 'ghost' | 'danger';
  size?: 'sm' | 'md' | 'lg';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-xl transition-all duration-150 focus:outline-none focus:ring-2 focus:ring-[#C6A66A]/60 disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer';
  const sizes = {
    sm: 'px-3 py-1.5 text-xs',
    md: 'px-4 py-2.5 text-sm',
    lg: 'px-6 py-3.5 text-base',
  }[size];
  const variants = {
    primary: 'bg-[#193B2D] text-[#FFFFFF] hover:bg-[#10291F] active:translate-y-px shadow-sm',
    secondary:
      'bg-[#FFFFFF] text-[#193B2D] border border-[#DFD9C9] hover:bg-[#F2ECE0] active:translate-y-px',
    gold: 'bg-[#C6A66A] text-[#10291F] hover:bg-[#B89658] active:translate-y-px shadow-sm font-semibold',
    ghost: 'bg-transparent text-[#193B2D] hover:bg-[#E9F0E6]/70',
    danger: 'bg-[#F4E5E2] text-[#7D2E28] border border-[#E5C6C0] hover:bg-[#EDD6D1]',
  }[variant];
  return (
    <button className={`${base} ${sizes} ${variants} ${className}`} {...props}>
      {children}
    </button>
  );
}

export function Card({
  className = '',
  tone = 'white',
  children,
}: {
  className?: string;
  tone?: 'white' | 'ivory' | 'sage' | 'blush' | 'peach' | 'lavender' | 'mint';
  children: React.ReactNode;
}) {
  const tones = {
    white: 'bg-[#FFFFFF] border-[#E4DEC9]',
    ivory: 'bg-[#FBF8F1] border-[#DFD9C9]',
    sage: 'bg-[#E9F0E6] border-[#CBD8C6]',
    blush: 'bg-[#F4E5E2] border-[#E5CECA]',
    peach: 'bg-[#F8EBDD] border-[#E9D5BE]',
    lavender: 'bg-[#ECE8F3] border-[#D7D0E4]',
    mint: 'bg-[#E2EFE8] border-[#C5DDD0]',
  }[tone];
  return (
    <div className={`rounded-2xl border shadow-[0_6px_24px_-12px_rgba(16,41,31,0.12)] ${tones} ${className}`}>
      {children}
    </div>
  );
}

export function Badge({
  tone = 'sage',
  children,
  className = '',
}: {
  tone?: 'sage' | 'gold' | 'blush' | 'peach' | 'lavender' | 'forest' | 'neutral';
  children: React.ReactNode;
  className?: string;
}) {
  const tones = {
    sage: 'bg-[#E9F0E6] text-[#193B2D] border-[#CBD8C6]',
    gold: 'bg-[#F5EBD7] text-[#6B4F1D] border-[#E3CE9E]',
    blush: 'bg-[#F4E5E2] text-[#78342E] border-[#E4C7C2]',
    peach: 'bg-[#F8EBDD] text-[#784A1E] border-[#E8CEB0]',
    lavender: 'bg-[#ECE8F3] text-[#473B66] border-[#D5CDE4]',
    forest: 'bg-[#193B2D] text-[#FFFFFF] border-[#193B2D]',
    neutral: 'bg-[#F2ECE0] text-[#4F5A53] border-[#DFD9C9]',
  }[tone];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${tones} ${className}`}
    >
      {children}
    </span>
  );
}

export function Input({
  label,
  hint,
  className = '',
  ...props
}: React.InputHTMLAttributes<HTMLInputElement> & { label?: string; hint?: string }) {
  return (
    <label className="block space-y-1.5">
      {label && <span className="block text-xs font-semibold uppercase tracking-wide text-[#4D5A52]">{label}</span>}
      <input
        className={`w-full rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#10291F] placeholder:text-[#8A8982] focus:border-[#193B2D] focus:outline-none focus:ring-2 focus:ring-[#DCE5D9] ${className}`}
        {...props}
      />
      {hint && <span className="block text-xs text-[#6B766E]">{hint}</span>}
    </label>
  );
}

export function Select({
  label,
  children,
  className = '',
  ...props
}: React.SelectHTMLAttributes<HTMLSelectElement> & { label?: string }) {
  return (
    <label className="block space-y-1.5">
      {label && <span className="block text-xs font-semibold uppercase tracking-wide text-[#4D5A52]">{label}</span>}
      <select
        className={`w-full rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-3.5 py-2.5 text-sm text-[#10291F] focus:border-[#193B2D] focus:outline-none focus:ring-2 focus:ring-[#DCE5D9] ${className}`}
        {...props}
      >
        {children}
      </select>
    </label>
  );
}

export function Modal({
  open,
  onClose,
  title,
  children,
  maxWidth = 'max-w-lg',
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: React.ReactNode;
  maxWidth?: string;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#10291F]/40 p-4 backdrop-blur-[2px]">
      <div className={`w-full ${maxWidth} max-h-[90vh] overflow-y-auto rounded-2xl border border-[#DFD9C9] bg-[#FBF8F1] p-6 shadow-xl`}>
        <div className="mb-4 flex items-center justify-between border-b border-[#E8E2D4] pb-3">
          <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">{title}</h3>
          <button
            onClick={onClose}
            className="rounded-lg px-2.5 py-1 text-sm text-[#5C6860] hover:bg-[#E9F0E6] hover:text-[#10291F] cursor-pointer"
            aria-label="Close modal"
          >
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <Card tone="ivory" className="flex flex-col items-center justify-center px-6 py-12 text-center">
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[#E9F0E6] text-[#193B2D]">
        {icon}
      </div>
      <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">{title}</h3>
      <p className="mt-2 max-w-md text-sm text-[#5C6860]">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </Card>
  );
}
