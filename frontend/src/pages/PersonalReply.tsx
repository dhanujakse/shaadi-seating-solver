import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { api } from '../api';
import { Button, Card, Choice, Loading, Notice, TextArea } from '../components/kit';
import { Wishes } from '../components/Importance';
import { niceDate, niceTime, useAction, useLoad } from '../lib';
import type { GuestWishes, VehicleMode } from '../types';

/** A link made for one guest and one event, for people the organizer added by hand. */
export default function PersonalReply() {
  const { token = '' } = useParams();
  const { data, error } = useLoad(() => api.openPersonal(token), [token]);
  const { busy, run } = useAction();
  const [coming, setComing] = useState<boolean | null>(null);
  const [travel, setTravel] = useState<VehicleMode>('none');
  const [notes, setNotes] = useState('');
  const [wishes, setWishes] = useState<GuestWishes>({});
  const [sent, setSent] = useState(false);

  // Somebody who opens the link again finds what they said before
  useEffect(() => {
    if (!data) return;
    setWishes(data.wishes ?? {});
    setNotes(data.answer.seatingNotes ?? '');
    if (data.answer.vehicleMode && data.answer.vehicleMode !== 'other') setTravel(data.answer.vehicleMode);
    if (data.answer.attendingStatus === 'confirmed' || data.answer.attendingStatus === 'declined') setComing(data.answer.attendingStatus === 'confirmed');
  }, [data]);

  if (error) return <div className="mx-auto max-w-md px-4 py-20"><Notice tone="wait" title="Sorry">{error}</Notice></div>;
  if (!data) return <Loading text="Opening your invitation…" />;
  const { event, wedding, guestName } = data;
  const send = () => run('send', async () => {
    await api.answerPersonal(token, { attendingStatus: coming ? 'confirmed' : 'declined', vehicleMode: travel, seatingNotes: notes.trim() || null, ...(coming && { wishes }) });
    setSent(true);
  });

  return (
    <main className="mx-auto max-w-xl space-y-5 px-4 py-12">
      <header className="text-center">
        <p className="font-display text-2xl italic">{wedding.greeting?.trim() ? `${wedding.greeting.trim()} ${guestName}` : `Warm greetings, ${guestName}!`}</p>
        <h1 className="mt-2 text-5xl font-semibold">{wedding.coupleNames}</h1>
        <p className="mt-3 text-lg">{event.name}, {niceDate(event.date)}, {niceTime(event.startTime)}</p>
        {event.venue && <p className="text-base text-[#4D5A52]">{[event.venue.name, event.venue.address].filter(Boolean).join(', ')}</p>}
      </header>
      {!data.open ? <Notice tone="wait">Replies are closed for this event. Please contact the family directly.</Notice> : sent ? (
        <Card className="text-center">
          <h2 className="text-3xl font-semibold">{coming ? 'Thank you! See you there.' : 'Thank you for letting us know.'}</h2>
          <Button variant="ghost" className="mt-4" onClick={() => setSent(false)}>Change my reply</Button>
        </Card>
      ) : (
        <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void send(); }}>
          <Card className="space-y-5">
            <h2 className="text-3xl font-semibold">Will you come?</h2>
            <div className="grid grid-cols-2 gap-3">
              <Button size="lg" variant={coming ? 'primary' : 'secondary'} aria-pressed={coming === true} onClick={() => setComing(true)}>Yes, I will</Button>
              <Button size="lg" variant={coming === false ? 'primary' : 'secondary'} aria-pressed={coming === false} onClick={() => setComing(false)}>Sorry, no</Button>
            </div>
            {coming && <Choice label="How will you travel?" value={travel} options={[{ value: 'car', label: 'Car' }, { value: 'two_wheeler', label: 'Two-wheeler' }, { value: 'bus', label: 'Bus' }, { value: 'taxi', label: 'Taxi' }, { value: 'none', label: 'Other / not sure' }]} onChange={setTravel} />}
            {coming && <Wishes value={wishes} onChange={setWishes} />}
            {coming && <TextArea label="Anything the family should know?" maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
          </Card>
          {coming !== null && <Button type="submit" size="lg" className="w-full" busy={busy === 'send'}>Send my reply</Button>}
        </form>
      )}
    </main>
  );
}
