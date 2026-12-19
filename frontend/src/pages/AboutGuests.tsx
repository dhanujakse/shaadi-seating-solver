/** Asked once the names are in: who each family is to the couple, and where anybody would like to sit. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check as Tick, Loader2 } from 'lucide-react';
import { api } from '../api';
import { useWorkspace } from '../components/AppShell';
import Character from '../components/Character';
import { Button, Card, Choice, Empty, Input, Loading, Notice, PageTitle, Select, useTalk } from '../components/kit';
import { count, messageOf, useLoad } from '../lib';
import { familyOf, kindOf } from '../room';
import { CLOSE_FAMILY, type Guest, type GuestDetails } from '../types';

const WISHES = [['preferNearRestroom', 'Restroom'], ['preferNearEntrance', 'Entrance'], ['preferNearStage', 'Stage']] as const;
/** What has been said about this family: close family, a group, or nothing yet. */
const relationOf = (family: Guest[]) => (family.some((g) => g.isCloseFamily) ? CLOSE_FAMILY : family.find((g) => !['', 'family'].includes(g.category.trim().toLowerCase()))?.category ?? null);
const asDetails = (relation: string): Omit<GuestDetails, 'guestId'> => (relation === CLOSE_FAMILY ? { isCloseFamily: true, category: 'Family' } : { isCloseFamily: false, category: relation });

/** "Meera: restroom, wheelchair", so a closed card still shows what was chosen. */
const wishesOf = (family: Guest[]) => family.map((g) => {
  const chosen = [...WISHES.filter(([field]) => g.comfortPreferences[field]).map(([, label]) => label.toLowerCase()), ...(g.requiresAccessibleSeat ? ['wheelchair'] : [])];
  return chosen.length ? `${g.name}: ${chosen.join(', ')}` : '';
}).filter(Boolean).join('. ');

/** Keeps every tap on screen at once and sends them together a moment later. */
function useDetails(weddingId: string, onSaved: () => void) {
  const { say } = useTalk();
  const loaded = useLoad(() => api.guests(weddingId), [weddingId]);
  const [edits, setEdits] = useState<Map<string, GuestDetails>>(new Map());
  const [saving, setSaving] = useState(false);
  const waiting = useRef(new Map<string, GuestDetails>());
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const running = useRef<Promise<boolean> | null>(null);

  const flush = useCallback((): Promise<boolean> => {
    clearTimeout(timer.current);
    running.current ??= (async () => {
      try {
        while (waiting.current.size) {
          const part = [...waiting.current.values()].slice(0, 200);
          part.forEach((d) => waiting.current.delete(d.guestId));
          try {
            await api.tellAbout(weddingId, part);
          } catch (err) {
            part.forEach((d) => waiting.current.set(d.guestId, { ...d, ...waiting.current.get(d.guestId) })); // keep it for the next try
            throw err;
          }
        }
        onSaved();
        return true;
      } catch (err) {
        say(messageOf(err), 'bad');
        return false;
      } finally {
        running.current = null;
        setSaving(false);
      }
    })();
    return running.current;
  }, [weddingId, onSaved, say]);

  const tell = useCallback((updates: GuestDetails[]) => {
    for (const u of updates) waiting.current.set(u.guestId, { ...waiting.current.get(u.guestId), ...u });
    setEdits((old) => { const next = new Map(old); for (const u of updates) next.set(u.guestId, { ...next.get(u.guestId), ...u }); return next; });
    setSaving(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), 600);
  }, [flush]);
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => { if (waiting.current.size) e.preventDefault(); };
    window.addEventListener('beforeunload', warn);
    return () => { window.removeEventListener('beforeunload', warn); if (waiting.current.size) void flush(); };
  }, [flush]);

  const guests = useMemo(() => loaded.data?.map((g): Guest => {
    const e = edits.get(g.guestId);
    if (!e) return g;
    const { category = g.category, isCloseFamily = g.isCloseFamily, requiresAccessibleSeat = g.requiresAccessibleSeat, guestId: _, ...wishes } = e;
    return { ...g, category, isCloseFamily, requiresAccessibleSeat, comfortPreferences: { ...g.comfortPreferences, ...wishes } };
  }) ?? null, [loaded.data, edits]);
  return { guests, error: loaded.error, again: loaded.reload, tell, flush, saving };
}

