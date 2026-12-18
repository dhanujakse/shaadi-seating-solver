import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { AlertTriangle, Car, CheckCircle2, Info, Save } from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card, Input } from '../components/ui';
import type { ParkingAnalysis, VehicleEstimates } from '../types';

export default function ParkingPage() {
  const { eventId } = useParams();
  const [expectedGuests, setExpectedGuests] = useState(100);
  const [estimates, setEstimates] = useState<VehicleEstimates>({
    cars: 0,
    twoWheelers: 0,
    buses: 0,
    vans: 0,
    accessibleNeeded: 0,
    vipNeeded: 0,
  });
  const [useRsvp, setUseRsvp] = useState(true);
  const [notes, setNotes] = useState('');
  const [analysis, setAnalysis] = useState<ParkingAnalysis | null>(null);
  const [saving, setSaving] = useState(false);

  const load = async () => {
    if (!eventId) return;
    const [cfg, ana] = await Promise.all([
      api.getParkingConfig(eventId),
      api.getParkingAnalysis(eventId),
    ]);
    setExpectedGuests(cfg.expectedGuests);
    setEstimates(cfg.vehicleEstimates);
    setUseRsvp(cfg.useRsvpVehicleData);
    setNotes(cfg.notes || '');
    setAnalysis(ana);
  };

  useEffect(() => {
    load();
  }, [eventId]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!eventId) return;
    setSaving(true);
    try {
      await api.updateParkingConfig(eventId, {
        expectedGuests,
        vehicleEstimates: estimates,
        useRsvpVehicleData: useRsvp,
        notes: notes || undefined,
      });
      setAnalysis(await api.getParkingAnalysis(eventId));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div>
        <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
          Parking &amp; Arrival Planning
        </h1>
        <p className="mt-1 text-sm text-[#5C6860]">
          Estimate cars, two-wheelers, buses, and accessible bays manually or alongside optional RSVP travel preferences. Overlapping time slots on shared venues are aggregated automatically.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card tone="ivory" className="p-6 lg:col-span-5">
          <h2 className="font-serif-display text-2xl font-semibold text-[#10291F]">
            Vehicle Demand Estimates
          </h2>
          <form onSubmit={handleSave} className="mt-4 space-y-4">
            <Input
              label="Expected Attendees"
              type="number"
              min={0}
              value={expectedGuests}
              onChange={(e) => setExpectedGuests(Number(e.target.value))}
            />
            <div className="grid grid-cols-2 gap-3">
              <Input
                label="Estimated Cars"
                type="number"
                min={0}
                value={estimates.cars}
                onChange={(e) => setEstimates({ ...estimates, cars: Number(e.target.value) })}
              />
              <Input
                label="Two-Wheelers"
                type="number"
                min={0}
                value={estimates.twoWheelers}
                onChange={(e) => setEstimates({ ...estimates, twoWheelers: Number(e.target.value) })}
              />
              <Input
                label="Buses"
                type="number"
                min={0}
                value={estimates.buses}
                onChange={(e) => setEstimates({ ...estimates, buses: Number(e.target.value) })}
              />
              <Input
                label="Vans"
                type="number"
                min={0}
                value={estimates.vans}
                onChange={(e) => setEstimates({ ...estimates, vans: Number(e.target.value) })}
              />
              <Input
                label="Accessible Bays Needed"
                type="number"
                min={0}
                value={estimates.accessibleNeeded}
                onChange={(e) =>
                  setEstimates({ ...estimates, accessibleNeeded: Number(e.target.value) })
                }
              />
              <Input
                label="VIP Bays Needed"
                type="number"
                min={0}
                value={estimates.vipNeeded}
                onChange={(e) => setEstimates({ ...estimates, vipNeeded: Number(e.target.value) })}
              />
            </div>
            <label className="flex items-center gap-2 text-xs text-[#394A40]">
              <input
                type="checkbox"
                checked={useRsvp}
                onChange={(e) => setUseRsvp(e.target.checked)}
              />
              <span>Merge optional RSVP travel responses if higher than manual estimate</span>
            </label>
            <Input
              label="Arrival / Valet Notes"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g., Overflow lot behind community hall gate 2"
            />
            <Button type="submit" className="w-full" disabled={saving}>
              <Save className="h-4 w-4" />
              {saving ? 'Recalculating...' : 'Save & Analyze Capacity'}
            </Button>
          </form>
        </Card>

        <div className="space-y-4 lg:col-span-7">
          {analysis && (
            <>
              <Card tone="white" className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                      Capacity vs. Demand
                    </h2>
                    <p className="text-xs text-[#5C6860]">
                      Venue: {analysis.venueName || 'Default venue capacity'}
                    </p>
                  </div>
                  <Badge tone={analysis.overlappingEvents.length > 0 ? 'peach' : 'sage'}>
                    {analysis.overlappingEvents.length > 0
                      ? `${analysis.overlappingEvents.length} Overlapping Event(s)`
                      : 'No Time Overlap'}
                  </Badge>
                </div>

                <div className="mt-5 grid gap-4 sm:grid-cols-2">
                  {[
                    {
                      label: 'Cars (Primary + Valet)',
                      used: analysis.combinedDemand.cars,
                      cap: analysis.capacity.car + analysis.capacity.valet,
                      rem: analysis.remainingSpaces.cars,
                      pct: analysis.utilizationPercent.cars,
                    },
                    {
                      label: 'Two-Wheelers',
                      used: analysis.combinedDemand.twoWheelers,
                      cap: analysis.capacity.twoWheeler,
                      rem: analysis.remainingSpaces.twoWheelers,
                      pct: analysis.utilizationPercent.twoWheelers,
                    },
                    {
                      label: 'Buses & Vans',
                      used: analysis.combinedDemand.buses + analysis.combinedDemand.vans,
                      cap: analysis.capacity.bus + analysis.capacity.van,
                      rem: analysis.remainingSpaces.busesAndVans,
                      pct: analysis.utilizationPercent.busesAndVans,
                    },
                    {
                      label: 'Accessible Bays',
                      used: analysis.combinedDemand.accessibleNeeded,
                      cap: analysis.capacity.accessible,
                      rem: analysis.remainingSpaces.accessible,
                      pct: analysis.utilizationPercent.accessible,
                    },
                  ].map((row) => (
                    <div
                      key={row.label}
                      className="rounded-xl border border-[#E4DEC9] bg-[#FBF8F1] p-4 tabular-nums"
                    >
                      <div className="flex items-center justify-between text-xs font-semibold text-[#4D5A52]">
                        <span>{row.label}</span>
                        <span>{row.pct}%</span>
                      </div>
                      <div className="mt-1.5 text-lg font-semibold text-[#10291F]">
                        {row.used} / {row.cap} spaces
                      </div>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-[#E4DEC9]">
                        <div
                          className={`h-full rounded-full ${
                            row.rem < 0 ? 'bg-[#A63A32]' : 'bg-[#193B2D]'
                          }`}
                          style={{ width: `${Math.min(100, row.pct)}%` }}
                        />
                      </div>
                      <div className="mt-1.5 text-xs text-[#5C6860]">
                        {row.rem >= 0 ? `${row.rem} spaces remaining` : `Short by ${Math.abs(row.rem)}`}
                      </div>
                    </div>
                  ))}
                </div>
              </Card>

              {analysis.overlappingEvents.length > 0 && (
                <Card tone="peach" className="p-4 text-xs text-[#6B421A]">
                  <div className="font-semibold">Shared Venue Overlap Included:</div>
                  <ul className="mt-1 space-y-1">
                    {analysis.overlappingEvents.map((ov) => (
                      <li key={ov.eventId}>
                        {ov.name} ({ov.timeSlot}): +{ov.addedCars} cars, +{ov.addedTwoWheelers}{' '}
                        two-wheelers
                      </li>
                    ))}
                  </ul>
                </Card>
              )}

              <Card tone="ivory" className="space-y-2.5 p-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-[#10291F]">
                  <Car className="h-4 w-4 text-[#193B2D]" />
                  <span>Parking Validation &amp; Warnings</span>
                </div>
                {analysis.warnings.length === 0 ? (
                  <div className="flex items-center gap-2 text-sm text-[#193B2D]">
                    <CheckCircle2 className="h-4 w-4" />
                    <span>All parking categories are within configured capacity.</span>
                  </div>
                ) : (
                  analysis.warnings.map((w, i) => (
                    <div
                      key={i}
                      className={`flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
                        w.severity === 'critical'
                          ? 'border-[#E4C7C2] bg-[#F4E5E2] text-[#78342E]'
                          : w.severity === 'warning'
                          ? 'border-[#E8CEB0] bg-[#F8EBDD] text-[#784A1E]'
                          : 'border-[#CBD8C6] bg-[#E9F0E6] text-[#193B2D]'
                      }`}
                    >
                      {w.severity === 'info' ? (
                        <Info className="mt-0.5 h-4 w-4 shrink-0" />
                      ) : (
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                      )}
                      <span>{w.message}</span>
                    </div>
                  ))
                )}
              </Card>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
