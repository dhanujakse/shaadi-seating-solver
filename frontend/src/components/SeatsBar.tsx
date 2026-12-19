/** Says, right where the organizer changes something, that seats no longer fit the guest list, and puts it right. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Armchair, Loader2, X } from 'lucide-react';
import { api } from '../api';
import { count, useAction } from '../lib';
import type { EventRow, PlanResult, SeatChange } from '../types';
import { useWorkspace } from './AppShell';
import { Button, useTalk } from './kit';

export const seatsToChange = (row: EventRow) => row.plan?.changeCount ?? 0;

/** The people whose seat does not fit any more, and why. */
export function ChangeList({ changes, total, first = 2 }: { changes: SeatChange[]; total: number; first?: number }) {
  const line = (c: SeatChange) => <li key={c.guestId}>{c.text}</li>;
  return (
    <>
      <ul className="space-y-0.5">{changes.slice(0, first).map(line)}</ul>
      {total > first && (
        <details className="mt-1">
          <summary className="cursor-pointer underline underline-offset-4">And {total - first} more</summary>
          <ul className="mt-1 max-h-48 space-y-0.5 overflow-y-auto">{changes.slice(first).map(line)}{total > changes.length && <li>…and {total - changes.length} others.</li>}</ul>
        </details>
      )}
    </>
  );
}

/** One bar for every event whose seats need attention. Stays in view while the page scrolls. */
export default function SeatsBar({ first }: { first?: string }) {
  const { overview, isCouple } = useWorkspace();
  if (isCouple) return null;
  const rows = [...overview.events].sort((a, b) => Number(b.event.eventId === first) - Number(a.event.eventId === first));
  return (
    <div className="no-print sticky top-[4.25rem] z-20 mb-4 max-h-[45dvh] space-y-3 overflow-y-auto empty:hidden" aria-live="polite">
      {rows.map((row) => <EventBar key={row.event.eventId} row={row} />)}
    </div>
  );
}

