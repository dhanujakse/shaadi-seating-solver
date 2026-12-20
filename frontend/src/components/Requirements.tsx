/** Everything that decides where people sit, in one list: who said it, how much it matters, and what cannot be kept together. */
import { useState } from 'react';
import { api } from '../api';
import { count, useAction, useLoad } from '../lib';
import type { Requirement } from '../types';
import { HowMuch } from './Importance';
import { Badge, Button, Card, Input, Notice } from './kit';

const FROM: Record<Requirement['source'], string> = {
  organizer: 'You', list: 'Your list', qr: 'Their reply (QR code)', reply: 'Their reply', organizer_rule: 'Your rule', global: 'General preference', venue: 'Always',
};
const LEVEL_OF = ['vip', 'elderly-walk', 'elderly-warm'];
const SWITCH_OF = [...LEVEL_OF, 'wheelchair-restroom'];
const general = (c: Requirement) => c.ref.startsWith('general:') && c.ref.slice(8);
const fixed = (c: Requirement) => /^(venue|seat):/.test(c.ref) || c.ref.endsWith(':wheelchair');
const canRank = (c: Requirement) => c.active && c.category !== 'note' && !fixed(c) && (!general(c) || LEVEL_OF.includes(general(c) as string));
const canSwitch = (c: Requirement) => !fixed(c) && (!general(c) || SWITCH_OF.includes(general(c) as string));
const rank = (c: Requirement) => (!c.active ? 9 : !c.verified ? 0 : c.type === 'HARD' ? 1 : { HIGH: 2, MEDIUM: 3, LOW: 4 }[c.priority ?? 'LOW']);
const START = 12;

export default function Requirements({ eventId, version, onChanged }: { eventId: string; version: string; onChanged: () => void }) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(START);
  const { busy, run } = useAction();
  const { data, error, reload } = useLoad(async () => (open ? api.requirements(eventId) : null), [open, eventId, version]);
  const change = (c: Requirement, body: Parameters<typeof api.changeRequirement>[2]) => run(c.constraintId, async () => { await api.changeRequirement(eventId, c.constraintId, body); await reload(); onChanged(); }, 'Saved.');

  const needle = search.trim().toLowerCase();
  const list = (data?.constraints ?? []).filter((c) => !needle || c.description.toLowerCase().includes(needle)).sort((a, b) => rank(a) - rank(b));
  const { conflicts = [], incomplete = [], noPriority = 0 } = data?.review ?? {};
  return (
    <Card>
      <details open={open} onToggle={(e) => setOpen(e.currentTarget.open)}>
        <summary className="cursor-pointer text-lg font-semibold">Everyone’s wishes and rules<span className="block text-base font-normal text-[#4D5A52]">What must be kept, and what is tried first.</span></summary>
        <div className="mt-4 space-y-3">
          {error && <Notice tone="bad">{error}</Notice>}
          {!data && !error && open && <p role="status">Loading…</p>}
          {conflicts.map((c) => <Notice key={c.message} tone="bad" title="These cannot be kept together">{c.message} {c.suggestion}</Notice>)}
          {incomplete.map((t) => <Notice key={t} tone="wait">{t}</Notice>)}
          {data && (
            <>
              <p className="text-sm text-[#4D5A52]">First comes what must be kept, then high, medium and low. A low wish never wins over a higher one.{noPriority > 0 && ` For ${count(noPriority, 'wish', 'wishes')} nobody said how important it is, so the usual importance counts.`}</p>
              {data.constraints.length > START && <Input type="search" label="Find a wish or a rule" placeholder="Type a name" value={search} onChange={(e) => { setSearch(e.target.value); setShown(START); }} />}
              <ul className="divide-y divide-[#EFE9DB]">
                {list.slice(0, shown).map((c) => (
                  <li key={c.constraintId} className={`py-2.5 ${c.active ? '' : 'opacity-60'}`}>
                    <p className="text-base">{c.description}</p>
                    <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-[#4D5A52]">
                      <span>{FROM[c.source]}</span>
                      {!c.active ? <Badge>Does not count now</Badge> : !c.applied ? <Badge tone="wait">Only words: the planner cannot follow it</Badge>
                        : canRank(c) ? <HowMuch about={c.description} unset={c.priorityChosen ? null : `Not said (${(c.priority ?? 'must').toLowerCase()})`} value={c.priorityChosen ? (c.type === 'HARD' ? 'must' : c.priority!.toLowerCase() as 'high') : ''} onChange={(v) => v && change(c, { importance: v })} />
                          : <Badge tone={c.type === 'HARD' ? 'good' : 'plain'}>{c.type === 'HARD' ? 'Always kept' : `${c.priority![0]}${c.priority!.slice(1).toLowerCase()}`}</Badge>}
                      {c.active && !c.verified && <Button size="sm" variant="secondary" busy={busy === c.constraintId} onClick={() => change(c, { verified: true })}>I have seen this</Button>}
                      {canSwitch(c) && <Button size="sm" variant="ghost" disabled={busy !== null} aria-label={`${c.active ? 'Switch off' : 'Switch on'}: ${c.description}`} onClick={() => change(c, { active: !c.active })}>{c.active ? 'Switch off' : 'Switch on'}</Button>}
                    </div>
                  </li>
                ))}
              </ul>
              {list.length > shown && <Button size="sm" variant="secondary" onClick={() => setShown(shown + 40)}>Show more ({list.length - shown} left)</Button>}
            </>
          )}
        </div>
      </details>
    </Card>
  );
}
