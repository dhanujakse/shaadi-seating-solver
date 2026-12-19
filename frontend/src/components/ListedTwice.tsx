/** People who seem to be on the guest list twice, for example once from the uploaded list and once from their own reply. */
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api';
import { count, useAction, useLoad } from '../lib';
import type { TwicePair } from '../types';
import { useWorkspace } from './AppShell';
import { Badge, Button, Loading, Modal, Notice } from './kit';

const Who = ({ g }: { g: TwicePair['keep'] }) => (
  <p className="text-base"><strong>{g.name}</strong>{g.familyGroupName && `, ${g.familyGroupName}`} {g.replied ? <Badge tone="good">Replied</Badge> : <Badge>From your list</Badge>}</p>
);

export default function ListedTwice({ onChanged }: { onChanged: () => Promise<unknown> }) {
  const { overview } = useWorkspace();
  const [open, setOpen] = useState(false);
  const n = overview.duplicates ?? 0;
  if (!n && !open) return null;
  return (
    <>
      <div className="mb-4">
        <Notice tone="wait" title={`${count(n, 'person', 'people')} may be on your list twice`} action={<Button size="sm" onClick={() => setOpen(true)}>Look at them</Button>}>They would be counted twice and get two chairs.</Notice>
      </div>
      <Modal open={open} onClose={() => setOpen(false)} title="Is this the same person?" wide>{open && <Pairs onChanged={onChanged} onDone={() => setOpen(false)} />}</Modal>
    </>
  );
}

function Pairs({ onChanged, onDone }: { onChanged: () => Promise<unknown>; onDone: () => void }) {
  const { overview } = useWorkspace();
  const id = overview.wedding.weddingId;
  const { busy, run } = useAction();
  const { data, error, setData } = useLoad(() => api.listedTwice(id), [id]);
  if (error) return <Notice tone="bad">{error}</Notice>;
  if (!data) return <Loading />;
  const sure = data.filter((p) => p.sure && !(p.keep.replied && p.drop.replied));
  const answer = (key: string, send: typeof api.samePerson, pairs: TwicePair[], done: string) => run(key, async () => {
    const left = await send(id, pairs);
    setData(left);
    await onChanged();
    if (!left.length) onDone();
  }, done);

  return (
    <div className="space-y-4">
      <p className="text-base text-[#4D5A52]">If it is one person, we make one entry of the two. Their reply, their chair and what you told us about them are kept.</p>
      {sure.length > 1 && <Button busy={busy === 'all'} disabled={busy !== null} onClick={() => answer('all', api.samePerson, sure, `${count(sure.length, 'person is', 'people are')} now listed once.`)}>All {sure.length} with the same full name are the same person</Button>}
      <ul className="divide-y divide-[#EFE9DB] rounded-2xl border border-[#E4DEC9] bg-white">
        {data.slice(0, 100).map((p) => {
          const key = `${p.keep.guestId}~${p.drop.guestId}`;
          const twoReplies = p.keep.replied && p.drop.replied;
          return (
            <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-3 p-4">
              <div className="min-w-0 flex-1 basis-64 space-y-1"><Who g={p.keep} /><Who g={p.drop} />
                {twoReplies && <p className="text-sm text-[#5C6860]">Both came in as replies. If it is one family, <Link className="underline" to={`/app/weddings/${id}/invitation`}>remove one of the replies</Link>.</p>}
              </div>
              <div className="flex flex-wrap gap-2">
                {!twoReplies && <Button size="sm" busy={busy === `y${key}`} disabled={busy !== null} onClick={() => answer(`y${key}`, api.samePerson, [p], `${p.keep.name} is now listed once.`)}>Same person</Button>}
                <Button size="sm" variant="secondary" busy={busy === `n${key}`} disabled={busy !== null} onClick={() => answer(`n${key}`, api.differentPeople, [p], 'Both stay on your list.')}>Different people</Button>
              </div>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