function EventBar({ row: { event, plan } }: { row: EventRow }) {
  const { overview, reload } = useWorkspace();
  const { ask } = useTalk();
  const { busy, run } = useAction();
  const [step, setStep] = useState('');
  const [done, setDone] = useState<{ result: PlanResult; freed: number } | null>(null);
  if (!plan) return null;
  const id = event.eventId;
  const changes = plan.changes ?? [];
  const total = plan.changeCount ?? 0;
  const short = plan.problems.find((p) => p.canAutoFix) ?? done?.result.problems.find((p) => p.canAutoFix);
  const planned = done && (done.result.status === 'OPTIMAL' || done.result.status === 'FEASIBLE');
  const unpublished = event.publishedVersion > 0 && plan.changedSincePublish && plan.canPublish;

  const rearrange = (everyone = false) => run('plan', async () => {
    const freed = changes.filter((c) => c.code === 'NOT_COMING' || c.code === 'NO_REPLY').length;
    setStep('Getting ready');
    try {
      if (short) await api.fixRoom(id);
      setDone({ result: await api.makePlan(id, !everyone, undefined, setStep), freed });
      await reload();
    } finally {
      setStep('');
    }
  });
  const publish = async () => {
    if (await ask({ title: `Publish the changes for ${event.name}?`, text: 'The couple will see the new seats instead of the old ones.', yes: 'Publish' }))
      await run('publish', async () => { await api.publish(id); setDone(null); await reload(); }, 'Published. The couple can see the new seats.');
  };
  const see = <Link to={`/app/weddings/${overview.wedding.weddingId}/events/${id}/seating`} className="inline-flex min-h-9 items-center rounded-xl px-3 text-sm font-medium underline underline-offset-4">See the room</Link>;
  const publishButton = unpublished && total === 0 && <Button size="sm" variant="gold" busy={busy === 'publish'} onClick={publish}>Publish the changes</Button>;

  if (step) return <Bar tone="busy" title={`${event.name}: ${step}`}><p>This usually takes a few seconds.</p></Bar>;

  if (total > 0 || (done && !planned)) return (
    <Bar
      tone="wait" title={total > 0 ? `${event.name}: ${count(total, 'seat needs', 'seats need')} to change` : `${event.name}: the seats could not be rearranged`}
      actions={<>
        <Button className="blink" onClick={() => rearrange()}><Armchair className="h-5 w-5" aria-hidden />{short ? 'Add chairs and rearrange' : 'Rearrange the seats'}</Button>
        {total > 0 && changes.every((c) => c.code === 'NEW_NEEDS') && <Button size="sm" variant="ghost" busy={busy === 'keep'} onClick={() => run('keep', async () => { await api.keepSeats(id); await reload(); }, 'Everyone stays where they are.')}>Leave them where they are</Button>}
        {see}
      </>}
    >
      {short && <p className="font-semibold">{short.message}</p>}
      {(plan.warnings ?? []).map((w) => <p key={w} className="font-semibold">{w}</p>)}
      <ChangeList changes={changes} total={total} />
    </Bar>
  );

  if (done && planned) {
    const { newlySeated, movedGuests, stillOpen } = done.result;
    return (
      <Bar tone="good" title={`${event.name}: the seats are up to date`} onClose={() => setDone(null)} actions={<>{publishButton}{stillOpen.length > 0 && <Button size="sm" variant="secondary" onClick={() => rearrange(true)}>Let everyone move</Button>}{see}</>}>
        <ul className="space-y-0.5">
          {newlySeated.slice(0, 3).map((g) => <li key={g.guestId}>{g.name} now sits at {g.toTable}.</li>)}
          {newlySeated.length > 3 && <li>{newlySeated.length - 3} more people got a seat.</li>}
          {movedGuests.slice(0, 3).map((g) => <li key={g.guestId}>{g.name} moved from {g.fromTable} to {g.toTable}.</li>)}
          {movedGuests.length > 3 && <li>{movedGuests.length - 3} more people moved.</li>}
          {done.freed > 0 && <li>{count(done.freed, 'chair is', 'chairs are')} free again.</li>}
          {movedGuests.length === 0 && <li>Nobody who already had a seat was moved.</li>}
          {stillOpen.length > 0 && <li className="pt-1 font-semibold">Not possible without moving other people:</li>}
          {stillOpen.slice(0, 3).map((s) => <li key={s}>{s}</li>)}
          {unpublished && <li className="pt-1">The couple still sees the old plan.</li>}
        </ul>
      </Bar>
    );
  }

  if (unpublished) return <Bar tone="wait" title={`${event.name}: the couple still sees the old plan`} actions={<>{publishButton}{see}</>} />;
  return null;
}

const LOOK = { wait: 'border-[#E3CE9E] bg-[#F8EFD9] text-[#674A12]', good: 'border-[#CBD8C6] bg-[#E9F0E6] text-[#193B2D]', busy: 'border-[#D3D8E8] bg-[#EEF0F6] text-[#3B4468]' };

function Bar({ tone, title, children, actions, onClose }: { tone: keyof typeof LOOK; title: string; children?: React.ReactNode; actions?: React.ReactNode; onClose?: () => void }) {
  return (
    <section className={`rounded-2xl border p-4 text-base shadow-[0_10px_24px_-16px_rgba(16,41,31,0.5)] ${LOOK[tone]}`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-64">
          <p className="flex items-center gap-2 text-lg font-semibold">{tone === 'busy' && <Loader2 className="h-5 w-5 animate-spin" aria-hidden />}{title}</p>
          {children}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        {onClose && <button type="button" aria-label="Close" onClick={onClose} className="cursor-pointer self-start rounded-full p-2 hover:bg-white"><X className="h-5 w-5" /></button>}
      </div>
    </section>
  );
}
