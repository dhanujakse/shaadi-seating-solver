import React, { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { api, ApiError } from '../api';
import AuthLayout from '../components/auth/AuthLayout';
import GoogleAuthButton from '../components/auth/GoogleAuthButton';
import OtherWaysIn from '../components/auth/OtherWaysIn';
import { Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';

export default function SignInPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const { user, providerStatus, setSession } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const fromPath =
    (location.state as { from?: { pathname?: string } } | null)?.from?.pathname || '/app';
  const resetSuccess = (location.state as { resetSuccess?: boolean } | null)?.resetSuccess;

  useEffect(() => {
    if (user?.isVerified) {
      navigate(fromPath, { replace: true });
    }
  }, [user, fromPath, navigate]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await api.authLogin({
        email: email.trim(),
        password,
        rememberMe,
      });
      setSession(res.user, res.token, rememberMe);
      navigate(fromPath, { replace: true });
    } catch (err) {
      if (err instanceof ApiError && err.code === 'EMAIL_NOT_VERIFIED') {
        navigate(`/verify-email?email=${encodeURIComponent(email.trim())}`, {
          replace: true,
        });
        return;
      }
      setError(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Welcome back."
      subtitle="Your celebration is waiting for you."
      footer={
        <>
          New to VivahSthan?{' '}
          <Link to="/register" className="font-semibold text-[#193B2D] hover:underline">
            Create an account
          </Link>
          <OtherWaysIn />
        </>
      }
    >
      {resetSuccess && (
        <div className="mb-4 rounded-xl border border-[#CBD8C6] bg-[#E9F0E6] px-3.5 py-2.5 text-xs text-[#193B2D]">
          Your password has been updated. Please sign in with your new password.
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

      <GoogleAuthButton onError={setError} disabled={submitting} />

      <div className="my-5 flex items-center gap-3">
        <div className="h-px flex-1 bg-[#E4DEC9]" />
        <span className="text-[11px] uppercase tracking-wider text-[#8A8982]">
          or sign in with email
        </span>
        <div className="h-px flex-1 bg-[#E4DEC9]" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="signin-email"
            className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
          >
            Email Address
          </label>
          <input
            id="signin-email"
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

        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label
              htmlFor="signin-password"
              className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
            >
              Password
            </label>
            {providerStatus?.emailOtpConfigured && (
              <Link
                to="/forgot-password"
                className="text-xs font-medium text-[#193B2D] hover:underline"
              >
                Forgot password?
              </Link>
            )}
          </div>
          <div className="relative">
            <input
              id="signin-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              disabled={submitting}
              className="w-full rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 pr-11 text-sm text-[#10291F] placeholder:text-[#8A8982] focus:outline-none focus:ring-2 focus:ring-[#193B2D]/25 focus:border-[#193B2D]"
            />
            <button
              type="button"
              onClick={() => setShowPassword((p) => !p)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-[#6E7771] hover:text-[#10291F]"
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        <label className="flex items-center gap-2 text-xs text-[#4F5A53] cursor-pointer select-none">
          <input
            type="checkbox"
            checked={rememberMe}
            onChange={(e) => setRememberMe(e.target.checked)}
            className="h-4 w-4 rounded border-[#DFD9C9] text-[#193B2D] focus:ring-[#193B2D]"
          />
          <span>Remember me on this device</span>
        </label>

        <Button type="submit" disabled={submitting} className="w-full py-2.5">
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Signing In...</span>
            </>
          ) : (
            <span>Sign In</span>
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
