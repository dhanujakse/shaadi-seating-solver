import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, setSession } from '../api';
import { Logo } from '../components/AppShell';
import { Button, Card, Input, Notice } from '../components/kit';
import { messageOf } from '../lib';

/** For couples, who get a username from their organizer. Organizers use SignInPage, with their email. */
export default function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function signIn() {
    setBusy(true);
    setError('');
    try {
      const s = await api.login(username.trim(), password);
      setSession(s);
      navigate(s.user.weddingId ? `/app/weddings/${s.user.weddingId}` : '/app', { replace: true });
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-4 py-10">
      <Link to="/" className="mx-auto"><Logo /></Link>
      {params.has('expired') && !error && <Notice tone="wait">Please sign in again to continue.</Notice>}
      <Card className="sm:p-7">
        <h1 className="text-3xl font-semibold">Welcome to your wedding</h1>
        <p className="mt-1 text-base text-[#4D5A52]">Use the username and passcode your organizer gave you.</p>
        <form className="mt-5 space-y-4" onSubmit={(e) => { e.preventDefault(); void signIn(); }}>
          <Input label="Username" autoComplete="username" autoCapitalize="none" required value={username} onChange={(e) => setUsername(e.target.value)} />
          <Input label="Passcode" type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} />
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" size="lg" className="w-full" busy={busy}>Sign in</Button>
        </form>
      </Card>
      <p className="text-center text-base">Planning the wedding? <Link to="/signin" className="underline decoration-[#C6A66A] underline-offset-4">Sign in with your email</Link></p>
    </div>
  );
}
