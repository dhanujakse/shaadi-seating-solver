/** Global Seating Rules / Organiser Preferences, structured rules, custom organiser rules, and conflict review. */
import { useState } from 'react';
import { AlertTriangle, CheckCircle2, Lock, Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api';
import { count, useAction } from '../lib';
import { familyOf, uid } from '../room';
import {
  CLOSE_FAMILY,
  type CustomOrganiserRule,
  type EventItem,
  type Guest,
  type Importance,
  type Level,
  type Place,
  type Priorities,
  type Room,
  type RuleSide,
  type SeatRule,
} from '../types';
import { HowMuch, IMPORTANCE } from './Importance';
import { Badge, Button, Check, Choice, Input, Modal, Notice, Select } from './kit';

export const STANDARD: Priorities = {
  familyTogether: 'normal',
  warmSeats: 'normal',
  shortWalk: 'normal',
  hostsNearStage: 'normal',
  keepSeats: 'normal',
  prioritiseVip: true,
  wheelchairAtOrganizerLocations: true,
  prioritiseElderlyComfort: true,
  elderlyWarmAreas: true,
  respectExplicitFamilyGroups: true,
  accessibleNearFacilities: true,
  reserveDesignatedAreas: true,
  respectCapacity: true,
  avoidRestrictedAreas: true,
  defaultWish: 'medium',
  tieBreak: 'balanced',
};

const ALWAYS = [
  'Everyone who is coming gets one chair of their own.',
  'Wheelchair users sit only at organiser-confirmed wheelchair-accessible positions.',
  'A chair you reserve is kept for that guest.',
  'People who must not share a table never do.',
  'No table receives more guests than its seating capacity.',
];

const GLOBAL_PREFS: {
  flag: keyof Pick<
    Priorities,
    | 'prioritiseVip'
    | 'prioritiseElderlyComfort'
    | 'elderlyWarmAreas'
    | 'respectExplicitFamilyGroups'
    | 'accessibleNearFacilities'
    | 'reserveDesignatedAreas'
    | 'avoidRestrictedAreas'
  >;
  label: string;
  hint: string;
  levelKey?: keyof Pick<Priorities, 'hostsNearStage' | 'shortWalk' | 'warmSeats' | 'familyTogether'>;
}[] = [
  {
    flag: 'prioritiseVip',
    label: 'Prioritise VIP & close-family guests for preferred locations',
    hint: 'Places VIP and close-family guests near the stage unless an individual restriction overrides it.',
    levelKey: 'hostsNearStage',
  },
  {
    flag: 'prioritiseElderlyComfort',
    label: 'Prioritise elderly guests for comfortable, low-walk seating',
    hint: 'Keeps senior guests in calm areas with shorter walking distances.',
    levelKey: 'shortWalk',
  },
  {
    flag: 'elderlyWarmAreas',
    label: 'Allow elderly guests near designated warm or sheltered areas',
    hint: 'Applies where warm/sheltered tables or zones are defined on the venue layout.',
    levelKey: 'warmSeats',
  },
  {
    flag: 'respectExplicitFamilyGroups',
    label: 'Respect explicitly registered family groups',
    hint: 'Keeps QR-submitted families and manually selected family groups together (never inferred by surname).',
    levelKey: 'familyTogether',
  },
  {
    flag: 'accessibleNearFacilities',
    label: 'Keep accessibility guests near suitable facilities & access routes',
    hint: 'Favours organiser-confirmed wheelchair positions near entrances and accessible restrooms.',
  },
  {
    flag: 'reserveDesignatedAreas',
    label: 'Reserve designated tables or areas for selected guest categories',
    hint: 'Enforces table reservations created for specific families or categories.',
  },
  {
    flag: 'avoidRestrictedAreas',
    label: 'Avoid assigning guests to restricted or unavailable areas',
    hint: 'Prevents guests from being placed in restricted areas defined by organiser rules.',
  },
];

const PLACES: Record<Place, string> = { stage: 'the stage', entrance: 'the entrance', restroom: 'a restroom' };
const KINDS: { value: SeatRule['kind']; label: string }[] = [
  { value: 'near', label: 'Sit near a place' },
  { value: 'apart', label: 'Never share a table' },
  { value: 'together', label: 'Share a table' },
  { value: 'table', label: 'Have a table to themselves' },
];

const CUSTOM_ACTIONS: { value: CustomOrganiserRule['action']; label: string; needsTarget?: 'table' | 'guest' }[] = [
  { value: 'near_stage', label: 'Keep near the stage' },
  { value: 'near_entrance', label: 'Keep near the entrance' },
  { value: 'near_restroom', label: 'Keep near a restroom' },
  { value: 'quiet', label: 'Keep at a quiet table' },
  { value: 'sit_at_table', label: 'Sit at a specific table', needsTarget: 'table' },
  { value: 'reserve_table', label: 'Reserve a specific table/row', needsTarget: 'table' },
  { value: 'avoid_area', label: 'Avoid a specific table/area', needsTarget: 'table' },
  { value: 'apart_from_guest', label: 'Keep away from another guest', needsTarget: 'guest' },
  { value: 'custom', label: 'Other custom condition (flag for review)' },
];

/** What a rule without its own importance counts as. */
const unsaid = (r: Pick<SeatRule, 'kind'>, p: Priorities): Importance => (r.kind === 'apart' || r.kind === 'table' ? 'must' : p.defaultWish ?? 'medium');

const key = (s: RuleSide) => `${s.kind}:${s.value}`;
const side = (text: string): RuleSide => ({ kind: text.startsWith('family:') ? 'family' : 'group', value: text.slice(text.indexOf(':') + 1) });

function useSides(guests: Guest[], labels: string[]) {
  const families = new Map<string, { name: string; n: number }>();
  for (const g of guests) {
    if (!g.familyGroupId) continue;
    const f = families.get(familyOf(g));
    families.set(familyOf(g), { name: f?.name ?? g.familyGroupName ?? g.name, n: (f?.n ?? 0) + 1 });
  }
  const groups = [...new Set([...labels, ...guests.map((g) => g.category)])].filter((c) => !['', 'family'].includes(c.trim().toLowerCase()));
  const nameOf = (s: RuleSide) => (s.kind === 'family' ? families.get(s.value)?.name ?? 'A family that has left the list' : s.value === CLOSE_FAMILY ? 'Close family' : s.value);
  return { families: [...families].sort((a, b) => a[1].name.localeCompare(b[1].name)), groups, nameOf };
}

function inWords(r: SeatRule, nameOf: (s: RuleSide) => string, room: Room): string {
  const who = nameOf(r.who);
  if (r.kind === 'near') return `${who} sit near ${PLACES[r.place!]}.`;
  if (r.kind === 'table') return `Only ${who} sit at ${room.objects.find((o) => o.objectId === r.tableId)?.label ?? 'a table that is no longer in the room'}.`;
  return `${who} and ${nameOf(r.other!)} ${r.kind === 'together' ? 'share a table' : (r.importance ?? 'must') === 'must' ? 'never share a table' : 'do not share a table'}.`;
}

export function OwnRules({ event, guests, labels, room }: { event: EventItem; guests: Guest[]; labels: string[]; room: Room }) {
  const { nameOf } = useSides(guests, labels);
  const activeCustom = (event.customRules ?? []).filter((cr) => cr.enabled);
  return (
    <ul className="mt-2 list-disc space-y-1 pl-5 text-base empty:hidden">
      {(event.rules ?? []).filter((r) => r.enabled !== false).map((r) => <li key={r.ruleId}>{inWords(r, nameOf, room)}</li>)}
      {activeCustom.map((cr) => (
        <li key={cr.ruleId}>
          <strong>{cr.name}</strong>: {cr.description}
          {cr.action === 'custom' && <span className="ml-1 text-xs text-[#8A4B16]">(requires organiser review)</span>}
        </li>
      ))}
    </ul>
  );
}

export default function SeatingRules({ open, event, others, guests, labels, room, thenPlan, onClose, onSaved }: {
  open: boolean; event: EventItem; others: EventItem[]; guests: Guest[]; labels: string[]; room: Room; thenPlan: boolean; onClose: () => void; onSaved: (plan: boolean) => Promise<void>;
}) {
  return (
    <Modal open={open} onClose={onClose} title={thenPlan ? 'Review Global & Custom Seating Rules' : 'Global & Custom Seating Rules'} wide>
      {open && <Sheet {...{ event, others, guests, labels, room, thenPlan, onSaved }} />}
    </Modal>
  );
}

function Sheet({ event, others, guests, labels, room, thenPlan, onSaved }: Omit<Parameters<typeof SeatingRules>[0], 'open' | 'onClose'>) {
  const { busy, run } = useAction();
  const [priorities, setPriorities] = useState<Priorities>({ ...STANDARD, ...(event.priorities ?? {}) });
  const [rules, setRules] = useState<SeatRule[]>(event.rules ?? []);
  const [customRules, setCustomRules] = useState<CustomOrganiserRule[]>(event.customRules ?? []);
  const [adding, setAdding] = useState(false);
  const [editingCustom, setEditingCustom] = useState<CustomOrganiserRule | null>(null);
  const { nameOf, families, groups } = useSides(guests, labels);
  const tables = room.objects.filter((o) => o.seats.length);
  const source = others.find((e) => (e.rules ?? []).some((r) => r.kind !== 'table'));

  // Detect active rule overview & conflicts between global preferences and individual restrictions
  const conflicts: string[] = [];
  const vipWheelchair = guests.filter((g) => g.requiresAccessibleSeat && (g.isCloseFamily || g.category.toLowerCase() === 'vip'));
  if ((priorities.prioritiseVip ?? true) && vipWheelchair.length > 0) {
    conflicts.push(
      `Accessibility precedence: ${vipWheelchair.map((g) => g.name).join(', ')} require wheelchair seating, which takes precedence over VIP stage-proximity preferences.`,
    );
  }
  const tableOwners = new Map<string, string[]>();
  for (const r of rules) {
    if (r.kind === 'table' && r.tableId) {
      tableOwners.set(r.tableId, [...(tableOwners.get(r.tableId) ?? []), nameOf(r.who)]);
    }
  }
  for (const cr of customRules) {
    if (cr.enabled && cr.action === 'reserve_table' && cr.actionTargetId) {
      tableOwners.set(cr.actionTargetId, [...(tableOwners.get(cr.actionTargetId) ?? []), cr.name]);
    }
  }
  for (const [tid, owners] of tableOwners) {
    if (owners.length > 1) {
      const tName = tables.find((t) => t.objectId === tid)?.label ?? tid;
      conflicts.push(`Table reservation conflict on ${tName}: multiple rules target the same table (${owners.join(' vs ')}).`);
    }
  }
  const customGuestConstraints = guests.filter((g) => (g.customConstraints ?? []).some((c) => !c.resolved && !c.action));
  const uninterpretableRules = customRules.filter((cr) => cr.enabled && cr.action === 'custom');

  const save = (plan: boolean) =>
    run(
      plan ? 'plan' : 'save',
      async () => {
        await api.saveRules(event.eventId, priorities, rules, customRules);
        await onSaved(plan);
      },
      plan ? undefined : 'Your seating rules are saved.',
    );

  const upsertCustomRule = (rule: CustomOrganiserRule) => {
    setCustomRules((prev) => (prev.some((r) => r.ruleId === rule.ruleId) ? prev.map((r) => (r.ruleId === rule.ruleId ? rule : r)) : [...prev, rule]));
    setEditingCustom(null);
  };

  return (
    <div className="space-y-6">
      <section>
        <h3 className="text-xl font-semibold">Core Venue &amp; Safety Rules (Always Enforced)</h3>
        <ul className="mt-2 space-y-1.5">
          {ALWAYS.map((a) => (
            <li key={a} className="flex gap-2 text-base">
              <Lock className="mt-1 h-4 w-4 shrink-0 text-[#9F7B38]" aria-hidden />
              {a}
            </li>
          ))}
        </ul>
      </section>

      <section>
        <h3 className="text-xl font-semibold">Global Seating Rules &amp; Organiser Preferences</h3>
        <p className="mt-1 text-sm text-[#4D5A52]">
          Enable or disable preferences below. Individual guest restrictions and accessibility selections always override global defaults.
        </p>
        <div className="mt-3 space-y-2.5">
          <div className="rounded-xl border border-[#DFD9C9] bg-[#FBF8F1] px-4 py-2.5">
            <Check
              label="Keep wheelchair-accessible seating only at organiser-selected locations"
              hint="Wheelchair positions are never assigned automatically without your confirmation."
              checked={priorities.wheelchairAtOrganizerLocations ?? true}
              onChange={() => {}}
              disabled
            />
          </div>
          {GLOBAL_PREFS.map(({ flag, label, hint, levelKey }) => {
            const enabled = priorities[flag] ?? true;
            return (
              <div key={flag} className="rounded-xl border border-[#E4DEC9] bg-white px-4 py-2.5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <Check
                      label={label}
                      hint={hint}
                      checked={enabled}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setPriorities((prev) => ({
                          ...prev,
                          [flag]: checked,
                          ...(levelKey ? { [levelKey]: checked ? (prev[levelKey] === 'off' ? 'normal' : prev[levelKey]) : 'off' } : {}),
                        }));
                      }}
                    />
                  </div>
                  {levelKey && enabled && (
                    <select
                      aria-label={`${label} importance`}
                      value={priorities[levelKey]}
                      onChange={(e) => setPriorities({ ...priorities, [levelKey]: e.target.value as Level })}
                      className="min-h-9 rounded-lg border border-[#CFC7B2] bg-[#FBF8F1] px-2.5 text-sm font-medium"
                    >
                      <option value="high">Very important</option>
                      <option value="normal">Important</option>
                      <option value="low">Nice to have</option>
                    </select>
                  )}
                </div>
              </div>
            );
          })}
          <div className="rounded-xl border border-[#E4DEC9] bg-white px-4 py-2.5">
            <Select
              label="Keep seated guests at their current seats during updates"
              value={priorities.keepSeats}
              onChange={(e) => setPriorities({ ...priorities, keepSeats: e.target.value as Level })}
            >
              <option value="high">Very important</option>
              <option value="normal">Important</option>
              <option value="low">Nice to have</option>
              <option value="off">Allow free rearrangement</option>
            </Select>
          </div>
          <div className="grid gap-4 rounded-xl border border-[#E4DEC9] bg-white px-4 py-2.5 sm:grid-cols-2">
            <Select label="When nobody said how important a wish is" hint="It then counts like this." value={priorities.defaultWish ?? 'medium'} onChange={(e) => setPriorities({ ...priorities, defaultWish: e.target.value as Priorities['defaultWish'] })}>
              {(['high', 'medium', 'low'] as const).map((k) => <option key={k} value={k}>{IMPORTANCE[k]}</option>)}
            </Select>
            <Select label="When two equally important wishes clash" hint="Higher importance always comes first, whoever asked." value={priorities.tieBreak ?? 'balanced'} onChange={(e) => setPriorities({ ...priorities, tieBreak: e.target.value as Priorities['tieBreak'] })}>
              <option value="balanced">Make as many people happy as possible</option>
              <option value="guests">Guests first, then my rules</option>
              <option value="organizer">My rules first, then guests</option>
            </Select>
          </div>
        </div>
      </section>

      {/* Custom Organiser Rules (Section 4) */}
      <section>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xl font-semibold">Custom Organiser Rules</h3>
            <p className="text-sm text-[#4D5A52]">Add wedding-specific rules with target groups, tables, priority, and enable/disable controls.</p>
          </div>
          {!editingCustom && customRules.length < 30 && (
            <Button
              size="sm"
              variant="secondary"
              onClick={() =>
                setEditingCustom({
                  ruleId: `cr_${uid()}`,
                  name: '',
                  description: '',
                  targetType: 'group',
                  targetValue: '',
                  action: 'near_stage',
                  actionTargetId: null,
                  priority: 'high',
                  enabled: true,
                })
              }
            >
              <Plus className="h-4 w-4" aria-hidden />
              Create Custom Rule
            </Button>
          )}
        </div>

        {customRules.length > 0 && (
          <ul className="mt-3 space-y-2">
            {customRules.map((cr) => (
              <li key={cr.ruleId} className={`rounded-xl border p-3 ${cr.enabled ? 'border-[#E4DEC9] bg-white' : 'border-[#EAE4D3] bg-[#F8F5ED] opacity-75'}`}>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold text-[#10291F]">{cr.name}</span>
                      <Badge tone={cr.priority === 'must' ? 'bad' : cr.priority === 'high' ? 'good' : 'plain'}>{IMPORTANCE[cr.priority === 'normal' ? 'medium' : cr.priority]}</Badge>
                      {!cr.enabled && <Badge>Disabled</Badge>}
                      {cr.enabled && cr.action === 'custom' && <Badge tone="wait">Needs organiser attention</Badge>}
                    </div>
                    <p className="mt-1 text-sm text-[#4D5A52]">{cr.description}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setCustomRules(customRules.map((x) => (x.ruleId === cr.ruleId ? { ...x, enabled: !x.enabled } : x)))}
                    >
                      {cr.enabled ? 'Disable' : 'Enable'}
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Edit ${cr.name}`} onClick={() => setEditingCustom(cr)}>
                      <Pencil className="h-4 w-4" aria-hidden />
                    </Button>
                    <Button size="sm" variant="ghost" aria-label={`Delete ${cr.name}`} onClick={() => setCustomRules(customRules.filter((x) => x.ruleId !== cr.ruleId))}>
                      <Trash2 className="h-4 w-4" aria-hidden />
                    </Button>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}

        {editingCustom && (
          <CustomRuleEditor
            initial={editingCustom}
            guests={guests}
            families={families}
            groups={groups}
            tables={tables}
            onSave={upsertCustomRule}
            onCancel={() => setEditingCustom(null)}
          />
        )}
      </section>

      {/* Structured Family / Table Rules */}
      <section>
        <h3 className="text-xl font-semibold">Family &amp; Table Rules</h3>
        {rules.length === 0 && !adding && <p className="mt-1 text-base text-[#4D5A52]">No family/table rules added yet.</p>}
        <ul className="mt-2 space-y-2 empty:hidden">
          {rules.map((r) => (
            <li key={r.ruleId} className="flex items-center gap-3 rounded-xl border border-[#E4DEC9] bg-white py-2 pr-2 pl-4 text-base">
              <span className="min-w-0 flex-1">
                {inWords(r, nameOf, room)}
                {r.kind === 'near' && r.place === 'restroom' && !room.objects.some((o) => o.type === 'restroom') && (
                  <span className="block text-sm text-[#8A4B16]">No restroom is marked in this room yet, so this has no effect.</span>
                )}
              </span>
              <HowMuch about={inWords(r, nameOf, room)} value={r.importance ?? unsaid(r, priorities)} unset={null} onChange={(v) => setRules(rules.map((x) => (x === r ? { ...x, importance: v } : x)))} />
              {r.enabled === false && <Badge>Switched off</Badge>}
              <Button size="sm" variant="ghost" aria-label={`Remove the rule: ${inWords(r, nameOf, room)}`} onClick={() => setRules(rules.filter((x) => x !== r))}>
                <Trash2 className="h-4 w-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        {adding ? (
          <NewRule {...{ families, groups, tables }} onCancel={() => setAdding(false)} onAdd={(r) => { setRules([...rules, r]); setAdding(false); }} />
        ) : (
          <div className="mt-3 flex flex-wrap gap-2">
            {rules.length < 30 && (
              <Button variant="secondary" onClick={() => setAdding(true)}>
                <Plus className="h-5 w-5" aria-hidden />
                Add a rule
              </Button>
            )}
            {rules.length === 0 && source && (
              <Button variant="ghost" onClick={() => setRules(source.rules!.filter((r) => r.kind !== 'table'))}>
                Use the rules from {source.name}
              </Button>
            )}
          </div>
        )}
      </section>

      {/* Active Rules Overview & Conflict Check (Section 5) */}
      <section className="rounded-2xl border border-[#CBD8C6] bg-[#F3F7F1] p-4">
        <h3 className="flex items-center gap-2 text-lg font-semibold text-[#10291F]">
          <CheckCircle2 className="h-5 w-5 text-[#193B2D]" aria-hidden />
          Active Rules Overview
        </h3>
        <ul className="mt-2 space-y-1 text-sm text-[#36463D]">
          <li>• {GLOBAL_PREFS.filter((p) => priorities[p.flag] ?? true).length} global organiser preferences active</li>
          <li>• {rules.length} family/table rules + {customRules.filter((c) => c.enabled).length} active custom organiser rules</li>
          <li>• {customGuestConstraints.length} guest(s) with unverified custom constraints requiring manual review</li>
        </ul>
        {(conflicts.length > 0 || uninterpretableRules.length > 0) && (
          <div className="mt-3 space-y-1.5 rounded-xl border border-[#E3CE9E] bg-[#F8EFD9] p-3 text-sm text-[#674A12]">
            <p className="flex items-center gap-1.5 font-semibold">
              <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden />
              Rule Conflicts &amp; Items Needing Attention
            </p>
            {conflicts.map((c) => <p key={c}>{c}</p>)}
            {uninterpretableRules.map((cr) => (
              <p key={cr.ruleId}>Custom rule “{cr.name}” cannot be auto-applied and will remain flagged for review.</p>
            ))}
          </div>
        )}
      </section>

      {(adding || editingCustom) && <Notice tone="info">Finish or cancel the open rule form first.</Notice>}
      <div className="flex flex-wrap gap-3 border-t border-[#E4DEC9] pt-5">
        <Button size="lg" className="flex-1" disabled={adding || Boolean(editingCustom) || busy !== null} busy={busy === (thenPlan ? 'plan' : 'save')} onClick={() => save(thenPlan)}>
          {thenPlan ? 'Make the seating plan' : 'Save rules'}
        </Button>
        {thenPlan && (
          <Button size="lg" variant="secondary" disabled={adding || Boolean(editingCustom) || busy !== null} busy={busy === 'save'} onClick={() => save(false)}>
            Only save rules
          </Button>
        )}
      </div>
    </div>
  );
}

function CustomRuleEditor({
  initial,
  guests,
  families,
  groups,
  tables,
  onSave,
  onCancel,
}: {
  initial: CustomOrganiserRule;
  guests: Guest[];
  families: [string, { name: string; n: number }][];
  groups: string[];
  tables: Room['objects'];
  onSave: (rule: CustomOrganiserRule) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState<CustomOrganiserRule>(initial);
  const actionMeta = CUSTOM_ACTIONS.find((a) => a.value === form.action);
  const needsTargetValue = ['guest', 'group', 'family'].includes(form.targetType);
  const valid =
    form.name.trim().length >= 2 &&
    form.description.trim().length >= 2 &&
    (!needsTargetValue || Boolean(form.targetValue)) &&
    (!actionMeta?.needsTarget || Boolean(form.actionTargetId));

  return (
    <div className="mt-3 space-y-4 rounded-2xl border border-[#CBD8C6] bg-[#F3F7F1] p-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Input label="Rule name" placeholder="e.g. Front tables for VIP elders" maxLength={80} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <Select label="Importance" value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value as CustomOrganiserRule['priority'] })}>
          <option value="must">Must follow</option>
          <option value="high">High priority</option>
          <option value="normal">Medium priority</option>
          <option value="low">Low priority</option>
        </Select>
      </div>
      <Input label="Description / condition" placeholder="Describe the seating condition" maxLength={280} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Applies to"
          value={form.targetType}
          onChange={(e) => setForm({ ...form, targetType: e.target.value as CustomOrganiserRule['targetType'], targetValue: '' })}
        >
          <option value="group">Guest category / group</option>
          <option value="family">Explicit family group</option>
          <option value="guest">Specific guest</option>
          <option value="vip">All VIP / close family</option>
          <option value="elderly">All elderly guests</option>
        </Select>
        {needsTargetValue && (
          <Select label="Select target" value={form.targetValue} onChange={(e) => setForm({ ...form, targetValue: e.target.value })}>
            <option value="">Choose</option>
            {form.targetType === 'group' && (
              <>
                <option value={CLOSE_FAMILY}>Close family</option>
                {groups.map((g) => <option key={g} value={g}>{g}</option>)}
              </>
            )}
            {form.targetType === 'family' && families.map(([k, f]) => <option key={k} value={k}>{f.name} ({f.n})</option>)}
            {form.targetType === 'guest' && guests.map((g) => <option key={g.guestId} value={g.guestId}>{g.name}</option>)}
          </Select>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Seating requirement"
          value={form.action}
          onChange={(e) => setForm({ ...form, action: e.target.value as CustomOrganiserRule['action'], actionTargetId: null })}
        >
          {CUSTOM_ACTIONS.map((a) => <option key={a.value} value={a.value}>{a.label}</option>)}
        </Select>
        {actionMeta?.needsTarget === 'table' && (
          <Select label="Which table / area?" value={form.actionTargetId ?? ''} onChange={(e) => setForm({ ...form, actionTargetId: e.target.value || null })}>
            <option value="">Choose table</option>
            {tables.map((t) => <option key={t.objectId} value={t.objectId}>{t.label} ({count(t.seats.length, 'chair')})</option>)}
          </Select>
        )}
        {actionMeta?.needsTarget === 'guest' && (
          <Select label="Keep away from guest" value={form.actionTargetId ?? ''} onChange={(e) => setForm({ ...form, actionTargetId: e.target.value || null })}>
            <option value="">Choose guest</option>
            {guests.filter((g) => g.guestId !== form.targetValue).map((g) => <option key={g.guestId} value={g.guestId}>{g.name}</option>)}
          </Select>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!valid} onClick={() => onSave({ ...form, name: form.name.trim(), description: form.description.trim() })}>
          Save custom rule
        </Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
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
  const [matters, setMatters] = useState<Importance | undefined>(undefined); // nothing chosen: "always" for apart and table, the usual importance for the others
  const two = kind === 'apart' || kind === 'together';
  const onlyFamilies = kind === 'together';
  const ready = who && (!two || (other && other !== who)) && (kind !== 'table' || table);
  const options = (
    <>
      <option value="">Choose</option>
      {!onlyFamilies && <optgroup label="Groups"><option value={key({ kind: 'group', value: CLOSE_FAMILY })}>Close family</option>{groups.map((g) => <option key={g} value={key({ kind: 'group', value: g })}>{g}</option>)}</optgroup>}
      <optgroup label="Explicit Families">{families.map(([k, f]) => <option key={k} value={key({ kind: 'family', value: k })}>{f.name}{f.n > 1 ? ` (${f.n})` : ''}</option>)}</optgroup>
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
      <Choice label="How important is it?" value={matters ?? (kind === 'apart' || kind === 'table' ? 'must' : null)} options={(Object.keys(IMPORTANCE) as Importance[]).map((value) => ({ value, label: IMPORTANCE[value] }))} onChange={setMatters} />
      <p className="text-sm text-[#4D5A52]">{(matters ?? (kind === 'apart' || kind === 'table' ? 'must' : 'medium')) === 'must' ? `This always holds.${kind === 'table' ? ' Chairs they do not need stay empty.' : ' If it cannot, no plan is made and we tell you why.'}` : 'We do this as far as possible, after everything that is more important.'}</p>
      <div className="flex flex-wrap gap-2">
        <Button disabled={!ready} onClick={() => onAdd({ ruleId: `r${Date.now().toString(36)}`, kind, who: side(who), other: two ? side(other) : null, place: kind === 'near' ? place : null, tableId: kind === 'table' ? table : null, importance: matters ?? null })}>Add this rule</Button>
        <Button variant="ghost" onClick={onCancel}>Cancel</Button>
      </div>
    </div>
  );
}
