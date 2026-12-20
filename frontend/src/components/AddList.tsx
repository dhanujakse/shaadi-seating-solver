/** Adds many guests at once: from our file, which is checked strictly, or from a few names typed by hand. */
import { useMemo, useState } from 'react';
import { FileSpreadsheet, Upload } from 'lucide-react';
import { api, type Answers, type GuestInput } from '../api';
import { AGES, count, useAction } from '../lib';
import type { Age, Answer, CheckedList, EventItem, Wedding } from '../types';
import { Button, Check, Choice, Modal, Notice, TextArea, useTalk } from './kit';

/** Reads names typed one per line, or rows copied from Excel. */
export function readList(text: string): GuestInput[] {
  const rows = text.split(/\r?\n/).map((line) => line.split(line.includes('\t') ? '\t' : ',').map((cell) => cell.trim())).filter((r) => r[0] && r[0].toLowerCase() !== 'name');
  return rows.map(([name, family = '', who = '']): GuestInput => {
    const word = who.toLowerCase();
    return {
      name: name.slice(0, 120), familyGroupName: family.slice(0, 120) || null,
      gender: /\b(woman|lady|girl|female)\b/.test(word) ? 'female' : /\b(man|boy|male)\b/.test(word) ? 'male' : null,
      ageCategory: /^(child|kid|baby|infant|boy|girl)/.test(word) ? 'child' : /^(senior|elder|old)/.test(word) ? 'elderly' : 'adult',
    };
  });
}

const ages = (list: { ageCategory?: Age | null }[]) => (Object.keys(AGES) as Age[])
  .map((a) => [a, list.filter((g) => (g.ageCategory ?? 'adult') === a).length] as const).filter(([, n]) => n)
  .map(([a, n]) => count(n, AGES[a].toLowerCase(), a === 'child' ? 'children' : undefined)).join(', ');

