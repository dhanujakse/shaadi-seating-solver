import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Building2, Plus, Snowflake, Trash2 } from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card, EmptyState, Input, Modal, Select } from '../components/ui';
import type { Venue } from '../types';

export default function VenuesPage() {
  const { weddingId } = useParams();
  const [venues, setVenues] = useState<Venue[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);

  const [name, setName] = useState('');
  const [venueType, setVenueType] = useState('community_hall');
  const [classification, setClassification] = useState<'indoor' | 'outdoor' | 'hybrid'>('indoor');
  const [widthFt, setWidthFt] = useState(80);
  const [lengthFt, setLengthFt] = useState(60);
  const [seatingCapacity, setSeatingCapacity] = useState(180);
  const [carCap, setCarCap] = useState(40);
  const [twoWCap, setTwoWCap] = useState(30);
  const [busCap, setBusCap] = useState(2);
  const [accCap, setAccCap] = useState(4);
  const [overflowCap, setOverflowCap] = useState(15);
  const [accSummary, setAccSummary] = useState('Ground-floor step-free entrance');

  const load = async () => {
    if (!weddingId) return;
    setLoading(true);
    try {
      setVenues(await api.listVenues(weddingId));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [weddingId]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weddingId || !name.trim()) return;
    await api.createVenue(weddingId, {
      name: name.trim(),
      venueType,
      classification,
      widthFt: Number(widthFt),
      lengthFt: Number(lengthFt),
      seatingCapacity: Number(seatingCapacity),
      accessibilitySummary: accSummary.trim() || undefined,
      zones: [
        {
          zoneId: 'z_main',
          name: classification === 'outdoor' ? 'Open Lawn Area' : 'Main Covered Hall',
          zoneType: 'seating',
          comfortType: classification === 'outdoor' ? 'outdoor_exposed' : 'indoor',
          x: 40,
          y: 40,
          width: 920,
          height: 600,
        },
      ],
      parkingCapacity: {
        car: Number(carCap),
        twoWheeler: Number(twoWCap),
        bus: Number(busCap),
        van: 3,
        accessible: Number(accCap),
        vip: 4,
        valet: 0,
        overflow: Number(overflowCap),
      },
    });
    setModalOpen(false);
    setName('');
    await load();
  };

  const handleDelete = async (id: string) => {
    await api.deleteVenue(id);
    await load();
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
            Venue &amp; Comfort Setup
          </h1>
          <p className="mt-1 text-sm text-[#5C6860]">
            Configure marriage halls, community halls, gardens, or open-air lawns. Events can share a physical venue across separate time slots.
          </p>
        </div>
        <Button onClick={() => setModalOpen(true)}>
          <Plus className="h-4 w-4" />
          Add Venue
        </Button>
      </div>

      {loading ? (
        <div className="h-48 animate-pulse rounded-2xl bg-[#EFE9DA]" />
      ) : venues.length === 0 ? (
        <EmptyState
          icon={<Building2 className="h-7 w-7" />}
          title="No venues added yet"
          description="Add your indoor hall, community hall, or outdoor lawn with dimensions, winter comfort classification, and parking capacities."
          action={
            <Button onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Configure First Venue
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {venues.map((v, idx) => (
            <Card key={v.venueId} tone={idx % 2 === 0 ? 'white' : 'ivory'} className="p-6">
              <div className="flex items-start justify-between">
                <div className="flex flex-wrap gap-2">
                  <Badge tone={v.classification === 'indoor' ? 'sage' : 'peach'}>
                    {v.classification}
                  </Badge>
                  <Badge tone="neutral">{v.venueType.replace('_', ' ')}</Badge>
                </div>
                <button
                  onClick={() => handleDelete(v.venueId)}
                  className="rounded-lg p-1.5 text-[#78342E] hover:bg-[#F4E5E2] cursor-pointer"
                  aria-label="Delete venue"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>

              <h2 className="mt-3 font-serif-display text-2xl font-semibold text-[#10291F]">
                {v.name}
              </h2>
              <p className="mt-1 text-xs text-[#5C6860] tabular-nums">
                Dimensions: {v.widthFt} ft × {v.lengthFt} ft · Max Seating: {v.seatingCapacity}
              </p>
              {v.accessibilitySummary && (
                <p className="mt-2 text-xs text-[#394A40]">{v.accessibilitySummary}</p>
              )}

              <div className="mt-4 grid grid-cols-4 gap-2 rounded-xl border border-[#E4DEC9] bg-[#F8F5ED] p-3 text-center text-xs tabular-nums">
                <div>
                  <div className="font-semibold text-[#10291F]">{v.parkingCapacity.car}</div>
                  <div className="text-[#5C6860]">Cars</div>
                </div>
                <div>
                  <div className="font-semibold text-[#10291F]">{v.parkingCapacity.twoWheeler}</div>
                  <div className="text-[#5C6860]">2-Wheelers</div>
                </div>
                <div>
                  <div className="font-semibold text-[#10291F]">{v.parkingCapacity.accessible}</div>
                  <div className="text-[#5C6860]">Accessible</div>
                </div>
                <div>
                  <div className="font-semibold text-[#10291F]">{v.parkingCapacity.overflow}</div>
                  <div className="text-[#5C6860]">Overflow</div>
                </div>
              </div>

              {v.zones.length > 0 && (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {v.zones.map((z) => (
                    <Badge key={z.zoneId} tone="lavender">
                      <Snowflake className="h-3 w-3" />
                      {z.name}: {z.comfortType.replace('_', ' ')}
                    </Badge>
                  ))}
                </div>
              )}
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Configure Physical Venue">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Venue Name *"
            placeholder="e.g., Shantiniketan Community Hall or Garden Courtyard"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <div className="grid grid-cols-2 gap-3">
            <Select label="Venue Type" value={venueType} onChange={(e) => setVenueType(e.target.value)}>
              <option value="community_hall">Community Hall</option>
              <option value="marriage_hall">Marriage Hall</option>
              <option value="banquet_hall">Banquet Hall</option>
              <option value="outdoor_lawn">Outdoor Lawn</option>
              <option value="garden">Garden</option>
              <option value="open_air">Open-Air Courtyard</option>
              <option value="multi_area">Multiple Connected Areas</option>
              <option value="custom">Custom Venue</option>
            </Select>
            <Select
              label="Indoor / Outdoor"
              value={classification}
              onChange={(e) => setClassification(e.target.value as 'indoor' | 'outdoor' | 'hybrid')}
            >
              <option value="indoor">Indoor</option>
              <option value="outdoor">Outdoor</option>
              <option value="hybrid">Hybrid (Covered + Exposed)</option>
            </Select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <Input label="Width (ft)" type="number" value={widthFt} onChange={(e) => setWidthFt(Number(e.target.value))} />
            <Input label="Length (ft)" type="number" value={lengthFt} onChange={(e) => setLengthFt(Number(e.target.value))} />
            <Input label="Seating Cap." type="number" value={seatingCapacity} onChange={(e) => setSeatingCapacity(Number(e.target.value))} />
          </div>
          <div className="grid grid-cols-5 gap-2">
            <Input label="Cars" type="number" value={carCap} onChange={(e) => setCarCap(Number(e.target.value))} />
            <Input label="2-Whl" type="number" value={twoWCap} onChange={(e) => setTwoWCap(Number(e.target.value))} />
            <Input label="Buses" type="number" value={busCap} onChange={(e) => setBusCap(Number(e.target.value))} />
            <Input label="Access." type="number" value={accCap} onChange={(e) => setAccCap(Number(e.target.value))} />
            <Input label="Overfl." type="number" value={overflowCap} onChange={(e) => setOverflowCap(Number(e.target.value))} />
          </div>
          <Input
            label="Accessibility & Route Notes"
            value={accSummary}
            onChange={(e) => setAccSummary(e.target.value)}
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Save Venue</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
