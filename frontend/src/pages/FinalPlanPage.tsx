import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Download, Printer, Search } from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card } from '../components/ui';

export default function FinalPlanPage() {
  const { eventId } = useParams();
  const [plan, setPlan] = useState<Record<string, any> | null>(null);
  const [lookup, setLookup] = useState('');

  useEffect(() => {
    if (!eventId) return;
    api.getFinalPlan(eventId).then(setPlan);
  }, [eventId]);

  const filteredTables = useMemo(() => {
    if (!plan?.tableAssignments) return [];
    const q = lookup.trim().toLowerCase();
    if (!q) return plan.tableAssignments;
    return plan.tableAssignments.filter(
      (t: any) =>
        t.label.toLowerCase().includes(q) ||
        t.seats.some((s: any) => (s.guestName || '').toLowerCase().includes(q)),
    );
  }, [plan, lookup]);

  const handleExportJson = () => {
    if (!plan) return;
    const blob = new Blob([JSON.stringify(plan, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${plan.event?.name || 'event-plan'}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (!plan) {
    return <div className="h-64 animate-pulse rounded-2xl bg-[#EFE9DA]" />;
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="no-print flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
            Final Event Plan
          </h1>
          <p className="mt-1 text-sm text-[#5C6860]">
            {plan.wedding?.name} · {plan.event?.name} ({plan.event?.date},{' '}
            {plan.event?.startTime}–{plan.event?.endTime})
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={handleExportJson}>
            <Download className="h-4 w-4" />
            Export JSON
          </Button>
          <Button onClick={() => window.print()}>
            <Printer className="h-4 w-4" />
            Print / Save PDF
          </Button>
        </div>
      </div>

      {/* Summary Banner */}
      <Card tone="ivory" className="grid gap-4 p-6 sm:grid-cols-3">
        <div>
          <div className="text-xs font-semibold uppercase text-[#5C6860]">Event &amp; Venue</div>
          <div className="mt-1 font-serif-display text-2xl font-semibold text-[#10291F]">
            {plan.event?.name}
          </div>
          <div className="text-xs text-[#5C6860]">
            {plan.venue?.name || 'Venue TBD'} · {plan.venue?.classification || ''}
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase text-[#5C6860]">Parking Estimate</div>
          <div className="mt-1 text-sm font-medium text-[#10291F] tabular-nums">
            {plan.parking?.combinedDemand?.cars || 0} Cars ·{' '}
            {plan.parking?.combinedDemand?.twoWheelers || 0} Two-Wheelers ·{' '}
            {(plan.parking?.combinedDemand?.buses || 0) + (plan.parking?.combinedDemand?.vans || 0)}{' '}
            Buses/Vans
          </div>
        </div>
        <div>
          <div className="text-xs font-semibold uppercase text-[#5C6860]">Warnings</div>
          <div className="mt-1 text-xs text-[#78342E]">
            {plan.warnings?.length
              ? `${plan.warnings.length} item(s) require organizer attention`
              : 'All seating and comfort checks clean'}
          </div>
        </div>
      </Card>

      {plan.warnings?.length > 0 && (
        <Card tone="peach" className="p-4 text-xs text-[#784A1E]">
          <strong>Comfort &amp; Constraint Notes:</strong>
          <ul className="mt-1 list-disc pl-4">
            {plan.warnings.map((w: string, i: number) => (
              <li key={i}>{w}</li>
            ))}
          </ul>
        </Card>
      )}

      {/* Guest Seat Lookup */}
      <div className="no-print relative max-w-md">
        <Search className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-[#8A8982]" />
        <input
          value={lookup}
          onChange={(e) => setLookup(e.target.value)}
          placeholder="Guest lookup (search guest or table name)..."
          className="w-full rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] py-2.5 pr-4 pl-10 text-sm text-[#10291F]"
        />
      </div>

      {/* Table / Row Assignment Breakdown */}
      <div className="grid gap-4 md:grid-cols-2">
        {filteredTables.map((tbl: any) => (
          <Card key={tbl.objectId} className="p-5">
            <div className="flex items-center justify-between border-b border-[#EFE9DA] pb-3">
              <div>
                <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                  {tbl.label}
                </h3>
                <div className="text-xs text-[#5C6860]">
                  Comfort: {tbl.comfortType.replace('_', ' ')}
                </div>
              </div>
              <Badge tone="sage">
                {tbl.occupied} / {tbl.capacity} seated
              </Badge>
            </div>
            <ul className="mt-3 space-y-1.5 text-xs">
              {tbl.seats.map((s: any) => (
                <li
                  key={s.seatId}
                  className="flex items-center justify-between rounded-lg bg-[#FBF8F1] px-3 py-1.5"
                >
                  <span className="font-medium text-[#4D5A52]">
                    {s.seatLabel}
                    {s.isAccessible ? ' (Accessible)' : ''}
                  </span>
                  <span className={s.guestName ? 'font-semibold text-[#10291F]' : 'text-[#8A8982]'}>
                    {s.guestName || 'Open seat'}
                    {s.familyGroupName ? ` · ${s.familyGroupName}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        ))}
      </div>
    </div>
  );
}