export default function AboutGuests() {
  const { overview, reload } = useWorkspace();
  const { wedding } = overview;
  const navigate = useNavigate();
  const saved = useCallback(() => void reload(), [reload]);
  const { guests, error, again, tell, flush, saving } = useDetails(wedding.weddingId, saved);
  const [all, setAll] = useState(false);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(20);
  const [rest, setRest] = useState('');
  const families = useMemo(() => {
    const by = new Map<string, Guest[]>();
    for (const g of guests ?? []) by.set(familyOf(g), [...(by.get(familyOf(g)) ?? []), g]);
    return by;
  }, [guests]);
  const open = [...families].filter(([, f]) => !relationOf(f)).map(([k]) => k);
  // A family stays on screen after it has been answered, so that nothing jumps away under your finger
  const [start, setStart] = useState<string[] | null>(null);
  useEffect(() => { if (guests && !start) setStart(open); });

  if (error && !guests) return <Notice tone="bad" action={<Button size="sm" variant="secondary" onClick={again}>Try again</Button>}>{error}</Notice>;
  if (!guests || !start) return <Loading />;
  const base = `/app/weddings/${wedding.weddingId}`;
  if (!guests.length) return <><PageTitle title="Who are your guests?" /><Empty title="Your guest list is empty" hint="Add your guests first. Then we ask who they are."><Button onClick={() => navigate(`${base}/guests`)}>Go to Guests</Button></Empty></>;

  const groups = [...new Set([...wedding.customGroupLabels, ...guests.map((g) => g.category)])].filter((c) => !['', 'family'].includes(c.trim().toLowerCase()));
  const relations = [{ value: CLOSE_FAMILY, label: 'Close family' }, ...groups.map((value) => ({ value, label: value }))];
  const needle = search.trim().toLowerCase();
  const listed = [...families].filter(([k, f]) => (all || needle || start.includes(k)) && (!needle || f.some((g) => `${g.name} ${g.familyGroupName ?? ''}`.toLowerCase().includes(needle))));
  const tellFamily = (family: Guest[], relation: string) => tell(family.map((g) => ({ guestId: g.guestId, ...asDetails(relation) })));
  const done = families.size - open.length;

  return (
    <>
      <PageTitle title="Who are your guests?" hint="Tap once for each family. We use it to find good seats: close family and VIP guests sit near the stage." />
      <Card className="mb-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-lg font-semibold" role="status">{open.length ? `${done} of ${count(families.size, 'family', 'families')} done` : 'You have told us about everyone'}</p>
          <span className="flex items-center gap-1.5 text-sm text-[#5C6860]">{saving ? <><Loader2 className="h-4 w-4 animate-spin" aria-hidden />Saving…</> : <><Tick className="h-4 w-4" aria-hidden />Saved</>}</span>
        </div>
        <div className="mt-3 h-2.5 overflow-hidden rounded-full bg-[#EFE9DB]" aria-hidden><div className="h-full bg-[#2F6B4F] transition-[width]" style={{ width: `${(100 * done) / families.size}%` }} /></div>
        {open.length > 1 && (
          <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (rest) { tell(open.flatMap((k) => families.get(k)!.map((g) => ({ guestId: g.guestId, ...asDetails(rest) })))); setRest(''); } }}>
            <div className="min-w-52"><Select label={`The other ${open.length} families are all`} value={rest} onChange={(e) => setRest(e.target.value)}><option value="">Choose</option>{relations.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}</Select></div>
            <Button type="submit" variant="secondary" disabled={!rest}>Set for all {open.length}</Button>
          </form>
        )}
      </Card>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <div className="min-w-56 flex-1"><Input type="search" aria-label="Search guests" placeholder="Search by name or family" value={search} onChange={(e) => { setSearch(e.target.value); setShown(20); }} /></div>
        <Button variant="secondary" aria-pressed={all} onClick={() => { setAll(!all); setStart(open); setShown(20); }}>{all ? 'Show only who is left' : 'Show everyone'}</Button>
      </div>

      {listed.length === 0 && <p className="py-6 text-center text-base">{needle ? 'Nobody matches.' : 'Nobody is left. Choose “Show everyone” to change something.'}</p>}
      <ul className="space-y-4">
        {listed.slice(0, shown).map(([key, family]) => {
          const title = family[0].familyGroupName ?? family[0].name;
          return (
            <li key={key} aria-label={title}>
              <Card>
                <h2 className="text-2xl font-semibold">{title}{family.length > 1 && <span className="text-base font-normal text-[#4D5A52]">, {family.length} people</span>}</h2>
                <div className="mt-3"><Choice label="Who are they to the couple?" value={relationOf(family)} options={relations} onChange={(r) => tellFamily(family, r)} /></div>
                <details className="mt-4">
                  <summary className="min-h-9 cursor-pointer py-1.5 text-base"><span className="font-semibold">Where would they like to sit?</span> <span className="text-[#5C6860]">{wishesOf(family) || 'Near the restroom, entrance or stage, or a wheelchair place. Only if needed.'}</span></summary>
                  <ul className="divide-y divide-[#EFE9DB]">
                  {family.map((g) => (
                    <li key={g.guestId} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
                      <Character guest={g} size={36} />
                      <span className="min-w-0 flex-1 basis-36 text-base"><strong className="font-semibold">{g.name}</strong> <span className="text-[#5C6860]">{kindOf(g)}</span></span>
                      <span className="flex flex-wrap gap-2">
                        {WISHES.map(([field, label]) => <Toggle key={field} name={g.name} label={label} on={!!g.comfortPreferences[field]} onChange={(on) => tell([{ guestId: g.guestId, [field]: on }])} />)}
                        <Toggle name={g.name} label="Uses a wheelchair" on={g.requiresAccessibleSeat} onChange={(on) => tell([{ guestId: g.guestId, requiresAccessibleSeat: on }])} />
                      </span>
                    </li>
                  ))}
                  </ul>
                </details>
              </Card>
            </li>
          );
        })}
      </ul>
      {listed.length > shown && <Button variant="secondary" className="mt-4" onClick={() => setShown(shown + 40)}>Show more ({listed.length - shown} left)</Button>}
      <div className="mt-6"><Button size="lg" onClick={async () => { if (await flush()) navigate(base); }}>{open.length ? 'Continue later' : 'Done'}</Button></div>
    </>
  );
}

function Toggle({ name, label, on, onChange }: { name: string; label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" aria-pressed={on} aria-label={`${name}: ${label}`} onClick={() => onChange(!on)} className={`inline-flex min-h-10 cursor-pointer items-center gap-1 rounded-full border px-3.5 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9F7B38] ${on ? 'border-[#193B2D] bg-[#193B2D] text-white' : 'border-[#CFC7B2] bg-white hover:bg-[#F2ECE0]'}`}>
      {on && <Tick className="h-4 w-4" aria-hidden />}{label}
    </button>
  );
}
