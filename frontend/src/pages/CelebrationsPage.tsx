import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, CalendarRange, FolderHeart, Plus, Sparkles } from 'lucide-react';
import { api } from '../api';
import type { Wedding } from '../types';
import { Badge, Button, Card, EmptyState, Input, Modal } from '../components/ui';

export default function CelebrationsPage() {
  const navigate = useNavigate();
  const [weddings, setWeddings] = useState<Wedding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const [name, setName] = useState('');
  const [coupleNames, setCoupleNames] = useState('');
  const [startDate, setStartDate] = useState('2026-12-26');
  const [endDate, setEndDate] = useState('2026-12-28');
  const [organizerName, setOrganizerName] = useState('');
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const load = async () => {
    setLoading(true);
    setError(null);
    try {
      const list = await api.listWeddings();
      setWeddings(list);
    } catch (e: any) {
      setError(e.message || 'Could not load celebrations. Ensure backend API is running.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !organizerName.trim()) return;
    setSubmitting(true);
    try {
      const created = await api.createWedding({
        name: name.trim(),
        coupleOrFamilyNames: coupleNames.trim() || undefined,
        startDate,
        endDate,
        organizerName: organizerName.trim(),
        description: description.trim() || undefined,
      });
      setModalOpen(false);
      navigate(`/app/weddings/${created.weddingId}/overview`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSeedSample = async () => {
    setSeeding(true);
    try {
      const sample = await api.seedSampleWedding();
      navigate(`/app/weddings/${sample.weddingId}/overview`);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setSeeding(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
            My Celebrations
          </h1>
          <p className="mt-1 text-sm text-[#5C6860]">
            One celebration project holds your shared guest directory, venues, and independent event layouts.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={handleSeedSample} disabled={seeding}>
            <Sparkles className="h-4 w-4 text-[#9F7B38]" />
            {seeding ? 'Creating Sample...' : 'Load Sample Celebration'}
          </Button>
          <Button onClick={() => setModalOpen(true)}>
            <Plus className="h-4 w-4" />
            Create Celebration
          </Button>
        </div>
      </div>

      {error && (
        <Card tone="blush" className="p-4 text-sm text-[#78342E]">
          {error}
        </Card>
      )}

      {loading ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-44 animate-pulse rounded-2xl bg-[#EFE9DA]" />
          ))}
        </div>
      ) : weddings.length === 0 ? (
        <EmptyState
          icon={<FolderHeart className="h-7 w-7" />}
          title="Begin your first celebration plan"
          description="Create a celebration in under a minute, or load a multi-event sample celebration to explore 2D + 3D seating and OR-Tools optimization right away."
          action={
            <div className="flex flex-wrap justify-center gap-3">
              <Button onClick={() => setModalOpen(true)}>
                <Plus className="h-4 w-4" />
                Create Celebration
              </Button>
              <Button variant="secondary" onClick={handleSeedSample} disabled={seeding}>
                <Sparkles className="h-4 w-4 text-[#9F7B38]" />
                {seeding ? 'Loading Sample...' : 'Load Sample (3 Events · 24 Guests)'}
              </Button>
            </div>
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {weddings.map((w, idx) => (
            <Card
              key={w.weddingId}
              tone={idx % 3 === 0 ? 'white' : idx % 3 === 1 ? 'sage' : 'ivory'}
              className="flex flex-col justify-between p-6"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <Badge tone="gold">Wedding Project</Badge>
                  <span className="text-xs text-[#6B766E] tabular-nums">
                    {w.startDate}
                  </span>
                </div>
                <h2 className="mt-3 font-serif-display text-2xl font-semibold text-[#10291F]">
                  {w.name}
                </h2>
                {w.coupleOrFamilyNames && (
                  <p className="mt-1 text-sm font-medium text-[#193B2D]">{w.coupleOrFamilyNames}</p>
                )}
                <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-[#5C6860]">
                  {w.description || `Organized by ${w.organizerName}`}
                </p>
              </div>

              <div className="mt-5 flex items-center justify-between border-t border-[#E4DEC9] pt-4">
                <span className="inline-flex items-center gap-1.5 text-xs text-[#5C6860]">
                  <CalendarRange className="h-3.5 w-3.5" />
                  {w.startDate} – {w.endDate}
                </span>
                <Button
                  size="sm"
                  onClick={() => navigate(`/app/weddings/${w.weddingId}/overview`)}
                >
                  Open
                  <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={modalOpen} onClose={() => setModalOpen(false)} title="Create Celebration">
        <form onSubmit={handleCreate} className="space-y-4">
          <Input
            label="Celebration / Project Name *"
            placeholder="e.g., Arjun & Meera Wedding"
            value={name}
            onChange={(e) => setName(e.target.value)}
            required
          />
          <Input
            label="Couple or Family Names (Optional)"
            placeholder="e.g., Nair & Malhotra Families"
            value={coupleNames}
            onChange={(e) => setCoupleNames(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Start Date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              required
            />
            <Input
              label="End Date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              required
            />
          </div>
          <Input
            label="Organizer Name *"
            placeholder="e.g., Priya Sharma"
            value={organizerName}
            onChange={(e) => setOrganizerName(e.target.value)}
            required
          />
          <label className="block space-y-1.5">
            <span className="block text-xs font-semibold uppercase tracking-wide text-[#4D5A52]">
              Notes (Optional)
            </span>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Traditions, winter outdoor notes, or venue context..."
              className="w-full rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#10291F] focus:border-[#193B2D] focus:outline-none"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Creating...' : 'Create Celebration'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
