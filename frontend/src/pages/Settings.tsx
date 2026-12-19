import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Copy } from 'lucide-react';
import { api } from '../api';
import { useWorkspace } from '../components/AppShell';
import { Button, Card, Choice, Input, Notice, PageTitle, useTalk } from '../components/kit';
import { SOURCES, SOURCE_HINT, copyText, shareOrigin, useAction, useLoad } from '../lib';

export default function Settings() {
  const { overview, reload } = useWorkspace();
  const { wedding } = overview;
  const navigate = useNavigate();
  const { ask } = useTalk();
  const { busy, run } = useAction();
  const [form, setForm] = useState({ name: wedding.name, coupleOrFamilyNames: wedding.coupleOrFamilyNames ?? '', startDate: wedding.startDate, endDate: wedding.endDate, guestSource: wedding.guestSource });
  const [groups, setGroups] = useState(wedding.customGroupLabels.join(', '));
  const { data: couple, reload: reloadCouple } = useLoad(() => api.coupleLogin(wedding.weddingId), [wedding.weddingId]);
  const [typed, setTyped] = useState<string | null>(null);
  const [made, setMade] = useState<{ username: string; passcode: string } | null>(null);
  const username = typed ?? couple?.username ?? '';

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
      <PageTitle title="Settings"><Link to="/app" className="inline-flex min-h-11 items-center rounded-xl px-4 font-medium hover:bg-[#E9F0E6] sm:hidden">All weddings</Link></PageTitle>
      <div className="space-y-6">
        <Card>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run('save', async () => { await api.updateWedding(wedding.weddingId, { ...form, coupleOrFamilyNames: form.coupleOrFamilyNames.trim() || null, customGroupLabels: groups.split(',').map((g) => g.trim()).filter(Boolean) }); await reload(); }, 'Saved.'); }}>
            <h2 className="text-2xl font-semibold">Wedding details</h2>
            <Input label="Wedding name" required minLength={2} maxLength={120} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
            <Input label="Names of the couple" maxLength={120} value={form.coupleOrFamilyNames} onChange={(e) => setForm({ ...form, coupleOrFamilyNames: e.target.value })} hint="Shown on the invitation." />
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="First day" type="date" required value={form.startDate} onChange={(e) => setForm({ ...form, startDate: e.target.value })} />
              <Input label="Last day" type="date" required min={form.startDate} value={form.endDate} onChange={(e) => setForm({ ...form, endDate: e.target.value })} />
            </div>
            <div>
              <Choice label="How do you know who is coming?" value={form.guestSource} options={SOURCES} onChange={(guestSource) => setForm({ ...form, guestSource })} />
              <p className="mt-2 text-sm text-[#5C6860]">{SOURCE_HINT[form.guestSource]}{form.guestSource === 'list' && wedding.guestSource === 'ask' && ' Replies you already have are kept.'}</p>
            </div>
            <Input label="Guest groups" value={groups} onChange={(e) => setGroups(e.target.value)} hint="Separate them with commas." />
            <Button type="submit" busy={busy === 'save'}>Save</Button>
          </form>
        </Card>

        <Card>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void makeLogin(); }}>
            <h2 className="text-2xl font-semibold">Login for the couple</h2>
            <p className="text-base text-[#4D5A52]">They can share the invitation, see who is coming, and see the seating plan after you publish it. They cannot change anything.</p>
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
          <h2 className="text-2xl font-semibold">Delete this wedding</h2>
          <p className="mt-1 mb-4 text-base text-[#4D5A52]">Everything about it is removed, including your guests' details.</p>
          <Button variant="danger" busy={busy === 'delete'} onClick={remove}>Delete wedding</Button>
        </Card>
      </div>
    </div>
  );
}
