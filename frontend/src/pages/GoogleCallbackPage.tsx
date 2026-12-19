import React, { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AlertCircle, Loader2 } from 'lucide-react';
import { api } from '../api';
import AuthLayout from '../components/auth/AuthLayout';
import { useAuth } from '../context/AuthContext';

export default function GoogleCallbackPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { setSession } = useAuth();
  const [error, setError] = useState('');

  useEffect(() => {
    const oauthError = searchParams.get('error');
    if (oauthError) {
      setError(`Google sign-in was cancelled or returned an error: ${oauthError}`);
      return;
    }

    const code = searchParams.get('code');
    const state = searchParams.get('state');
    if (!code || !state) {
      setError('Missing Google OAuth authorization parameters.');
      return;
    }

    let cancelled = false;
    (async () => {
      try {
        const res = await api.authGoogleCallback({ code, state, rememberMe: true });
        if (cancelled) return;
        setSession(res.user, res.token, true);
        navigate('/app', { replace: true });
      } catch (err) {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : 'Unable to complete Google sign-in.');
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [searchParams, setSession, navigate]);

  return (
    <AuthLayout
      title="Completing Google Sign-In"
      subtitle="Verifying your Google account with VivahSthan."
    >
      {error ? (
        <div className="space-y-4">
          <div
            role="alert"
            className="flex items-start gap-2 rounded-xl border border-[#E5C6C0] bg-[#F4E5E2] px-3.5 py-3 text-xs text-[#7D2E28]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
          <Link
            to="/signin"
            className="inline-flex w-full items-center justify-center rounded-xl bg-[#193B2D] px-4 py-2.5 text-sm font-medium text-white hover:bg-[#10291F]"
          >
            Return to Sign In
          </Link>
        </div>
      ) : (
        <div className="flex flex-col items-center justify-center py-8 gap-3 text-sm text-[#4F5A53]">
          <Loader2 className="w-6 h-6 animate-spin text-[#193B2D]" />
          <span>Validating your verified session...</span>
        </div>
      )}
    </AuthLayout>
  );
}
