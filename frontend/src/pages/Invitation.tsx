import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { QRCodeCanvas } from 'qrcode.react';
import { Copy, Download, ExternalLink, MessageCircle, Trash2 } from 'lucide-react';
import { api, saveAs } from '../api';
import { useWorkspace } from '../components/AppShell';
import SeatsBar from '../components/SeatsBar';
import { Badge, Button, Card, Input, Loading, Notice, PageTitle, TextArea, useTalk } from '../components/kit';
import { copyText, count, niceDays, phoneCannotOpen, shareOrigin, useAction, useLoad } from '../lib';
import type { Party } from '../types';

const TRAVEL = { car: 'car', two_wheeler: 'two-wheeler', bus: 'bus or van', taxi: 'taxi', other: 'other transport', none: '' };

export default function Invitation() {
  const { overview, isCouple, reload } = useWorkspace();
  const { wedding, events } = overview;
  const { ask } = useTalk();
  const { busy, run } = useAction();
  const { data, error, reload: reloadHere, setData } = useLoad(async () => {
    const [invite, parties] = await Promise.all([api.invitation(wedding.weddingId), api.parties(wedding.weddingId)]);
    return { invite, parties };
  }, [wedding.weddingId]);
  const names = wedding.coupleOrFamilyNames || wedding.name;
  const standard = `You and your family are warmly invited to celebrate the wedding of ${names} (${niceDays(wedding.startDate, wedding.endDate)}).`;
  const [message, setMessage] = useState(wedding.inviteMessage ?? standard);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(30);
  const qr = useRef<HTMLCanvasElement>(null);

  if (error && !data) return <Notice tone="bad" action={<Button size="sm" variant="secondary" onClick={reloadHere}>Try again</Button>}>{error}</Notice>;
  if (!data) return <Loading />;
  const { invite, parties } = data;
  const link = `${shareOrigin()}/invite/${invite.token}`;
  const fullText = `${message.trim()}\n\nPlease tell us if you are coming. It takes one minute:\n${link}`;
  const change = (action: 'open' | 'close' | 'replace', done: string) => run(action, async () => setData({ ...data, invite: await api.changeInvitation(wedding.weddingId, action) }), done);
  const replace = async () => {
    if (await ask({ title: 'Make a new QR code?', text: 'The old QR code and link will stop working at once, including on cards you have already printed. Replies you already have are kept.', yes: 'Make a new one' })) await change('replace', 'Here is your new QR code.');
  };
  const removeParty = async (p: Party) => {
    if (await ask({ title: `Remove ${p.primaryGuest}'s reply?`, text: `${count(p.members.length, 'person', 'people')} will be taken off the guest list and lose their seats.`, yes: 'Remove' }))
      await run(`del-${p.partyId}`, async () => { await api.deleteParty(p.partyId); await Promise.all([reloadHere(), reload()]); }, 'Reply removed.');
  };
  const eventName = (id: string) => events.find((r) => r.event.eventId === id)?.event.name;
  const needle = search.trim().toLowerCase();
  const found = parties.filter((p) => !needle || p.reference.toLowerCase().includes(needle) || p.members.some((m) => m.name.toLowerCase().includes(needle)));
  const hidden = events.every((r) => !r.event.rsvpEnabled);

  return (
    <>
      <PageTitle title="Invitation" hint="One QR code for everybody. Guests scan it, fill in one short form for the whole family, and appear in your guest list." />
      <SeatsBar />
      {hidden && <div className="mb-5"><Notice tone="wait" title="Guests have nothing to reply to yet">{isCouple ? 'Your organizer still needs to add an event.' : <>Add an event and tick “Show on the invitation”. <Link className="underline" to={`/app/weddings/${wedding.weddingId}/events`}>Go to Events</Link></>}</Notice></div>}
      {phoneCannotOpen() && <div className="mb-5"><Notice tone="wait" title="This QR code only works on this computer for now">You are running the website at home. Put it online, or start it with <code>start.ps1 -Phone</code>, and phones will be able to open it.</Notice></div>}

      <Card className="grid gap-8 md:grid-cols-[auto_1fr]">
        <div className="text-center">
          <div className={`inline-block rounded-2xl border border-[#E4DEC9] bg-white p-4 ${invite.open ? '' : 'opacity-30'}`}>
            <QRCodeCanvas ref={qr} value={link} size={1024} marginSize={2} level="M" fgColor="#10291F" style={{ width: 224, height: 224 }} title={`QR code for the wedding of ${names}`} />
          </div>
          <div className="mt-3"><Button variant="secondary" size="sm" onClick={() => saveAs(qr.current!.toDataURL('image/png'), `${names} invitation QR.png`)}><Download className="h-4 w-4" aria-hidden />Download picture</Button></div>
        </div>
        <div className="space-y-4">
          <TextArea label="Your message" rows={4} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} readOnly={isCouple} onBlur={() => { if (!isCouple && message.trim() && message !== (wedding.inviteMessage ?? standard)) void run('message', async () => { await api.updateWedding(wedding.weddingId, { inviteMessage: message.trim() }); await reload(); }, 'Message saved.'); }} />
          <div className="flex flex-wrap gap-2">
            <a href={`https://wa.me/?text=${encodeURIComponent(fullText)}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#1C7C45] px-4 py-2.5 font-semibold text-white hover:bg-[#166539]"><MessageCircle className="h-5 w-5" aria-hidden />Share on WhatsApp</a>
            <Button variant="secondary" onClick={() => run('copy', () => copyText(fullText), 'Message and link copied.')}><Copy className="h-4 w-4" aria-hidden />Copy message</Button>
            <a href={`/invite/${invite.token}`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-2.5 font-medium hover:bg-[#E9F0E6]"><ExternalLink className="h-4 w-4" aria-hidden />See what guests see</a>
          </div>
          <div className="flex flex-wrap items-center gap-3 border-t border-[#EFE9DB] pt-4">
            <Badge tone={invite.open ? 'good' : 'bad'}>{invite.open ? 'Replies are open' : 'Replies are closed'}</Badge>
            {!isCouple && <Button size="sm" variant="ghost" busy={busy === 'open' || busy === 'close'} onClick={() => change(invite.open ? 'close' : 'open', invite.open ? 'Replies are closed. The QR code now tells guests to contact the family.' : 'Replies are open again.')}>{invite.open ? 'Stop taking replies' : 'Take replies again'}</Button>}
            {!isCouple && <Button size="sm" variant="ghost" busy={busy === 'replace'} onClick={replace}>Make a new QR code</Button>}
          </div>
        </div>
      </Card>

      <div className="mt-10 mb-4 flex flex-wrap items-end justify-between gap-3">
        <h2 className="text-3xl font-semibold">Replies from {count(parties.length, 'family', 'families')}</h2>
        {parties.length > 5 && <div className="w-full sm:w-72"><Input type="search" aria-label="Search replies" placeholder="Search by name" value={search} onChange={(e) => { setSearch(e.target.value); setShown(30); }} /></div>}
      </div>
      {parties.length === 0 && <p className="text-base text-[#4D5A52]">Replies will appear here as soon as guests send them.</p>}
      <ul className="divide-y divide-[#EFE9DB] rounded-2xl border border-[#E4DEC9] bg-white empty:hidden">
        {found.slice(0, shown).map((p) => (
          <li key={p.partyId} className="flex flex-wrap items-start gap-x-4 gap-y-2 p-4">
            <div className="min-w-0 flex-1 basis-64">
              <p className="text-lg font-semibold">{p.primaryGuest} {p.members.length > 1 && <span className="text-base font-normal text-[#4D5A52]">and {p.members.length - 1} more</span>}</p>
              <p className="text-base text-[#4D5A52]">
                {p.members.map((m) => m.name).join(', ')}
                {p.attending && p.eventIds.length > 0 && events.length > 1 && <><br />For {p.eventIds.map(eventName).filter(Boolean).join(', ')}</>}
                {TRAVEL[p.vehicle.mode] && p.attending && <><br />By {TRAVEL[p.vehicle.mode]}{p.vehicle.count > 1 ? ` (${p.vehicle.count})` : ''}{p.contactPhone ? `, phone ${p.contactPhone}` : ''}</>}
              </p>
              {p.separationRequest && <p className="mt-2 rounded-xl bg-[#F8EFD9] px-3 py-2 text-base">They ask: “{p.separationRequest}” <Link className="font-semibold underline" to={`/app/weddings/${wedding.weddingId}/guests?guest=${p.members[0]?.guestId ?? ''}`}>Set who to keep apart</Link></p>}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {p.attending && p.members.length > 1 && <Badge tone="info">Explicit family group · sit together</Badge>}
              {p.possibleDuplicate && <Badge tone="wait">Maybe sent twice</Badge>}
              <Badge tone={p.attending ? 'good' : 'bad'}>{p.attending ? `${p.members.length} coming` : 'Not coming'}</Badge>
              {!isCouple && <Button size="sm" variant="ghost" aria-label={`Remove reply from ${p.primaryGuest}`} busy={busy === `del-${p.partyId}`} onClick={() => removeParty(p)}><Trash2 className="h-4 w-4" /></Button>}
            </div>
          </li>
        ))}
      </ul>
      {found.length > shown && <Button variant="secondary" className="mt-4" onClick={() => setShown(shown + 50)}>Show more</Button>}
      {needle && found.length === 0 && <p className="text-base">Nobody matches “{search}”.</p>}
    </>
  );
}
