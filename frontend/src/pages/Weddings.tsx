import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ChevronRight, Plus } from 'lucide-react';
import { api, getSession } from '../api';
import { Logo, SignOut } from '../components/AppShell';
import { AssistantConcierge } from '../components/AssistantDrawer';
import { Button, Choice, Empty, Input, Loading, Modal, Notice, PageTitle } from '../components/kit';
import { SOURCES, SOURCE_HINT, niceDays, useAction, useLoad } from '../lib';
import type { GuestSource } from '../types';

export default function Weddings() {
  const navigate = useNavigate();
  const { data, error, reload } = useLoad(api.weddings, []);
  const { busy, run } = useAction();
  const [params, setParams] = useSearchParams();
  const [adding, setAdding] = useState(false);
  const opening = params.has('add'); // the chatbot links straight to the form
  useEffect(() => { if (opening) { setAdding(true); setParams({}, { replace: true }); } }, [opening, setParams]);
  const [couple, setCouple] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [source, setSource] = useState<GuestSource>('ask');

  const create = () => run('create', async () => {
    const w = await api.createWedding({ name: `${couple.trim()} wedding`, coupleOrFamilyNames: couple.trim(), startDate: from, endDate: to || from, organizerName: getSession()!.user.name, guestSource: source });
    navigate(`/app/weddings/${w.weddingId}`);
  });
  const sample = () => run('sample', async () => navigate(`/app/weddings/${(await api.createSample()).weddingId}`));
  const add = <Button onClick={() => setAdding(true)}><Plus className="h-5 w-5" aria-hidden />Add a wedding</Button>;

  return (
    <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
      <header className="mb-8 flex items-center justify-between"><Link to="/"><Logo /></Link><SignOut /></header>
      <PageTitle title="My weddings">{data && data.length > 0 && add}</PageTitle>
      {error && <Notice tone="bad" action={<Button size="sm" variant="secondary" onClick={reload}>Try again</Button>}>{error}</Notice>}
      {!data && !error && <Loading />}
      {data?.length === 0 && (
        <Empty title="Start with your wedding" hint="All we need is the couple's names and the date. Or look around a sample wedding with 400 guests first.">
          {add}
          <Button variant="secondary" busy={busy === 'sample'} onClick={sample}>Open a sample wedding</Button>
        </Empty>
      )}
      <ul className="space-y-3">
        {data?.map((w) => (
          <li key={w.weddingId}>
            <Link to={`/app/weddings/${w.weddingId}`} className="flex items-center justify-between gap-4 rounded-2xl border border-[#E4DEC9] bg-white p-5 hover:border-[#C6A66A]">
              <span><span className="font-display block text-2xl font-semibold">{w.name}</span><span className="text-base text-[#4D5A52]">{niceDays(w.startDate, w.endDate)}</span></span>
              <ChevronRight className="h-6 w-6 shrink-0 text-[#9F7B38]" aria-hidden />
            </Link>
          </li>
        ))}
      </ul>
      {data && data.length > 0 && <Button variant="ghost" size="sm" className="mt-5" busy={busy === 'sample'} onClick={sample}>Add a sample wedding to try things out</Button>}

      <Modal open={adding} onClose={() => setAdding(false)} title="Add a wedding">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void create(); }}>
          <Input label="Names of the couple" placeholder="Priya & Arun" required minLength={2} maxLength={100} value={couple} onChange={(e) => setCouple(e.target.value)} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="First day" type="date" required value={from} onChange={(e) => { setFrom(e.target.value); if (to && to < e.target.value) setTo(e.target.value); }} />
            <Input label="Last day" type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} hint="Leave empty for a one-day wedding" />
          </div>
          <div>
            <Choice label="How will you know who is coming?" value={source} options={SOURCES} onChange={setSource} />
            <p className="mt-2 text-sm text-[#5C6860]">{SOURCE_HINT[source]} You can change this later.</p>
          </div>
          <Button type="submit" size="lg" className="w-full" busy={busy === 'create'}>Add wedding</Button>
        </form>
      </Modal>
      <AssistantConcierge onMutated={reload} />
    </div>
  );
}
