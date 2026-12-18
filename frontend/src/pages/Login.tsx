import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api, setSession } from '../api';
import { Logo } from '../components/AppShell';
import { Button, Card, Input, Notice } from '../components/ui';
import { messageOf, useLoad } from '../lib';
import type { Session } from '../types';

export default function Login() {
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const [isNew, setIsNew] = useState(params.has('new'));
  const [name, setName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const { data: demoIsOn } = useLoad(api.demoIsOn, []);

  async function go(work: () => Promise<Session>) {
    setBusy(true);
    setError('');
    try {
      const s = await work();
      setSession(s);
      const wedding = s.weddingId ?? s.user.weddingId;
      navigate(wedding ? `/app/weddings/${wedding}` : '/app', { replace: true });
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
        <h1 className="text-3xl font-semibold">{isNew ? 'Create your account' : 'Sign in'}</h1>
        {!isNew && <p className="mt-1 text-base text-[#4D5A52]">Couples sign in here too, with the login their organizer gave them.</p>}
        <form
          className="mt-5 space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void go(() => (isNew ? api.register(name.trim(), username.trim(), password) : api.login(username.trim(), password)));
          }}
        >
          {isNew && <Input label="Your name" autoComplete="name" required minLength={2} value={name} onChange={(e) => setName(e.target.value)} />}
          <Input label="Username" autoComplete="username" autoCapitalize="none" required minLength={isNew ? 3 : 1} value={username} onChange={(e) => setUsername(e.target.value)} hint={isNew ? 'Letters and numbers, with no spaces' : undefined} />
          <Input label={isNew ? 'Choose a password' : 'Password'} type="password" autoComplete={isNew ? 'new-password' : 'current-password'} required minLength={isNew ? 8 : 1} value={password} onChange={(e) => setPassword(e.target.value)} hint={isNew ? 'At least 8 characters' : undefined} />
          {error && <Notice tone="bad">{error}</Notice>}
          <Button type="submit" size="lg" className="w-full" busy={busy}>{isNew ? 'Create account' : 'Sign in'}</Button>
        </form>
        <button type="button" className="mt-5 w-full cursor-pointer text-base underline decoration-[#C6A66A] underline-offset-4" onClick={() => { setIsNew(!isNew); setError(''); }}>
          {isNew ? 'I already have an account' : 'I am new here'}
        </button>
      </Card>
      {demoIsOn && <Button variant="ghost" disabled={busy} onClick={() => go(api.demo)}>Just looking? Open a sample wedding</Button>}
    </div>
  );
}
