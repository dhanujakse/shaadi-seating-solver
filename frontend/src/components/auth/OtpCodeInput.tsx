import React, { useRef } from 'react';

interface OtpCodeInputProps {
  value: string;
  onChange: (next: string) => void;
  disabled?: boolean;
  length?: number;
}

export default function OtpCodeInput({
  value,
  onChange,
  disabled = false,
  length = 6,
}: OtpCodeInputProps) {
  const inputRefs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, idx) => value[idx] ?? '');

  const setDigitAt = (idx: number, digit: string) => {
    const chars = Array.from({ length }, (_, i) => value[i] ?? '');
    chars[idx] = digit;
    onChange(chars.join('').slice(0, length));
  };

  const handleChange = (idx: number, raw: string) => {
    const cleaned = raw.replace(/\D/g, '');
    if (!cleaned) {
      setDigitAt(idx, '');
      return;
    }

    if (cleaned.length > 1) {
      const chars = Array.from({ length }, (_, i) => value[i] ?? '');
      for (let offset = 0; offset < cleaned.length && idx + offset < length; offset += 1) {
        chars[idx + offset] = cleaned[offset];
      }
      const nextValue = chars.join('').slice(0, length);
      onChange(nextValue);
      const focusTarget = Math.min(idx + cleaned.length, length - 1);
      inputRefs.current[focusTarget]?.focus();
      return;
    }

    setDigitAt(idx, cleaned);
    if (idx < length - 1) {
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace') {
      if (!digits[idx] && idx > 0) {
        e.preventDefault();
        setDigitAt(idx - 1, '');
        inputRefs.current[idx - 1]?.focus();
      }
    } else if (e.key === 'ArrowLeft' && idx > 0) {
      e.preventDefault();
      inputRefs.current[idx - 1]?.focus();
    } else if (e.key === 'ArrowRight' && idx < length - 1) {
      e.preventDefault();
      inputRefs.current[idx + 1]?.focus();
    }
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, length);
    if (!pasted) return;
    e.preventDefault();
    onChange(pasted);
    const focusTarget = Math.min(pasted.length, length - 1);
    inputRefs.current[focusTarget]?.focus();
  };

  return (
    <div className="flex items-center justify-between gap-2 sm:gap-3" role="group" aria-label="6-digit verification code">
      {digits.map((digit, idx) => (
        <input
          key={idx}
          ref={(el) => {
            inputRefs.current[idx] = el;
          }}
          type="text"
          inputMode="numeric"
          autoComplete={idx === 0 ? 'one-time-code' : 'off'}
          maxLength={length}
          value={digit}
          disabled={disabled}
          aria-label={`Digit ${idx + 1}`}
          onChange={(e) => handleChange(idx, e.target.value)}
          onKeyDown={(e) => handleKeyDown(idx, e)}
          onPaste={handlePaste}
          className="w-11 h-12 sm:w-12 sm:h-14 text-center font-mono text-xl font-semibold rounded-xl border border-[#C6A66A]/45 bg-[#F8F5ED]/60 text-[#10291F] focus:outline-none focus:ring-2 focus:ring-[#193B2D] focus:border-[#193B2D] disabled:opacity-60 transition"
        />
      ))}
    </div>
  );
}
