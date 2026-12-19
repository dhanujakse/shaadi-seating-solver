import { Link } from 'react-router-dom';
import { ArrowRight, Check as Tick, Copy, RefreshCw, UtensilsCrossed } from 'lucide-react';
import { useWorkspace } from '../components/AppShell';
import ListedTwice from '../components/ListedTwice';
import SeatsBar from '../components/SeatsBar';
import { Badge, Button, Card, Empty, PageTitle } from '../components/kit';
import { copyText, count, niceDate, niceDays, niceTime, useAction } from '../lib';
import type { EventRow } from '../types';

export default function WeddingHome() {
  const { overview, isCouple, reload } = useWorkspace();
  const { busy, run } = useAction();
  const { wedding, steps, events } = overview;
  const next = steps.find((s) => !s.done);
  const base = `/app/weddings/${wedding.weddingId}`;

  return (
    <>
      <PageTitle title={isCouple ? `Welcome, ${wedding.coupleOrFamilyNames ?? ''}` : 'Home'} hint={niceDays(wedding.startDate, wedding.endDate)}>
        <Button variant="secondary" size="sm" busy={busy === 'refresh'} onClick={() => run('refresh', reload)}><RefreshCw className="h-4 w-4" aria-hidden />Refresh</Button>
      </PageTitle>

      <SeatsBar />
      <ListedTwice onChanged={reload} />
      {!isCouple && next && (
        <section className="mb-8 rounded-2xl bg-[#193B2D] p-6 text-white sm:p-7">
          <p className="text-base text-[#DCE5D9]">Your next step</p>
          <h2 className="mt-1 text-3xl font-semibold">{next.title}</h2>
          <p className="mt-1 text-base text-[#DCE5D9]">{next.hint}</p>
          <Link to={next.link} className="mt-5 inline-flex min-h-12 items-center gap-2 rounded-xl bg-[#C6A66A] px-6 py-3 text-lg font-semibold text-[#10291F] hover:bg-[#D6B87D]">Go <ArrowRight className="h-5 w-5" aria-hidden /></Link>
        </section>
      )}

      <div className={isCouple ? '' : 'grid items-start gap-8 lg:grid-cols-[1fr_300px]'}>
        <section className="space-y-5">
          {events.length === 0 && <Empty title="No events yet" hint={isCouple ? 'Your organizer will add your events here.' : 'Add your reception, Sangeet or ceremony to begin.'} />}
          {events.map((row) => <EventCard key={row.event.eventId} row={row} base={base} isCouple={isCouple} />)}
        </section>
        {!isCouple && (
          <section>
            <h2 className="mb-3 text-2xl font-semibold">Your checklist</h2>
            <ol className="space-y-1">
              {steps.map((s) => (
                <li key={s.key}>
                  <Link to={s.link} className="flex items-center gap-3 rounded-xl px-2 py-2.5 text-base hover:bg-[#E9F0E6]">
                    <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2 ${s.done ? 'border-[#193B2D] bg-[#193B2D] text-white' : 'border-[#BDB49B]'}`}>{s.done && <Tick className="h-4 w-4" aria-hidden />}</span>
                    <span className={s.done ? 'text-[#5C6860]' : 'font-semibold'}>{s.title}<span className="sr-only">{s.done ? ' (done)' : ' (to do)'}</span></span>
                  </Link>
                </li>
              ))}
            </ol>
          </section>
        )}
      </div>
    </>
  );
}

function EventCard({ row, base, isCouple }: { row: EventRow; base: string; isCouple: boolean }) {
  const { event, people, ages, accessible, vehicles, plan } = row;
  const total = people.confirmed + people.waiting + people.declined;
  const share = (n: number) => `${total ? (100 * n) / total : 0}%`;
  const to = `${base}/events/${event.eventId}`;
  const wheels = vehicles.cars + vehicles.twoWheelers + vehicles.buses + vehicles.vans;
  return (
    <Card>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-3xl font-semibold">{event.name}</h2>
          <p className="text-base text-[#4D5A52]">{niceDate(event.date)}, {niceTime(event.startTime)}</p>
        </div>
        {event.publishedVersion > 0 ? <Badge tone={plan?.changedSincePublish ? 'wait' : 'good'}>{plan?.changedSincePublish ? 'Changed since you published' : 'Seating plan published'}</Badge>
          : <Badge>{!isCouple && plan && plan.seated > 0 ? 'Seating plan ready to review' : 'No seating plan yet'}</Badge>}
      </div>

      <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-[#EFE9DB]" aria-hidden>
        <span className="bg-[#2F6B4F]" style={{ width: share(people.confirmed) }} />
        <span className="bg-[#E0B455]" style={{ width: share(people.waiting) }} />
        <span className="bg-[#C9857C]" style={{ width: share(people.declined) }} />
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3">
        {([['Coming', people.confirmed, 'bg-[#2F6B4F]'], ['No reply yet', people.waiting, 'bg-[#E0B455]'], ['Not coming', people.declined, 'bg-[#C9857C]']] as const).map(([label, n, dot]) => (
          <div key={label}>
            <dt className="flex items-center gap-1.5 text-sm text-[#4D5A52]"><span className={`h-2.5 w-2.5 rounded-full ${dot}`} aria-hidden />{label}</dt>
            <dd className="font-display text-4xl font-semibold">{n}</dd>
          </div>
        ))}
      </dl>
      {people.confirmed > 0 && (accessible.needed > 0 || wheels > 0) && <p className="mt-3 text-base text-[#4D5A52]">{[accessible.needed && `${accessible.needed} ${accessible.needed === 1 ? 'needs' : 'need'} a wheelchair-friendly seat`, wheels && count(wheels, 'vehicle')].filter(Boolean).join(', ')}.</p>}
      {people.confirmed + people.waiting > 0 && <Food row={row} />}

      <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-[#EFE9DB] pt-4 text-base">
        {isCouple
          ? event.publishedVersion > 0 ? <Link className="font-semibold underline decoration-[#C6A66A] underline-offset-4" to={`${to}/plan`}>See the seating plan</Link> : <span className="text-[#4D5A52]">You will see the seating plan here when your organizer publishes it.</span>
          : (
            <>
              <span className="flex-1 basis-56">{row.totalSeats === 0 ? 'No tables yet.' : `${Math.min(plan?.seated ?? 0, row.toSeat)} of ${row.toSeat} guests have a seat. ${count(row.totalSeats, 'chair')} in the room.`}</span>
              <Link className="font-semibold underline decoration-[#C6A66A] underline-offset-4" to={`${to}/seating`}>Open seating</Link>
            </>
          )}
      </div>
    </Card>
  );
}

/** How many people to cook for, so that nothing is wasted and nobody goes without. */
function Food({ row: { event, ages, agesWaiting } }: { row: EventRow }) {
  const { run } = useAction();
  const adults = ages.adult + ages.elderly;
  const more = agesWaiting ? { adults: agesWaiting.adult + agesWaiting.elderly, kids: agesWaiting.child } : { adults: 0, kids: 0 };
  const total = adults + ages.child;
  const most = total + more.adults + more.kids;
  const both = (a: number, k: number) => `${count(a, 'adult')} and ${count(k, 'child', 'children')}`;
  const sure = `${count(total, 'person', 'people')}: ${both(adults, ages.child)}${ages.elderly ? ` (${ages.elderly} of the adults ${ages.elderly === 1 ? 'is a senior' : 'are seniors'})` : ''}.`;
  const open = most > total ? `${count(most - total, 'person has', 'people have')} not replied yet. If they all come: ${count(most, 'person', 'people')}, ${both(adults + more.adults, ages.child + more.kids)}.` : '';
  const text = [`${event.name}, ${niceDate(event.date)}, ${niceTime(event.startTime)}`, `Food for ${sure}`, open].filter(Boolean).join('\n');
  return (
    <section aria-label={`Food for ${event.name}`} className="mt-5 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-xl bg-[#F8F5ED] p-4">
      <UtensilsCrossed className="h-6 w-6 shrink-0 text-[#9F7B38]" aria-hidden />
      <div className="min-w-0 flex-1 basis-64 text-base">
        <p><strong>Food for {count(total, 'person', 'people')}:</strong> {sure.slice(sure.indexOf(':') + 2)}</p>
        {open && <p className="text-[#4D5A52]">{open}</p>}
      </div>
      <Button size="sm" variant="secondary" onClick={() => run('copy', () => copyText(text), 'Copied. Paste it in a message to your caterer.')}><Copy className="h-4 w-4" aria-hidden />Copy for the caterer</Button>
    </section>
  );
}
