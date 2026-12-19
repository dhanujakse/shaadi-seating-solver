import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2 } from 'lucide-react';
import { api } from '../api';
import AuthLayout from '../components/auth/AuthLayout';
import OtpCodeInput from '../components/auth/OtpCodeInput';
import PasswordStrengthField from '../components/auth/PasswordStrengthField';
import { Button } from '../components/ui';
import { evaluatePassword } from '../utils/passwordPolicy';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [otp, setOtp] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = window.setInterval(() => {
      setCooldown((c) => (c > 0 ? c - 1 : 0));
    }, 1000);
    return () => window.clearInterval(t);
  }, [cooldown]);

  const passwordEval = evaluatePassword(newPassword);
  const passwordsMatch = newPassword.length > 0 && newPassword === confirmPassword;

  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await api.authForgotPassword({ email: email.trim() });
      if (res.sent) {
        setStep('reset');
        setCooldown(res.resendCooldownSeconds || 60);
        setNotice('If this email is registered, a 6-digit password reset code has been sent.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to send reset code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (cooldown > 0) return;
    setError('');
    setNotice('');
    setSubmitting(true);
    try {
      const res = await api.authResendOtp({
        email: email.trim(),
        purpose: 'reset_password',
      });
      if (res.sent) {
        setCooldown(res.resendCooldownSeconds || 60);
        setNotice('A new reset code has been dispatched.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend reset code.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (otp.length !== 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    if (!passwordEval.allPassed || !passwordsMatch) {
      setError('Please provide a valid matching password.');
      return;
    }
    setSubmitting(true);
    try {
      await api.authResetPassword({
        email: email.trim(),
        otp,
        newPassword,
        confirmPassword,
      });
      navigate('/signin', { state: { resetSuccess: true }, replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reset password.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Reset your password."
      subtitle={
        step === 'request'
          ? 'Enter your registered email to receive a 6-digit verification code.'
          : 'Enter the verification code sent to your email and choose a strong new password.'
      }
      footer={
        <>
          Remembered your password?{' '}
          <Link to="/signin" className="font-semibold text-[#193B2D] hover:underline">
            Back to Sign In
          </Link>
        </>
      }
    >
      {notice && (
        <div className="mb-4 flex items-start gap-2 rounded-xl border border-[#CBD8C6] bg-[#E9F0E6] px-3.5 py-2.5 text-xs text-[#193B2D]">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{notice}</span>
        </div>
      )}

      {error && (
        <div
          role="alert"
          className="mb-4 flex items-start gap-2 rounded-xl border border-[#E5C6C0] bg-[#F4E5E2] px-3.5 py-2.5 text-xs text-[#7D2E28]"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {step === 'request' ? (
        <form onSubmit={handleRequestOtp} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="fp-email"
              className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
            >
              Registered Email
            </label>
            <input
              id="fp-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              disabled={submitting}
              className="w-full rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 text-sm text-[#10291F] placeholder:text-[#8A8982] focus:outline-none focus:ring-2 focus:ring-[#193B2D]/25 focus:border-[#193B2D]"
            />
          </div>

          <Button type="submit" disabled={submitting || !email.trim()} className="w-full py-2.5">
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Sending Code...</span>
              </>
            ) : (
              <span>Send Verification Code</span>
            )}
          </Button>
        </form>
      ) : (
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]">
                Verification Code
              </label>
              <button
                type="button"
                onClick={handleResend}
                disabled={cooldown > 0 || submitting}
                className="text-xs font-medium text-[#193B2D] hover:underline disabled:text-[#8A8982]"
              >
                {cooldown > 0 ? `Resend in ${cooldown}s` : 'Resend code'}
              </button>
            </div>
            <OtpCodeInput value={otp} onChange={setOtp} disabled={submitting} />
          </div>

          <PasswordStrengthField
            id="fp-new-password"
            label="New Password"
            value={newPassword}
            onChange={setNewPassword}
            disabled={submitting}
          />

          <div className="space-y-1.5">
            <label
              htmlFor="fp-confirm"
              className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
            >
              Confirm New Password
            </label>
            <div className="relative">
              <input
                id="fp-confirm"
                type={showConfirm ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter your new password"
                disabled={submitting}
                className="w-full rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 pr-11 text-sm text-[#10291F] placeholder:text-[#8A8982] focus:outline-none focus:ring-2 focus:ring-[#193B2D]/25 focus:border-[#193B2D]"
              />
              <button
                type="button"
                onClick={() => setShowConfirm((p) => !p)}
                aria-label={showConfirm ? 'Hide password' : 'Show password'}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-[#6E7771] hover:text-[#10291F]"
              >
                {showConfirm ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            {confirmPassword.length > 0 && !passwordsMatch && (
              <p className="text-xs text-[#9F2E28]">Passwords do not match.</p>
            )}
          </div>

          <Button
            type="submit"
            disabled={submitting || otp.length !== 6 || !passwordEval.allPassed || !passwordsMatch}
            className="w-full py-2.5"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>Updating Password...</span>
              </>
            ) : (
              <span>Update Password</span>
            )}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
