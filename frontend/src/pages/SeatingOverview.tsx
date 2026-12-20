import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Armchair, ArrowRight, CalendarDays, MapPin, Pencil, Plus, RefreshCw } from 'lucide-react';
import { useWorkspace } from '../components/AppShell';
import { Badge, Button, Card, Empty, Modal, PageTitle } from '../components/kit';
import { count, niceDate, niceTime } from '../lib';

/** Central Seating Overview: shows every event and its independent seating arrangement status. */
export default function SeatingOverview() {
  const { overview } = useWorkspace();
  const { wedding, events, venues } = overview;
  const navigate = useNavigate();
  const base = `/app/weddings/${wedding.weddingId}`;
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickedEventId, setPickedEventId] = useState<string>('');

  const unconfigured = events.filter((r) => r.totalSeats === 0);

  const openCreatePicker = () => {
    setPickedEventId('');
    setPickerOpen(true);
  };

  const handleContinueCreate = () => {
    if (!pickedEventId) return;
    setPickerOpen(false);
    navigate(`${base}/events/${pickedEventId}/seating`);
  };

  return (
    <>
      <PageTitle
        title="Seating"
        hint="Every event has its own independent seating arrangement. Choose an event to create, view, or edit its layout."
      >
        {events.length > 0 && (
          <Button onClick={openCreatePicker}>
            <Plus className="h-5 w-5" aria-hidden />
            Create Seating
          </Button>
        )}
      </PageTitle>

      {events.length === 0 ? (
        <Empty
          title="No events yet"
          hint="Add a venue and your wedding events first, then create an independent seating arrangement for each event."
        >
          <Link
            to={`${base}/events`}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#193B2D] px-5 py-2.5 font-medium text-white hover:bg-[#10291F]"
          >
            Go to Venues &amp; Events
          </Link>
        </Empty>
      ) : (
        <ul className="grid gap-4 md:grid-cols-2">
          {events.map((row) => {
            const { event: e, totalSeats, toSeat, plan } = row;
            const venueName = venues.find((v) => v.venueId === e.venueId)?.name;
            const hasArrangement = totalSeats > 0;
            const seatedCount = plan?.seated ?? 0;
            const seatingPath = `${base}/events/${e.eventId}/seating`;

            return (
              <li key={e.eventId}>
                <Card className="flex h-full flex-col">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="text-2xl font-semibold">{e.name}</h2>
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-[#4D5A52]">
                        <CalendarDays className="h-4 w-4 text-[#9F7B38]" aria-hidden />
                        {niceDate(e.date)} · {niceTime(e.startTime)} to {niceTime(e.endTime)}
                      </p>
                      {venueName && (
                        <p className="mt-1 flex items-center gap-1.5 text-sm text-[#4D5A52]">
                          <MapPin className="h-4 w-4 text-[#9F7B38]" aria-hidden />
                          {venueName}
                        </p>
                      )}
                    </div>
                    <Badge tone={hasArrangement ? (seatedCount > 0 ? 'good' : 'info') : 'plain'}>
                      {hasArrangement ? 'Seating arrangement created' : 'No seating arrangement created'}
                    </Badge>
                  </div>

                  <div className="mt-4 rounded-xl bg-[#F8F5ED] px-3.5 py-2.5 text-sm text-[#36463D]">
                    {hasArrangement ? (
                      <span>
                        {count(totalSeats, 'chair')} arranged ·{' '}
                        <strong>{Math.min(seatedCount, toSeat)}</strong> of {count(toSeat, 'guest')} seated
                        {e.publishedVersion > 0 && ' · Published'}
                      </span>
                    ) : (
                      <span>
                        {toSeat > 0
                          ? `${count(toSeat, 'guest')} ready to seat once you choose a hall arrangement.`
                          : 'Choose a seating template or arrange tables manually.'}
                      </span>
                    )}
                  </div>

                  <div className="mt-auto flex flex-wrap gap-2 pt-4">
                    {hasArrangement ? (
                      <>
                        <Link
                          to={seatingPath}
                          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#193B2D] px-4 py-2 text-sm font-medium text-white hover:bg-[#10291F]"
                        >
                          <Pencil className="h-4 w-4" aria-hidden />
                          View / Edit seating
                        </Link>
                        <Link
                          to={`${seatingPath}?chooseStyle=1`}
                          className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#CFC7B2] bg-white px-4 py-2 text-sm font-medium text-[#193B2D] hover:bg-[#F2ECE0]"
                        >
                          <RefreshCw className="h-4 w-4" aria-hidden />
                          Replace arrangement
                        </Link>
                      </>
                    ) : (
                      <Link
                        to={seatingPath}
                        className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-[#C6A66A] px-4 py-2 text-sm font-semibold text-[#10291F] hover:bg-[#B89658]"
                      >
                        <Armchair className="h-4 w-4" aria-hidden />
                        Create seating
                      </Link>
                    )}
                  </div>
                </Card>
              </li>
            );
          })}
        </ul>
      )}

      <Modal open={pickerOpen} onClose={() => setPickerOpen(false)} title="Create seating arrangement">
        {unconfigured.length > 0 ? (
          <div className="space-y-4">
            <p className="text-base text-[#4D5A52]">
              Select an event that does not yet have a seating arrangement:
            </p>
            <ul className="space-y-2">
              {unconfigured.map(({ event: e }) => {
                const selected = pickedEventId === e.eventId;
                return (
                  <li key={e.eventId}>
                    <button
                      type="button"
                      onClick={() => setPickedEventId(e.eventId)}
                      className={`flex w-full cursor-pointer items-center justify-between rounded-xl border px-4 py-3 text-left transition ${
                        selected
                          ? 'border-[#193B2D] bg-[#E9F0E6] font-semibold text-[#10291F]'
                          : 'border-[#DFD9C9] bg-white hover:bg-[#F8F5ED]'
                      }`}
                    >
                      <span>
                        <span className="block text-base">{e.name}</span>
                        <span className="text-sm font-normal text-[#5C6860]">
                          {niceDate(e.date)} · {niceTime(e.startTime)}
                        </span>
                      </span>
                      <ArrowRight className="h-4 w-4 text-[#9F7B38]" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
            <Button
              size="lg"
              className="w-full"
              disabled={!pickedEventId}
              onClick={handleContinueCreate}
            >
              Open initial seating setup
            </Button>
          </div>
        ) : (
          <div className="space-y-4">
            <p className="text-base text-[#4D5A52]">
              Every event already has a seating arrangement. To avoid duplicates, select an event below to view, edit, or replace its existing arrangement:
            </p>
            <ul className="space-y-2">
              {events.map(({ event: e }) => (
                <li key={e.eventId}>
                  <Link
                    to={`${base}/events/${e.eventId}/seating`}
                    onClick={() => setPickerOpen(false)}
                    className="flex items-center justify-between rounded-xl border border-[#DFD9C9] bg-white px-4 py-3 hover:bg-[#F8F5ED]"
                  >
                    <span>
                      <span className="block text-base font-semibold">{e.name}</span>
                      <span className="text-sm text-[#5C6860]">{niceDate(e.date)}</span>
                    </span>
                    <span className="text-sm font-semibold text-[#193B2D]">View / Edit</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </Modal>
    </>
  );
}
