import { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { Download, Printer } from 'lucide-react';
import { api } from '../api';
import { EventTabs, useEventRow, useWorkspace } from '../components/AppShell';
import { Badge, Button, Choice, Empty, Input, Loading, Notice, PageTitle } from '../components/kit';
import { count, niceDate, niceMoment, niceTime, useAction, useLoad } from '../lib';

/** The finished plan as a list: find a name, print it for the door, or download it. */
export default function Plan() {
  const { overview, isCouple } = useWorkspace();
  const row = useEventRow();
  const eventId = row?.event.eventId ?? '';
  const [published, setPublished] = useState(isCouple);
  const { busy, run } = useAction();
  const { data, error } = useLoad(() => api.planSheet(eventId, published), [eventId, published]);
  const [search, setSearch] = useState('');
  const [by, setBy] = useState<'table' | 'name'>('table');
  if (!row) return <Navigate to={`/app/weddings/${overview.wedding.weddingId}`} replace />;

  const needle = search.trim().toLowerCase();
  const match = (name: string, family: string | null) => !needle || `${name} ${family ?? ''}`.toLowerCase().includes(needle);
  const tables = (data?.tables ?? []).map((t) => ({ ...t, guests: t.guests.filter((g) => match(g.name, g.family)) })).filter((t) => t.guests.length);
  const names = tables.flatMap((t) => t.guests.map((g) => ({ ...g, table: t.label }))).sort((a, b) => a.name.localeCompare(b.name));

  return (
    <>
      <PageTitle title={`${row.event.name} seating plan`} hint={data ? `${niceDate(data.event.date)}, ${niceTime(data.event.startTime)}${data.venue ? `, ${data.venue.name}` : ''}. ${count(data.seated, 'guest')} seated.` : undefined}>
        <Button variant="secondary" disabled={!data?.seated} busy={busy === 'csv'} onClick={() => run('csv', () => api.downloadPlan(eventId, published, `${row.event.name} seating plan`), 'Downloaded. It opens in Excel.')}><Download className="h-5 w-5" aria-hidden />Download for Excel</Button>
        <Button disabled={!data?.seated} onClick={() => window.print()}><Printer className="h-5 w-5" aria-hidden />Print</Button>
      </PageTitle>
      <EventTabs page="plan" />
      <div className="no-print mb-6 flex flex-wrap items-end gap-5">
        {!isCouple && row.event.publishedVersion > 0 && <Choice label="Show" value={published ? 'published' : 'working'} options={[{ value: 'working', label: 'The latest changes' }, { value: 'published', label: 'What is published' }]} onChange={(v) => setPublished(v === 'published')} />}
        <Choice label="List by" value={by} options={[{ value: 'table', label: 'Table' }, { value: 'name', label: 'Name, A to Z' }]} onChange={setBy} />
        <div className="w-full sm:w-64"><Input type="search" label="Find a guest" placeholder="Type a name" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      </div>
      {data && !data.published && !isCouple && <div className="no-print mb-5"><Notice tone="wait">These are your latest changes. The couple only sees a plan after you publish it.</Notice></div>}
      {data?.publishedAt && published && <p className="mb-4 text-base text-[#4D5A52]">Published {niceMoment(data.publishedAt)}</p>}
      {error && <Notice tone={isCouple ? 'info' : 'bad'}>{error}</Notice>}
      {!data && !error && <Loading />}
      {data && data.seated === 0 && <Empty title="Nobody has a seat yet" hint="Make the seating plan first, then come back to print it." />}
      {data && data.seated > 0 && tables.length === 0 && <p className="text-base">Nobody matches “{search}”.</p>}

      {data && data.seated > 0 && !!data.restrooms?.length && (
        <section className="print-keep mb-4 rounded-2xl border border-[#C4D0E6] bg-[#EEF2FA] p-4 text-base">
          <h2 className="text-xl font-semibold">Restrooms</h2>
          <ul className="mt-1 space-y-1">{data.restrooms.map((r) => <li key={r.label}><strong>{r.label}</strong>{r.wheelchairFriendly && <> <Badge tone="info">♿︎ Wheelchair-friendly</Badge></>} closest to {r.closest.join(', ')}</li>)}</ul>
        </section>
      )}

      {by === 'table' ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 print:grid-cols-3 print:gap-3">
          {tables.map((t) => (
            <section key={t.objectId} className="print-keep rounded-2xl border border-[#E4DEC9] bg-white p-4">
              <h2 className="flex items-baseline justify-between text-xl font-semibold">{t.label}<span className="font-sans text-sm font-normal text-[#5C6860]">{t.guests.length} of {t.capacity}</span></h2>
              <ol className="mt-2 space-y-1">{t.guests.map((g) => <li key={g.seat} className="flex justify-between gap-2 text-base">{g.name}{g.accessible && <Badge tone="info">♿︎</Badge>}</li>)}</ol>
            </section>
          ))}
        </div>
      ) : (
        <ul className="rounded-2xl border border-[#E4DEC9] bg-white p-4 sm:columns-2 lg:columns-3 print:columns-3">
          {names.map((g) => <li key={g.seat + g.name} className="flex break-inside-avoid justify-between gap-3 border-b border-[#F2ECE0] py-1.5 text-base"><span>{g.name}</span><strong className="whitespace-nowrap">{g.table}</strong></li>)}
        </ul>
      )}
    </>
  );
}
