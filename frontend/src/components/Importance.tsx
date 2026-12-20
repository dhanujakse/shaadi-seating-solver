/** How much a wish matters. Nobody has to answer: then the wish counts as the organizer set it under the seating rules. */
import type { GuestWishes, Importance, WishKey } from '../types';
import { Check } from './kit';

export const IMPORTANCE: Record<Importance, string> = { must: 'Must', high: 'High', medium: 'Medium', low: 'Low' };
const FOR_GUESTS: Record<Importance, string> = { low: 'Nice to have', medium: 'Important', high: 'Very important', must: 'We cannot do without it' };

/** A small list next to a wish. `unset` is what it means when nothing is chosen. */
export function HowMuch({ about, value, unset = 'Not said', forGuests = false, onChange }: { about: string; value?: Importance | ''; unset?: string | null; forGuests?: boolean; onChange: (v: Importance | undefined) => void }) {
  const words = forGuests ? FOR_GUESTS : IMPORTANCE;
  return (
    <select aria-label={`How much does this matter: ${about}`} value={value ?? ''} onChange={(e) => onChange((e.target.value || undefined) as Importance | undefined)}
      className="min-h-9 max-w-full cursor-pointer rounded-lg border border-[#CFC7B2] bg-white px-2.5 text-sm font-medium text-[#10291F]">
      {unset !== null && <option value="">{unset}</option>}
      {(Object.keys(words) as Importance[]).map((k) => <option key={k} value={k}>{words[k]}</option>)}
    </select>
  );
}

const ASK: { key: 'nearStage' | 'nearEntrance' | 'nearRestroom' | 'quiet'; label: string }[] = [
  { key: 'nearStage', label: 'Near the stage' }, { key: 'nearEntrance', label: 'Near the entrance' }, { key: 'nearRestroom', label: 'Near a restroom' }, { key: 'quiet', label: 'At a quiet table' },
];

/** What guests can ask for on the two public pages. */
export function Wishes({ value, onChange }: { value: GuestWishes; onChange: (w: GuestWishes) => void }) {
  return (
    <fieldset>
      <legend className="text-base font-semibold">Where would you like to sit?</legend>
      <p className="text-sm text-[#5C6860]">Choose only what matters to you. We do our best, but cannot promise it.</p>
      {ASK.map(({ key, label }) => (
        <Wish key={key} about={label} matters={value.importance?.[key]} label={label} checked={!!value[key]}
          onCheck={(yes) => onChange({ ...value, [key]: yes, importance: without(value.importance, key) })}
          onMatters={(v) => onChange({ ...value, importance: withKey(value.importance, key, v) })} />
      ))}
    </fieldset>
  );
}

/** One tick box and, once it is ticked, how much it matters. */
export function Wish({ label, hint, about, checked, matters, onCheck, onMatters }: { label: string; hint?: string; about: string; checked: boolean; matters?: Importance; onCheck: (yes: boolean) => void; onMatters: (v: Importance | undefined) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <Check label={label} hint={hint} checked={checked} onChange={(e) => onCheck(e.target.checked)} />
      {checked && <div className="pb-2 pl-8"><HowMuch about={about} value={matters} unset="How important?" forGuests onChange={onMatters} /></div>}
    </div>
  );
}

type Map = Partial<Record<WishKey, Importance>>;
export const without = (map: Map | undefined, key: WishKey): Map => withKey(map, key, undefined);
export function withKey(map: Map | undefined, key: WishKey, v: Importance | undefined): Map {
  const { [key]: _, ...rest } = map ?? {};
  return v ? { ...rest, [key]: v } : rest;
}
