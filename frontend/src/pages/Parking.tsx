import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { api } from '../api';
import { EventTabs, useEventRow, useWorkspace } from '../components/AppShell';
import { Badge, Button, Card, Check, Input, Loading, Notice, PageTitle, TextArea } from '../components/kit';
import { useAction, useLoad } from '../lib';
import type { ParkingConfig, Vehicles } from '../types';

const OWN: [keyof Vehicles, string][] = [['cars', 'Cars'], ['twoWheelers', 'Two-wheelers'], ['buses', 'Buses'], ['vans', 'Vans'], ['accessibleNeeded', 'For wheelchair users']];

export default function Parking() {
  const { overview, isCouple } = useWorkspace();
  const row = useEventRow();
  const id = row?.event.eventId ?? '';
  const { busy, run } = useAction();
  const { data, error, reload } = useLoad(async () => {
    const [config, analysis] = await Promise.all([api.parking(id), api.parkingAnalysis(id)]);
    return { config, analysis };
  }, [id]);
  const [form, setForm] = useState<ParkingConfig | null>(null);
  useEffect(() => { if (data) setForm(data.config); }, [data]);
  if (!row) return <Navigate to={`/app/weddings/${overview.wedding.weddingId}`} replace />;
  const a = data?.analysis;
  const rows = a && ([
    ['Cars', a.combinedDemand.cars, a.remainingSpaces.cars], ['Two-wheelers', a.combinedDemand.twoWheelers, a.remainingSpaces.twoWheelers],
    ['Buses and vans', a.combinedDemand.buses + a.combinedDemand.vans, a.remainingSpaces.busesAndVans], ['For wheelchair users', a.combinedDemand.accessibleNeeded, a.remainingSpaces.accessible],
  ] as const);

  return (
    <>
      <PageTitle title="Parking" hint="We count vehicles from your guests' replies: one family in one car needs one space." />
      <EventTabs page="parking" />
      {error && <Notice tone="bad" action={<Button size="sm" variant="secondary" onClick={reload}>Try again</Button>}>{error}</Notice>}
      {!data && !error && <Loading />}
      {a && rows && form && (
        <div className="grid items-start gap-6 lg:grid-cols-[1fr_340px]">
          <div className="space-y-4">
            {a.warnings.map((w) => <Notice key={w.code} tone={w.severity === 'critical' ? 'bad' : w.severity === 'warning' ? 'wait' : 'info'}>{w.message}</Notice>)}
            {a.venueName && !a.warnings.some((w) => w.severity !== 'info') && <Notice tone="good">There is enough parking for everyone.</Notice>}
            <Card>
              <table className="w-full text-base">
                <caption className="font-display mb-3 text-left text-2xl font-semibold">{a.venueName ?? 'No venue chosen'}</caption>
                <thead><tr className="border-b border-[#E4DEC9] text-left text-sm text-[#4D5A52]"><th className="py-2 font-medium">Vehicle</th><th className="py-2 text-right font-medium">Expected</th><th className="py-2 text-right font-medium">Spaces</th><th className="py-2 pl-3 text-right font-medium">Result</th></tr></thead>
                <tbody>
                  {rows.map(([label, need, left]) => (
                    <tr key={label} className="border-b border-[#F2ECE0] last:border-0">
                      <th scope="row" className="py-3 text-left font-semibold">{label}</th><td className="text-right tabular-nums">{need}</td><td className="text-right tabular-nums">{need + left}</td>
                      <td className="pl-3 text-right"><Badge tone={left < 0 ? 'bad' : 'good'}>{left < 0 ? `${-left} too many` : `${left} free`}</Badge></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {a.capacity.overflow > 0 && <p className="mt-3 text-base text-[#4D5A52]">There is extra space nearby for {a.capacity.overflow} more cars.</p>}
              {a.overlappingEvents.map((o) => <p key={o.eventId} className="mt-3 text-base text-[#4D5A52]">{o.name} is at the same venue from {o.timeSlot}. Its {o.addedCars} cars are counted too.</p>)}
              {!isCouple && <p className="mt-4"><Link className="font-semibold underline decoration-[#C6A66A] underline-offset-4" to={`/app/weddings/${overview.wedding.weddingId}/events`}>Change the venue or its spaces</Link></p>}
            </Card>
          </div>
          {!isCouple && (
            <Card>
              <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void run('save', async () => { await api.saveParking(id, form); await reload(); }, 'Parking saved.'); }}>
                <h2 className="text-2xl font-semibold">Your own estimate</h2>
                <p className="text-base text-[#4D5A52]">Fill this in if you expect more vehicles than guests have told us about.</p>
                <div className="grid grid-cols-2 gap-3">
                  {OWN.map(([key, label]) => <Input key={key} label={label} type="number" min={0} max={20000} value={form.vehicleEstimates[key]} onChange={(e) => setForm({ ...form, vehicleEstimates: { ...form.vehicleEstimates, [key]: e.target.valueAsNumber || 0 } })} />)}
                </div>
                <Check label="Also count guests' replies" hint={`So far: ${a.fromReplies.cars} cars, ${a.fromReplies.twoWheelers} two-wheelers. The larger number is used.`} checked={form.useRsvpVehicleData} onChange={(e) => setForm({ ...form, useRsvpVehicleData: e.target.checked })} />
                <TextArea label="Notes for the parking team" maxLength={1000} value={form.notes ?? ''} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
                <Button type="submit" className="w-full" busy={busy === 'save'}>Save</Button>
              </form>
            </Card>
          )}
        </div>
      )}
    </>
  );
}
