import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, CheckCircle2, Loader2, Mail } from 'lucide-react';
import { api } from '../api';
import AuthLayout from '../components/auth/AuthLayout';
import OtpCodeInput from '../components/auth/OtpCodeInput';
import { Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';

export default function VerifyEmailPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const { setSession } = useAuth();

  const stateData = (location.state || {}) as {
    email?: string;
    resendCooldownSeconds?: number;
  };
  const initialEmail = searchParams.get('email') || stateData.email || '';

  const [email, setEmail] = useState(initialEmail);
  const [otp, setOtp] = useState('');
  const [cooldown, setCooldown] = useState<number>(stateData.resendCooldownSeconds ?? 60);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    if (otp.length !== 6) {
      setError('Please enter the 6-digit verification code.');
      return;
    }
    setVerifying(true);
    try {
      const res = await api.authVerifyEmail({
        email: email.trim(),
        otp,
      });
      setSession(res.user, res.token, true);
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (!email.trim() || cooldown > 0) return;
    setError('');
    setNotice('');
    setResending(true);
    try {
      const res = await api.authResendOtp({
        email: email.trim(),
        purpose: 'verify_email',
      });
      if (res.sent) {
        setCooldown(res.resendCooldownSeconds || 60);
        setNotice('A new 6-digit verification code has been sent to your email.');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to resend verification code.');
    } finally {
      setResending(false);
    }
  };

  return (
    <AuthLayout
      title="Verify your email."
      subtitle="We've sent a verification code to your email address."
      footer={
        <>
          Back to{' '}
          <Link to="/signin" className="font-semibold text-[#193B2D] hover:underline">
            Sign In
          </Link>
        </>
      }
    >
      <div className="mb-5 flex items-center gap-3 rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 text-xs text-[#4F5A53]">
        <Mail className="w-4 h-4 text-[#193B2D] shrink-0" />
        <span>
          Enter the 6-digit single-use code sent to{' '}
          <strong className="text-[#10291F]">{email || 'your email'}</strong>.
        </span>
      </div>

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

      <form onSubmit={handleVerify} className="space-y-5">
        {!initialEmail && (
          <div className="space-y-1.5">
            <label
              htmlFor="verify-email-input"
              className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
            >
              Email Address
            </label>
            <input
              id="verify-email-input"
              type="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="you@example.com"
              className="w-full rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 text-sm text-[#10291F]"
            />
          </div>
        )}

        <div className="space-y-2">
          <label className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]">
            6-Digit Verification Code
          </label>
          <OtpCodeInput value={otp} onChange={setOtp} disabled={verifying} />
        </div>

        <Button
          type="submit"
          disabled={verifying || otp.length !== 6 || !email.trim()}
          className="w-full py-2.5"
        >
          {verifying ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Verifying...</span>
            </>
          ) : (
            <span>Verify Email &amp; Continue</span>
          )}
        </Button>
      </form>

      <div className="mt-5 flex items-center justify-between text-xs text-[#5A635D]">
        <span>Didn&apos;t receive the code?</span>
        <button
          type="button"
          onClick={handleResend}
          disabled={cooldown > 0 || resending || !email.trim()}
          className="font-semibold text-[#193B2D] hover:underline disabled:text-[#8A8982] disabled:no-underline cursor-pointer"
        >
          {resending
            ? 'Sending...'
            : cooldown > 0
            ? `Resend in ${cooldown}s`
            : 'Resend code'}
        </button>
      </div>
    </AuthLayout>
  );
}
