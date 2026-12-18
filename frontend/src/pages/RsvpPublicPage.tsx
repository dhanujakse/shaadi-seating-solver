import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CheckCircle2 } from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card, Input, Select } from '../components/ui';
import type { VehicleMode } from '../types';

export default function RsvpPublicPage() {
  const { token } = useParams();
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<'confirmed' | 'declined'>('confirmed');
  const [vehicleMode, setVehicleMode] = useState<VehicleMode>('car');
  const [notes, setNotes] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    if (!token) return;
    api
      .getRsvp(token)
      .then((d) => {
        setData(d);
        if (d.eventGuest?.vehicleMode) setVehicleMode(d.eventGuest.vehicleMode);
        if (d.eventGuest?.seatingNotes) setNotes(d.eventGuest.seatingNotes);
      })
      .finally(() => setLoading(false));
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) return;
    await api.submitRsvp(token, {
      attendingStatus: status,
      vehicleMode: status === 'confirmed' ? vehicleMode : 'none',
      seatingNotes: notes || undefined,
    });
    setSaved(true);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#F8F5ED] p-4">
      <Card tone="ivory" className="w-full max-w-lg p-6 sm:p-8">
        <div className="mb-6 flex justify-center">
          <img
            src="/assets/logo-transparent.png"
            alt="VivahSthan"
            className="h-10 w-auto object-contain"
          />
        </div>

        {loading ? (
          <div className="h-40 animate-pulse rounded-xl bg-[#EFE9DA]" />
        ) : !data ? (
          <p className="text-center text-sm text-[#78342E]">
            This RSVP invitation link could not be found.
          </p>
        ) : saved ? (
          <div className="space-y-3 py-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[#193B2D]" />
            <h2 className="font-serif-display text-3xl font-semibold text-[#10291F]">
              Response Recorded
            </h2>
            <p className="text-sm text-[#5C6860]">
              Thank you, {data.guest?.name}. Your attendance and travel preference for{' '}
              <strong>{data.event?.name}</strong> have been shared with the organizers.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div className="text-center">
              <Badge tone="gold">{data.wedding?.name}</Badge>
              <h1 className="mt-3 font-serif-display text-3xl font-semibold text-[#10291F]">
                {data.event?.name}
              </h1>
              <p className="mt-1 text-sm text-[#5C6860]">
                {data.event?.date} · {data.event?.startTime}–{data.event?.endTime}
                {data.venue ? ` · ${data.venue.name}` : ''}
              </p>
              <p className="mt-3 text-sm font-medium text-[#193B2D]">
                Invitation for {data.guest?.name}
              </p>
            </div>

            <Select
              label="Will you be attending?"
              value={status}
              onChange={(e) => setStatus(e.target.value as 'confirmed' | 'declined')}
            >
              <option value="confirmed">Yes, happily attending</option>
              <option value="declined">Unable to attend</option>
            </Select>

            {status === 'confirmed' && (
              <Select
                label="Expected Travel Mode (Optional, helps plan parking)"
                value={vehicleMode}
                onChange={(e) => setVehicleMode(e.target.value as VehicleMode)}
              >
                <option value="car">Personal Car</option>
                <option value="two_wheeler">Two-Wheeler</option>
                <option value="bus">Bus / Shared Group Transport</option>
                <option value="taxi">Taxi / Cab</option>
                <option value="none">No Personal Vehicle</option>
              </Select>
            )}

            <Input
              label="Accessibility or Seating Note (Optional)"
              placeholder="e.g., Step-free seating preferred"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />

            <Button type="submit" className="w-full">
              Confirm Response
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}
