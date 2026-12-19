/** The checklist of seating rules: what always holds, what we try for, and the organizer's own rules. */
import { useState } from 'react';
import { Lock, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { count, useAction } from '../lib';
import { familyOf } from '../room';
import { CLOSE_FAMILY, type EventItem, type Guest, type Level, type Place, type Priorities, type Room, type RuleSide, type SeatRule } from '../types';
import { Badge, Button, Choice, Modal, Notice, Select } from './kit';

export const STANDARD: Priorities = { familyTogether: 'normal', warmSeats: 'normal', shortWalk: 'normal', hostsNearStage: 'normal', keepSeats: 'normal' };
const ALWAYS = ['Everyone who is coming gets one chair of their own.', 'Wheelchair users get a wheelchair-friendly chair.', 'A chair you reserve is kept for that guest.', 'People who must not share a table never do.', 'No table gets more people than it has chairs.'];
const TRY: [keyof Priorities, string][] = [['familyTogether', 'Families sit together'], ['hostsNearStage', 'Close family and VIP guests near the stage'], ['shortWalk', 'Easy, calm places for seniors'], ['warmSeats', 'Warm seats for seniors'], ['keepSeats', 'People keep the seat they have']];
const PLACES: Record<Place, string> = { stage: 'the stage', entrance: 'the entrance', restroom: 'a restroom' };
const KINDS: { value: SeatRule['kind']; label: string }[] = [{ value: 'near', label: 'Sit near a place' }, { value: 'apart', label: 'Never share a table' }, { value: 'together', label: 'Share a table' }, { value: 'table', label: 'Have a table to themselves' }];

const key = (s: RuleSide) => `${s.kind}:${s.value}`;
const side = (text: string): RuleSide => ({ kind: text.startsWith('family:') ? 'family' : 'group', value: text.slice(text.indexOf(':') + 1) });

function useSides(guests: Guest[], labels: string[]) {
  const families = new Map<string, { name: string; n: number }>();
  for (const g of guests) { const f = families.get(familyOf(g)); families.set(familyOf(g), { name: f?.name ?? g.familyGroupName ?? g.name, n: (f?.n ?? 0) + 1 }); }
  const groups = [...new Set([...labels, ...guests.map((g) => g.category)])].filter((c) => !['', 'family'].includes(c.trim().toLowerCase()));
  const nameOf = (s: RuleSide) => (s.kind === 'family' ? families.get(s.value)?.name ?? 'A family that has left the list' : s.value === CLOSE_FAMILY ? 'Close family' : s.value);
  return { families: [...families].sort((a, b) => a[1].name.localeCompare(b[1].name)), groups, nameOf };
}

/** A rule as a sentence. */
function inWords(r: SeatRule, nameOf: (s: RuleSide) => string, room: Room): string {
  const who = nameOf(r.who);
  if (r.kind === 'near') return `${who} sit near ${PLACES[r.place!]}.`;
  if (r.kind === 'table') return `Only ${who} sit at ${room.objects.find((o) => o.objectId === r.tableId)?.label ?? 'a table that is no longer in the room'}.`;
  return `${who} and ${nameOf(r.other!)} ${r.kind === 'apart' ? 'never share a table' : 'share a table'}.`;
}

export function OwnRules({ event, guests, labels, room }: { event: EventItem; guests: Guest[]; labels: string[]; room: Room }) {
  const { nameOf } = useSides(guests, labels);
  return <ul className="mt-2 list-disc space-y-1 pl-5 text-base empty:hidden">{(event.rules ?? []).map((r) => <li key={r.ruleId}>{inWords(r, nameOf, room)}</li>)}</ul>;
}

export default function SeatingRules({ open, event, others, guests, labels, room, thenPlan, onClose, onSaved }: {
  open: boolean; event: EventItem; others: EventItem[]; guests: Guest[]; labels: string[]; room: Room; thenPlan: boolean; onClose: () => void; onSaved: (plan: boolean) => Promise<void>;
}) {
  return <Modal open={open} onClose={onClose} title={thenPlan ? 'Check the rules first' : 'Your seating rules'} wide>{open && <Sheet {...{ event, others, guests, labels, room, thenPlan, onSaved }} />}</Modal>;
}

function Sheet({ event, others, guests, labels, room, thenPlan, onSaved }: Omit<Parameters<typeof SeatingRules>[0], 'open' | 'onClose'>) {
  const { busy, run } = useAction();
  const [priorities, setPriorities] = useState<Priorities>(event.priorities ?? STANDARD);
  const [rules, setRules] = useState<SeatRule[]>(event.rules ?? []);
  const [adding, setAdding] = useState(false);
  const { nameOf, families, groups } = useSides(guests, labels);
  const tables = room.objects.filter((o) => o.seats.length);
  const source = others.find((e) => (e.rules ?? []).some((r) => r.kind !== 'table'));
  const save = (plan: boolean) => run(plan ? 'plan' : 'save', async () => { await api.saveRules(event.eventId, priorities, rules); await onSaved(plan); }, plan ? undefined : 'Your rules are saved.');

  return (
    <div className="space-y-6">
      <section>
        <h3 className="text-xl font-semibold">Always</h3>
        <ul className="mt-2 space-y-1.5">{ALWAYS.map((a) => <li key={a} className="flex gap-2 text-base"><Lock className="mt-1 h-4 w-4 shrink-0 text-[#9F7B38]" aria-hidden />{a}</li>)}</ul>
      </section>
      <section>
        <h3 className="text-xl font-semibold">As far as possible</h3>
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {TRY.map(([field, label]) => <Select key={field} label={label} value={priorities[field]} onChange={(e) => setPriorities({ ...priorities, [field]: e.target.value as Level })}><option value="high">Very important</option><option value="normal">Important</option><option value="low">Nice to have</option><option value="off">Does not matter</option></Select>)}
        </div>
      </section>
      <section>
        <h3 className="text-xl font-semibold">Your own rules</h3>
        {rules.length === 0 && !adding && <p className="mt-1 text-base text-[#4D5A52]">None yet. You can add some, or leave it as it is.</p>}
        <ul className="mt-2 space-y-2 empty:hidden">
          {rules.map((r) => (
            <li key={r.ruleId} className="flex items-center gap-3 rounded-xl border border-[#E4DEC9] bg-white py-2 pr-2 pl-4 text-base">
              <span className="min-w-0 flex-1">{inWords(r, nameOf, room)}{r.kind === 'near' && r.place === 'restroom' && !room.objects.some((o) => o.type === 'restroom') && <span className="block text-sm text-[#8A4B16]">No restroom is marked in this room yet, so this has no effect.</span>}</span>
              <Badge tone={r.kind === 'apart' || r.kind === 'table' ? 'good' : 'plain'}>{r.kind === 'apart' || r.kind === 'table' ? 'Always' : 'If possible'}</Badge>
              <Button size="sm" variant="ghost" aria-label={`Remove the rule: ${inWords(r, nameOf, room)}`} onClick={() => setRules(rules.filter((x) => x !== r))}><Trash2 className="h-4 w-4" aria-hidden /></Button>
            </li>
          ))}
        </ul>
        {adding
          ? <NewRule {...{ families, groups, tables }} onCancel={() => setAdding(false)} onAdd={(r) => { setRules([...rules, r]); setAdding(false); }} />
          : (
            <div className="mt-3 flex flex-wrap gap-2">
              {rules.length < 30 && <Button variant="secondary" onClick={() => setAdding(true)}><Plus className="h-5 w-5" aria-hidden />Add a rule</Button>}
              {rules.length === 0 && source && <Button variant="ghost" onClick={() => setRules(source.rules!.filter((r) => r.kind !== 'table'))}>Use the rules from {source.name}</Button>}
            </div>
          )}
      </section>
      {adding && <Notice tone="info">Finish or cancel the new rule first.</Notice>}
      <div className="flex flex-wrap gap-3 border-t border-[#E4DEC9] pt-5">
        <Button size="lg" className="flex-1" disabled={adding || busy !== null} busy={busy === (thenPlan ? 'plan' : 'save')} onClick={() => save(thenPlan)}>{thenPlan ? 'Make the seating plan' : 'Save'}</Button>
        {thenPlan && <Button size="lg" variant="secondary" disabled={adding || busy !== null} busy={busy === 'save'} onClick={() => save(false)}>Only save</Button>}
      </div>
    </div>
  );
}

function NewRule({ families, groups, tables, onAdd, onCancel }: { families: [string, { name: string; n: number }][]; groups: string[]; tables: Room['objects']; onAdd: (r: SeatRule) => void; onCancel: () => void }) {
  const [kind, setKind] = useState<SeatRule['kind']>('near');
  const [who, setWho] = useState('');
  const [other, setOther] = useState('');
  const [place, setPlace] = useState<Place>('stage');
  const [table, setTable] = useState('');
  const two = kind === 'apart' || kind === 'together';
  const onlyFamilies = kind === 'together';
  const ready = who && (!two || (other && other !== who)) && (kind !== 'table' || table);
  const options = (
    <>
      <option value="">Choose</option>
      {!onlyFamilies && <optgroup label="Groups"><option value={key({ kind: 'group', value: CLOSE_FAMILY })}>Close family</option>{groups.map((g) => <option key={g} value={key({ kind: 'group', value: g })}>{g}</option>)}</optgroup>}
      <optgroup label="Families">{families.map(([k, f]) => <option key={k} value={key({ kind: 'family', value: k })}>{f.name}{f.n > 1 ? ` (${f.n})` : ''}</option>)}</optgroup>
    </>
  );
  return (
    <div className="mt-3 space-y-4 rounded-2xl border border-[#CBD8C6] bg-[#F3F7F1] p-4">
      <Choice label="What should they do?" value={kind} options={KINDS} onChange={(k) => { setKind(k); if (k === 'together') { if (who.startsWith('group:')) setWho(''); if (other.startsWith('group:')) setOther(''); } }} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select label="Who?" value={who} onChange={(e) => setWho(e.target.value)}>{options}</Select>
        {two && <Select label={kind === 'apart' ? 'Never with' : 'Together with'} value={other} onChange={(e) => setOther(e.target.value)}>{options}</Select>}
        {kind === 'near' && <Select label="Near" value={place} onChange={(e) => setPlace(e.target.value as Place)}>{(Object.keys(PLACES) as Place[]).map((p) => <option key={p} value={p}>{PLACES[p][0].toUpperCase() + PLACES[p].slice(1)}</option>)}</Select>}
        {kind === 'table' && <Select label="Which table?" value={table} onChange={(e) => setTable(e.target.value)}><option value="">Choose</option>{tables.map((t) => <option key={t.objectId} value={t.objectId}>{t.label} ({count(t.seats.length, 'chair')})</option>)}</Select>}
      </div>
      <p className="text-sm text-[#4D5A52]">{{ near: 'We do this as far as there is space there.', together: 'We do this if one table is large enough for both.', apart: 'This always holds.', table: 'This always holds. Chairs they do not need stay empty.' }[kind]}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!ready} onClick={() => onAdd({ ruleId: `r${Date.now().toString(36)}`, kind, who: side(who), other: two ? side(other) : null, place: kind === 'near' ? place : null, tableId: kind === 'table' ? table : null })}>Add this rule</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