export default function AddList({ open, wedding, events, onClose, onAdded }: { open: boolean; wedding: Wedding; events: EventItem[]; onClose: () => void; onAdded: (fromFile: boolean) => void | Promise<void> }) {
  const { busy, run } = useAction();
  const { say } = useTalk();
  const id = wedding.weddingId;
  const isList = wedding.guestSource === 'list';
  const [typing, setTyping] = useState(false);
  const [text, setText] = useState('');
  const [file, setFile] = useState<{ name: string; checked?: CheckedList; refused?: string } | null>(null);
  const [others, setOthers] = useState<number[]>([]); // rows with a known name who are somebody else
  const [status, setStatus] = useState<Answer | null>(null); // when guests are asked, this is too important to guess
  const [skip, setSkip] = useState<string[]>([]); // events these guests are not invited to
  const [keepFamilies, setKeepFamilies] = useState<'yes' | 'no' | null>(null); // the same family name does not say that people want to sit together
  const typed = useMemo(() => readList(text), [text]);

  const checked = file?.checked;
  const known = checked?.rows.filter((r) => r.match) ?? [];
  const guests: GuestInput[] = typing ? typed : !checked || checked.errorCount ? [] : checked.rows.map((r) => ({ name: r.name, familyGroupName: r.familyGroupName, ageCategory: r.ageCategory, allowDuplicate: others.includes(r.row) }));
  const fresh = typing ? typed.length : guests.length - known.length + others.length;
  const answer = isList ? 'confirmed' : status;
  const familyNames = guests.map((g) => (g.familyGroupName ?? '').trim().toLowerCase()).filter(Boolean);
  const hasFamilies = new Set(familyNames).size < familyNames.length;
  const unsaid = !answer || (hasFamilies && !keepFamilies);

  const close = () => { setText(''); setFile(null); setOthers([]); setSkip([]); setStatus(null); setKeepFamilies(null); setTyping(false); onClose(); };
  const choose = (chosen: File) => run('check', async () => {
    setOthers([]);
    setFile({ name: chosen.name });
    try {
      setFile({ name: chosen.name, checked: await api.checkList(id, chosen) });
    } catch (err) {
      const refused = err instanceof Error && 'code' in err && err.code === 'WRONG_FILE' ? err.message : undefined;
      setFile(refused ? { name: chosen.name, refused } : null);
      if (!refused) throw err;
    }
  });
  const add = () => run('add', async () => {
    const done = await api.importGuests(id, guests, answer!, Object.fromEntries(skip.map((s) => [s, 'declined' as Answer])) as Answers, hasFamilies && keepFamilies === 'yes');
    say(`${count(done.added, 'guest')} added.${done.already ? ` ${count(done.already, 'person was', 'people were')} on your list already.` : ''}`);
    await onAdded(!typing);
    close();
  });

  return (
    <Modal open={open} onClose={close} title="Add a list of guests" wide>
      <div className="space-y-5">
        {!typing ? (
          <>
            <section>
              <h3 className="text-xl font-semibold">1. Fill in our file</h3>
              <p className="text-base text-[#4D5A52]">One person in each row, with these three columns. The rest we ask you afterwards.</p>
              <table className="mt-3 w-full max-w-md overflow-hidden rounded-xl text-left text-base">
                <thead><tr className="bg-[#193B2D] text-white">{['Name', 'Family name', 'Who'].map((h) => <th key={h} className="px-3 py-1.5 font-semibold">{h}</th>)}</tr></thead>
                <tbody>{[['Meera', 'Iyer', 'Senior citizen'], ['Arjun', 'Iyer', 'Adult'], ['Diya', 'Iyer', 'Child']].map((r) => <tr key={r[0]} className="border-b border-[#EFE9DB] bg-white">{r.map((c) => <td key={c} className="px-3 py-1.5">{c}</td>)}</tr>)}</tbody>
              </table>
              <div className="mt-3 flex flex-wrap gap-2">
                <Button variant="secondary" busy={busy === 'xlsx'} onClick={() => run('xlsx', () => api.emptyList(id, 'xlsx'))}><FileSpreadsheet className="h-5 w-5" aria-hidden />Download the Excel file</Button>
                <Button variant="ghost" busy={busy === 'csv'} onClick={() => run('csv', () => api.emptyList(id, 'csv'))}>or a CSV file</Button>
              </div>
            </section>
            <section>
              <h3 className="mb-2 text-xl font-semibold">2. Upload it</h3>
              <label className={`inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-xl px-4 py-2.5 font-medium has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#9F7B38] ${checked && !checked.errorCount ? 'border border-[#CFC7B2] bg-white hover:bg-[#F2ECE0]' : 'bg-[#193B2D] text-white hover:bg-[#10291F]'}`}>
                <Upload className="h-5 w-5" aria-hidden />{busy === 'check' ? 'Checking…' : file ? 'Choose another file' : 'Choose your file'}
                <input type="file" accept=".xlsx,.csv" className="sr-only" disabled={busy === 'check'} onChange={(e) => { const chosen = e.target.files?.[0]; e.target.value = ''; if (chosen) void choose(chosen); }} />
              </label>
            </section>
            <div aria-live="polite" className="space-y-3 empty:hidden">
              {file?.refused && <Notice tone="bad" title={`${file.name} cannot be used`}>{file.refused}</Notice>}
              {checked && checked.errorCount > 0 && (
                <Notice tone="bad" title={`${count(checked.errorCount, 'row needs', 'rows need')} to be corrected. Nothing was added.`}>
                  <ul className="mt-1 max-h-56 space-y-1 overflow-y-auto">{checked.errors.map((e) => <li key={e}>{e}</li>)}{checked.errorCount > checked.errors.length && <li>…and {checked.errorCount - checked.errors.length} more.</li>}</ul>
                  <p className="mt-2">Correct these in {file!.name}, save it, and choose it again.</p>
                </Notice>
              )}
              {checked && !checked.errorCount && (
                <Notice tone="good" title={`${file!.name}: every row is right`}>{count(checked.rows.length, 'person', 'people')} ({ages(checked.rows)}).</Notice>
              )}
              {checked?.notes.map((n) => <Notice key={n} tone="wait">{n}</Notice>)}
              {known.length > 0 && !checked!.errorCount && (
                <Notice tone="info" title={`${count(known.length, 'person is', 'people are')} on your list already`}>
                  <p>We will not add them twice.</p>
                  <details className="mt-1">
                    <summary className="cursor-pointer underline underline-offset-4">See who</summary>
                    <p className="mt-2 text-sm">Tick a name only if it is somebody else with the same name.</p>
                    <div className="max-h-56 overflow-y-auto">
                      {known.map((r) => <Check key={r.row} label={`${r.name}${r.familyGroupName ? ` (${r.familyGroupName})` : ''}`} hint={`On your list: ${r.match!.name}${r.match!.familyGroupName ? `, ${r.match!.familyGroupName}` : ''}`} checked={others.includes(r.row)} onChange={(e) => setOthers(e.target.checked ? [...others, r.row] : others.filter((o) => o !== r.row))} />)}
                    </div>
                  </details>
                </Notice>
              )}
            </div>
          </>
        ) : (
          <TextArea label="Type names, one per line" rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder={'Meera Iyer, Iyer family, Senior woman\nArjun Iyer, Iyer family, Man\nDiya Iyer, Iyer family, Girl'} hint="After each name you can add the family, then a word such as Man, Woman, Senior woman, Boy or Girl." />
        )}

        {guests.length > 0 && (!isList || hasFamilies || events.length > 1 || guests.length > 1000) && (
          <div className="space-y-4 border-t border-[#E4DEC9] pt-4">
            {hasFamilies && <Choice label="Should people with the same family name sit together?" value={keepFamilies} options={[{ value: 'yes' as const, label: 'Yes, each family at one table' }, { value: 'no' as const, label: 'No, I will choose later' }]} onChange={setKeepFamilies} />}
            {!isList && <Choice label="Are these guests coming?" value={status} options={[{ value: 'confirmed' as Answer, label: 'Yes, they are coming' }, { value: 'expected' as Answer, label: 'Not sure, they will reply' }]} onChange={setStatus} />}
            {events.length > 1 && (
              <fieldset>
                <legend className="text-sm font-semibold text-[#36463D]">Which events are they invited to?</legend>
                {events.map((e) => <Check key={e.eventId} label={e.name} checked={!skip.includes(e.eventId)} onChange={(c) => setSkip(c.target.checked ? skip.filter((s) => s !== e.eventId) : [...skip, e.eventId])} />)}
              </fieldset>
            )}
            {guests.length > 1000 && <Notice tone="bad">Please add at most 1,000 guests at a time.</Notice>}
          </div>
        )}
        <div className="flex flex-wrap items-center gap-3">
          {(typing || guests.length > 0) && <Button size="lg" className="flex-1" disabled={!guests.length || guests.length > 1000 || unsaid || skip.length === events.length && events.length > 0} busy={busy === 'add'} onClick={add}>{guests.length ? fresh ? `Add ${count(fresh, 'guest')}` : 'Bring the list up to date' : 'Add guests'}</Button>}
          <Button variant="ghost" onClick={() => { setTyping(!typing); setFile(null); setText(''); }}>{typing ? 'Upload a file instead' : 'Type a few names instead'}</Button>
        </div>
        {guests.length > 0 && unsaid && <p className="text-base text-[#5C6860]">{!answer ? 'Please say whether they are coming.' : 'Please say whether families sit together.'}</p>}
      </div>
    </Modal>
  );
}
