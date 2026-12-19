import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AlertCircle, Eye, EyeOff, Loader2 } from 'lucide-react';
import { api } from '../api';
import AuthLayout from '../components/auth/AuthLayout';
import GoogleAuthButton from '../components/auth/GoogleAuthButton';
import PasswordStrengthField from '../components/auth/PasswordStrengthField';
import { Button } from '../components/ui';
import { useAuth } from '../context/AuthContext';
import { evaluatePassword } from '../utils/passwordPolicy';

export default function RegisterPage() {
  const navigate = useNavigate();
  const { user, setSession } = useAuth();

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showConfirm, setShowConfirm] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (user?.isVerified) {
      navigate('/app', { replace: true });
    }
  }, [user, navigate]);

  const passwordEval = evaluatePassword(password);
  const passwordsMatch = password.length > 0 && password === confirmPassword;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');

    if (!passwordEval.allPassed) {
      setError('Please meet all password strength requirements before continuing.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.authRegister({
        fullName: fullName.trim(),
        email: email.trim(),
        password,
        confirmPassword,
      });
      setSession(res.user, res.token, true);
      navigate('/app', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      title="Create your account."
      subtitle="Start planning celebrations, guests, venues, and seating in one place."
      footer={
        <>
          Already have an account?{' '}
          <Link to="/signin" className="font-semibold text-[#193B2D] hover:underline">
            Sign in
          </Link>
        </>
      }
    >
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
          or register with email
        </span>
        <div className="h-px flex-1 bg-[#E4DEC9]" />
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label
            htmlFor="reg-fullname"
            className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
          >
            Full Name
          </label>
          <input
            id="reg-fullname"
            type="text"
            required
            minLength={2}
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Ananya Sharma"
            disabled={submitting}
            className="w-full rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 text-sm text-[#10291F] placeholder:text-[#8A8982] focus:outline-none focus:ring-2 focus:ring-[#193B2D]/25 focus:border-[#193B2D]"
          />
        </div>

        <div className="space-y-1.5">
          <label
            htmlFor="reg-email"
            className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
          >
            Email Address
          </label>
          <input
            id="reg-email"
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

        <PasswordStrengthField
          id="reg-password"
          label="Password"
          value={password}
          onChange={setPassword}
          disabled={submitting}
        />

        <div className="space-y-1.5">
          <label
            htmlFor="reg-confirm"
            className="block text-xs font-medium uppercase tracking-wider text-[#4F5A53]"
          >
            Confirm Password
          </label>
          <div className="relative">
            <input
              id="reg-confirm"
              type={showConfirm ? 'text' : 'password'}
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your password"
              disabled={submitting}
              className="w-full rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-3.5 py-2.5 pr-11 text-sm text-[#10291F] placeholder:text-[#8A8982] focus:outline-none focus:ring-2 focus:ring-[#193B2D]/25 focus:border-[#193B2D]"
            />
            <button
              type="button"
              onClick={() => setShowConfirm((p) => !p)}
              aria-label={showConfirm ? 'Hide confirm password' : 'Show confirm password'}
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
          disabled={submitting || !passwordEval.allPassed || !passwordsMatch}
          className="w-full py-2.5"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Creating Account...</span>
            </>
          ) : (
            <span>Create Account</span>
          )}
        </Button>
      </form>
    </AuthLayout>
  );
}
