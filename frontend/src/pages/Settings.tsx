import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bell, Copy, Shield, UserCheck } from 'lucide-react';
import { api, getSession } from '../api';
import { useWorkspace } from '../components/AppShell';
import { Button, Card, Check, Input, Notice, PageTitle, useTalk } from '../components/kit';
import { copyText, shareOrigin, useAction, useLoad } from '../lib';

const PREFS_KEY = 'vivah_app_preferences';

type AppPrefs = {
  confirmDeletions: boolean;
  emailAlerts: boolean;
  reducedAnimations: boolean;
};

function loadPrefs(): AppPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { confirmDeletions: true, emailAlerts: true, reducedAnimations: false, ...JSON.parse(raw) } : { confirmDeletions: true, emailAlerts: true, reducedAnimations: false };
  } catch {
    return { confirmDeletions: true, emailAlerts: true, reducedAnimations: false };
  }
}

export default function Settings() {
  const { overview } = useWorkspace();
  const { wedding } = overview;
  const navigate = useNavigate();
  const session = getSession();
  const { ask, say } = useTalk();
  const { busy, run } = useAction();
  const [prefs, setPrefs] = useState<AppPrefs>(loadPrefs);
  const { data: couple, reload: reloadCouple } = useLoad(() => api.coupleLogin(wedding.weddingId), [wedding.weddingId]);
  const [typed, setTyped] = useState<string | null>(null);
  const [made, setMade] = useState<{ username: string; passcode: string } | null>(null);
  const username = typed ?? couple?.username ?? '';

  const savePrefs = (e: React.FormEvent) => {
    e.preventDefault();
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
      say('Application preferences saved.');
    } catch {
      say('Unable to store preferences in this browser.', 'bad');
    }
  };

  const makeLogin = async () => {
    if (couple?.username && !(await ask({ title: 'Make a new passcode?', text: 'The old passcode stops working and the couple will need to sign in again.', yes: 'Make a new one' }))) return;
    await run('couple', async () => { setMade(await api.createCoupleLogin(wedding.weddingId, username.trim())); await reloadCouple(); });
  };
  const remove = async () => {
    if (await ask({ title: `Delete ${wedding.name}?`, text: 'All events, guests, replies and seating plans will be deleted for good. This cannot be undone.', yes: 'Delete everything' }))
      await run('delete', async () => { await api.deleteWedding(wedding.weddingId); navigate('/app'); }, 'The wedding was deleted.');
  };

  return (
    <div className="max-w-2xl">
      <PageTitle title="Settings" hint="Account preferences, notifications, privacy and access controls.">
        <Link to="/app" className="inline-flex min-h-11 items-center rounded-xl px-4 font-medium hover:bg-[#E9F0E6] sm:hidden">All weddings</Link>
      </PageTitle>
      <div className="space-y-6">
        <Card>
          <div className="flex items-center gap-2">
            <UserCheck className="h-5 w-5 text-[#193B2D]" aria-hidden />
            <h2 className="text-2xl font-semibold">Account</h2>
          </div>
          <dl className="mt-4 grid gap-3 text-base sm:grid-cols-2">
            <div>
              <dt className="text-sm text-[#5C6860]">Signed in as</dt>
              <dd className="font-semibold text-[#10291F]">{session?.user.name ?? 'Organizer'}</dd>
            </div>
            <div>
              <dt className="text-sm text-[#5C6860]">Account role</dt>
              <dd className="font-semibold capitalize text-[#10291F]">{session?.user.role ?? 'organizer'}</dd>
            </div>
          </dl>
        </Card>

        <Card>
          <form className="space-y-4" onSubmit={savePrefs}>
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-[#193B2D]" aria-hidden />
              <h2 className="text-2xl font-semibold">Application preferences</h2>
            </div>
            <Check
              label="Always confirm before deleting elements or guests"
              hint="Shows a safety prompt whenever an item or assigned seat would be removed."
              checked={prefs.confirmDeletions}
              onChange={(e) => setPrefs({ ...prefs, confirmDeletions: e.target.checked })}
            />
            <Check
              label="Highlight new RSVP & seating change alerts"
              hint="Shows inline alerts when guest replies affect an existing seating arrangement."
              checked={prefs.emailAlerts}
              onChange={(e) => setPrefs({ ...prefs, emailAlerts: e.target.checked })}
            />
            <Check
              label="Prefer calm, reduced motion in workspace previews"
              hint="Respects your browser and system reduced-motion setting."
              checked={prefs.reducedAnimations}
              onChange={(e) => setPrefs({ ...prefs, reducedAnimations: e.target.checked })}
            />
            <Button type="submit">Save preferences</Button>
          </form>
        </Card>

        <Card>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void makeLogin(); }}>
            <div className="flex items-center gap-2">
              <Shield className="h-5 w-5 text-[#193B2D]" aria-hidden />
              <h2 className="text-2xl font-semibold">Privacy &amp; couple access</h2>
            </div>
            <p className="text-base text-[#4D5A52]">Your guest list and rules stay private to your organizer account. You can also generate a read-only passcode for the couple.</p>
            {made && (
              <Notice tone="good" title="Give this to the couple now. The passcode is shown only once." action={<Button size="sm" variant="secondary" onClick={() => run('copy', () => copyText(`Sign in at ${shareOrigin()}/login\nUsername: ${made.username}\nPasscode: ${made.passcode}`), 'Copied.')}><Copy className="h-4 w-4" aria-hidden />Copy</Button>}>
                Username: <strong>{made.username}</strong><br />Passcode: <strong className="font-mono">{made.passcode}</strong>
              </Notice>
            )}
            <Input label="Username for the couple" required minLength={3} maxLength={100} autoCapitalize="none" autoComplete="off" placeholder="priya.arun" value={username} onChange={(e) => setTyped(e.target.value)} />
            <Button type="submit" variant="secondary" busy={busy === 'couple'}>{couple?.username ? 'Make a new passcode' : 'Create login'}</Button>
          </form>
        </Card>

        <Card>
          <h2 className="text-2xl font-semibold">Workspace data</h2>
          <p className="mt-1 mb-4 text-base text-[#4D5A52]">Permanently remove this celebration workspace and all associated guest, event, and seating data.</p>
          <Button variant="danger" busy={busy === 'delete'} onClick={remove}>Delete workspace</Button>
        </Card>
      </div>
    </div>
  );
}
