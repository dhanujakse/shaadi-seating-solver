import React, { useState } from 'react';
import { Check, Eye, EyeOff, X } from 'lucide-react';
import { evaluatePassword } from '../../utils/passwordPolicy';

interface PasswordStrengthFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  autoComplete?: string;
  showStrength?: boolean;
  disabled?: boolean;
  required?: boolean;
}

export default function PasswordStrengthField({
  id,
  label,
  value,
  onChange,
  placeholder = 'At least 12 characters',
  autoComplete = 'new-password',
  showStrength = true,
  disabled = false,
  required = true,
}: PasswordStrengthFieldProps) {
  const [visible, setVisible] = useState(false);
  const evaluation = evaluatePassword(value);

  const labelTone = {
    Weak: 'text-[#9F2E28]',
    Fair: 'text-[#9A631A]',
    Strong: 'text-[#193B2D]',
    'Very Strong': 'text-[#10291F]',
  }[evaluation.label];

  const barColor = {
    Weak: 'bg-[#C44536]',
    Fair: 'bg-[#C6A66A]',
    Strong: 'bg-[#2E6B4E]',
    'Very Strong': 'bg-[#193B2D]',
  }[evaluation.label];

  const barSegments =
    evaluation.label === 'Very Strong'
      ? 4
      : evaluation.label === 'Strong'
      ? 3
      : evaluation.label === 'Fair'
      ? 2
      : value.length > 0
      ? 1
      : 0;

  const rules = [
    { key: 'len', met: evaluation.minLength, text: 'At least 12 characters' },
    { key: 'upper', met: evaluation.hasUpper, text: 'One uppercase letter (A-Z)' },
    { key: 'lower', met: evaluation.hasLower, text: 'One lowercase letter (a-z)' },
    { key: 'num', met: evaluation.hasNumber, text: 'One number (0-9)' },
    { key: 'spec', met: evaluation.hasSpecial, text: 'One special character (!@#$...)' },
  ];

  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          autoComplete={autoComplete}
          disabled={disabled}
          required={required}
          className="w-full rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 pr-11 text-sm text-[#10291F] placeholder:text-[#8A8982] focus:outline-none focus:ring-2 focus:ring-[#193B2D]/25 focus:border-[#193B2D] disabled:opacity-60"
        />
        <button
          type="button"
          onClick={() => setVisible((prev) => !prev)}
          aria-label={visible ? 'Hide password' : 'Show password'}
          className="absolute inset-y-0 right-0 flex items-center px-3 text-[#6E7771] hover:text-[#10291F] focus:outline-none"
        >
          {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>

      {showStrength && (
        <div className="space-y-2 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#6E7771]">Password strength</span>
            <span className={`font-semibold ${value.length > 0 ? labelTone : 'text-[#8A8982]'}`}>
              {value.length > 0 ? evaluation.label : 'Weak'}
            </span>
          </div>
          <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
            {[1, 2, 3, 4].map((seg) => (
              <div
                key={seg}
                className={`h-1.5 rounded-full transition-colors ${
                  seg <= barSegments ? barColor : 'bg-[#E8E2D5]'
                }`}
              />
            ))}
          </div>

          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 text-xs">
            {rules.map((rule) => (
              <li
                key={rule.key}
                className={`flex items-center gap-1.5 ${
                  rule.met ? 'text-[#193B2D]' : 'text-[#6E7771]'
                }`}
              >
                {rule.met ? (
                  <Check className="w-3.5 h-3.5 text-[#193B2D] shrink-0" />
                ) : (
                  <X className="w-3.5 h-3.5 text-[#9C9A92] shrink-0" />
                )}
                <span>{rule.text}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
