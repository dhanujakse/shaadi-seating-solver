import React, { useEffect, useMemo, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import {
  Accessibility,
  Copy,
  Plus,
  Search,
  Snowflake,
  Trash2,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { api } from '../api';
import type { WorkspaceContextValue } from '../components/AppShell';
import { Badge, Button, Card, EmptyState, Input, Modal, Select } from '../components/ui';
import type { AttendanceStatus, EventGuest, Guest } from '../types';

const STATUS_BADGE: Record<AttendanceStatus, 'sage' | 'gold' | 'blush' | 'neutral' | 'peach'> = {
  confirmed: 'sage',
  expected: 'gold',
  manually_estimated: 'peach',
  not_responded: 'neutral',
  declined: 'blush',
};

export default function GuestsPage() {
  const { weddingId } = useParams();
  const { wedding, events, activeEvent } = useOutletContext<WorkspaceContextValue>();

  const [guests, setGuests] = useState<Guest[]>([]);
  const [selectedEventId, setSelectedEventId] = useState<string>('');
  const [attendance, setAttendance] = useState<Record<string, EventGuest>>({});
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState('ALL');
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [bulkOpen, setBulkOpen] = useState(false);
  const [editingGuest, setEditingGuest] = useState<Guest | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Form states
  const [entryMode, setEntryMode] = useState<'individual' | 'couple' | 'family'>('individual');
  const [gName, setGName] = useState('');
  const [gPartnerName, setGPartnerName] = useState('');
  const [gFamilyMembers, setGFamilyMembers] = useState('');
  const [gPhone, setGPhone] = useState('');
  const [gFamilyGroup, setGFamilyGroup] = useState('');
  const [gCategory, setGCategory] = useState('Family');
  const [gAge, setGAge] = useState<'adult' | 'elderly' | 'child'>('adult');
  const [gAccessible, setGAccessible] = useState(false);
  const [gSheltered, setGSheltered] = useState(false);
  const [gShortWalk, setGShortWalk] = useState(false);
  const [gIncompatibleId, setGIncompatibleId] = useState('');
  const [bulkText, setBulkText] = useState(
    'Meenakshi Iyer, Iyer Family, Relatives, elderly, yes\nSubramanian Iyer, Iyer Family, Relatives, elderly, no\nAnanya Rao, Rao Friends, Friends, adult, no',
  );

  const effEventId = selectedEventId || activeEvent?.eventId || events[0]?.eventId || '';

  const loadGuests = async () => {
    if (!weddingId) return;
    setLoading(true);
    try {
      const list = await api.listGuests(weddingId);
      setGuests(list);
      if (effEventId) {
        const att = await api.listAttendance(effEventId);
        setAttendance(Object.fromEntries(att.map((a) => [a.guestId, a])));
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadGuests();
  }, [weddingId, effEventId]);

  const categories = wedding?.customGroupLabels || [
    'Family',
    'Relatives',
    'Friends',
    'Colleagues',
    'VIP',
    'Elderly',
    'Children',
  ];

  const familyGroups = useMemo(() => {
    const set = new Set<string>();
    guests.forEach((g) => {
      if (g.familyGroupName) set.add(g.familyGroupName);
    });
    return Array.from(set).sort();
  }, [guests]);

  const filteredGuests = useMemo(() => {
    return guests.filter((g) => {
      const q = search.trim().toLowerCase();
      const matchesQ =
        !q ||
        g.name.toLowerCase().includes(q) ||
        (g.familyGroupName || '').toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q);
      const matchesGrp =
        groupFilter === 'ALL' ||
        g.category === groupFilter ||
        g.familyGroupName === groupFilter;
      return matchesQ && matchesGrp;
    });
  }, [guests, search, groupFilter]);

  const openAdd = () => {
    setEditingGuest(null);
    setEntryMode('individual');
    setGName('');
    setGPartnerName('');
    setGFamilyMembers('');
    setGPhone('');
    setGFamilyGroup('');
    setGCategory(categories[0] || 'Family');
    setGAge('adult');
    setGAccessible(false);
    setGSheltered(false);
    setGShortWalk(false);
    setGIncompatibleId('');
    setAddOpen(true);
  };

  const openEdit = (g: Guest) => {
    setEditingGuest(g);
    setEntryMode('individual');
    setGName(g.name);
    setGPhone(g.phone || '');
    setGFamilyGroup(g.familyGroupName || '');
    setGCategory(g.category);
    setGAge(g.ageCategory || 'adult');
    setGAccessible(g.requiresAccessibleSeat);
    setGSheltered(g.comfortPreferences.preferSheltered);
    setGShortWalk(g.comfortPreferences.preferShortWalk);
    setGIncompatibleId(g.incompatibleGuestIds[0] || '');
    setAddOpen(true);
  };

  const handleSaveGuest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weddingId) return;
    const famName = gFamilyGroup.trim() || (entryMode !== 'individual' ? `${gName.trim()} Family` : undefined);
    const famId = famName ? `fam_${famName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}` : undefined;

    if (editingGuest) {
      await api.updateGuest(editingGuest.guestId, {
        name: gName.trim(),
        phone: gPhone.trim() || undefined,
        familyGroupId: famId,
        familyGroupName: famName,
        category: gCategory,
        ageCategory: gAge,
        requiresAccessibleSeat: gAccessible,
        comfortPreferences: {
          preferSheltered: gSheltered,
          preferShortWalk: gShortWalk,
          preferNearIndoor: gShortWalk,
        },
        incompatibleGuestIds: gIncompatibleId ? [gIncompatibleId] : [],
      });
    } else if (entryMode === 'individual') {
      await api.createGuest(weddingId, {
        name: gName.trim(),
        phone: gPhone.trim() || undefined,
        familyGroupId: famId,
        familyGroupName: famName,
        category: gCategory,
        ageCategory: gAge,
        requiresAccessibleSeat: gAccessible,
        comfortPreferences: {
          preferSheltered: gSheltered,
          preferShortWalk: gShortWalk,
          preferNearIndoor: gShortWalk,
        },
        incompatibleGuestIds: gIncompatibleId ? [gIncompatibleId] : [],
      });
    } else if (entryMode === 'couple') {
      await api.bulkCreateGuests(weddingId, [
        {
          name: gName.trim(),
          phone: gPhone.trim() || undefined,
          familyGroupId: famId,
          familyGroupName: famName,
          category: gCategory,
          ageCategory: gAge,
          requiresAccessibleSeat: gAccessible,
          comfortPreferences: { preferSheltered: gSheltered, preferShortWalk: gShortWalk, preferNearIndoor: gShortWalk },
        },
        {
          name: gPartnerName.trim(),
          familyGroupId: famId,
          familyGroupName: famName,
          category: gCategory,
          ageCategory: gAge,
          requiresAccessibleSeat: false,
          comfortPreferences: { preferSheltered: gSheltered, preferShortWalk: gShortWalk, preferNearIndoor: gShortWalk },
        },
      ]);
    } else {
      const lines = [gName.trim(), ...gFamilyMembers.split('\n').map((s) => s.trim()).filter(Boolean)];
      await api.bulkCreateGuests(
        weddingId,
        lines.map((memberName, idx) => ({
          name: memberName,
          familyGroupId: famId,
          familyGroupName: famName,
          category: gCategory,
          ageCategory: idx === 0 ? gAge : 'adult',
          requiresAccessibleSeat: idx === 0 ? gAccessible : false,
          comfortPreferences: { preferSheltered: gSheltered, preferShortWalk: gShortWalk, preferNearIndoor: gShortWalk },
        })),
      );
    }
    setAddOpen(false);
    await loadGuests();
  };

  const handleBulkImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weddingId) return;
    const rows = bulkText
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        const [name, fam, cat, age, acc] = line.split(',').map((s) => (s || '').trim());
        const famName = fam || undefined;
        const famId = famName ? `fam_${famName.toLowerCase().replace(/[^a-z0-9]+/g, '_')}` : undefined;
        const ageNorm = age === 'elderly' || age === 'child' ? age : 'adult';
        const isAcc = acc?.toLowerCase() === 'yes' || acc?.toLowerCase() === 'true';
        return {
          name,
          familyGroupId: famId,
          familyGroupName: famName,
          category: cat || 'Family',
          ageCategory: ageNorm as 'adult' | 'elderly' | 'child',
          requiresAccessibleSeat: isAcc,
          comfortPreferences: {
            preferSheltered: ageNorm === 'elderly',
            preferShortWalk: ageNorm === 'elderly',
            preferNearIndoor: ageNorm === 'elderly',
          },
        };
      })
      .filter((r) => r.name);
    if (rows.length > 0) {
      await api.bulkCreateGuests(weddingId, rows);
    }
    setBulkOpen(false);
    await loadGuests();
  };

  const handleStatusChange = async (guestId: string, status: AttendanceStatus) => {
    if (!effEventId) return;
    const cur = attendance[guestId];
    const updated = await api.updateAttendance(effEventId, [
      { guestId, attendingStatus: status, vehicleMode: cur?.vehicleMode ?? null },
    ]);
    if (updated[0]) {
      setAttendance((prev) => ({ ...prev, [guestId]: updated[0] }));
    }
  };

  const handleCopyRsvp = (token: string, guestId: string) => {
    const url = `${window.location.origin}/rsvp/${token}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopiedId(guestId);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleDelete = async (guestId: string) => {
    await api.deleteGuest(guestId);
    await loadGuests();
  };

  const activeCount = Object.values(attendance).filter((a) =>
    ['expected', 'confirmed', 'manually_estimated'].includes(a.attendingStatus),
  ).length;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
            Shared Guest Directory
          </h1>
          <p className="mt-1 text-sm text-[#5C6860]">
            Add individuals, couples, or whole families manually. Digital RSVP is optional—non-responders are never marked absent automatically.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button variant="secondary" onClick={() => setBulkOpen(true)}>
            <Upload className="h-4 w-4" />
            Bulk Import
          </Button>
          <Button onClick={openAdd}>
            <UserPlus className="h-4 w-4" />
            Add Guest / Family
          </Button>
        </div>
      </div>

      {/* Filters & Event Attendance Selector */}
      <Card tone="ivory" className="grid gap-3 p-4 sm:grid-cols-12 sm:items-end">
        <div className="sm:col-span-4">
          <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#4D5A52]">
            Search Guests
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-[#8A8982]" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Name, family group, or category..."
              className="w-full rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] py-2 pr-3 pl-9 text-sm text-[#10291F] focus:border-[#193B2D] focus:outline-none"
            />
          </div>
        </div>

        <div className="sm:col-span-3">
          <Select
            label="Filter Group / Category"
            value={groupFilter}
            onChange={(e) => setGroupFilter(e.target.value)}
          >
            <option value="ALL">All Guests ({guests.length})</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                Category: {c}
              </option>
            ))}
            {familyGroups.map((f) => (
              <option key={f} value={f}>
                Family: {f}
              </option>
            ))}
          </Select>
        </div>

        <div className="sm:col-span-5">
          <Select
            label={`Event Attendance (${activeCount} active)`}
            value={effEventId}
            onChange={(e) => setSelectedEventId(e.target.value)}
          >
            {events.length === 0 ? (
              <option value="">No events yet</option>
            ) : (
              events.map((ev) => (
                <option key={ev.eventId} value={ev.eventId}>
                  {ev.name} ({ev.date})
                </option>
              ))
            )}
          </Select>
        </div>
      </Card>

      {loading ? (
        <div className="h-60 animate-pulse rounded-2xl bg-[#EFE9DA]" />
      ) : filteredGuests.length === 0 ? (
        <EmptyState
          icon={<Users className="h-7 w-7" />}
          title="No guests match yet"
          description="Add individual guests, couples, or an entire family at once—no mobile app required for your guests."
          action={
            <Button onClick={openAdd}>
              <Plus className="h-4 w-4" />
              Add First Guest
            </Button>
          }
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-[#E4DEC9] bg-[#FBF8F1] text-xs font-semibold uppercase tracking-wide text-[#5C6860]">
                <tr>
                  <th className="px-4 py-3">Guest</th>
                  <th className="px-4 py-3">Family / Group</th>
                  <th className="px-4 py-3">Needs &amp; Comfort</th>
                  <th className="px-4 py-3">Event Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFE9DA]">
                {filteredGuests.map((g) => {
                  const eg = attendance[g.guestId];
                  const status: AttendanceStatus = eg?.attendingStatus || 'expected';
                  return (
                    <tr key={g.guestId} className="hover:bg-[#FBF8F1]/80">
                      <td className="px-4 py-3">
                        <div className="font-medium text-[#10291F]">{g.name}</div>
                        <div className="text-xs text-[#6B766E]">
                          {g.ageCategory ? `${g.ageCategory} · ` : ''}
                          {g.phone || 'Manual entry'}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          <Badge tone="sage">{g.category}</Badge>
                          {g.familyGroupName && <Badge tone="neutral">{g.familyGroupName}</Badge>}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1.5">
                          {g.requiresAccessibleSeat && (
                            <Badge tone="lavender">
                              <Accessibility className="h-3 w-3" /> Accessible
                            </Badge>
                          )}
                          {g.comfortPreferences.preferSheltered && (
                            <Badge tone="peach">
                              <Snowflake className="h-3 w-3" /> Sheltered
                            </Badge>
                          )}
                          {g.incompatibleGuestIds.length > 0 && (
                            <Badge tone="blush">Separation rule</Badge>
                          )}
                          {!g.requiresAccessibleSeat &&
                            !g.comfortPreferences.preferSheltered &&
                            g.incompatibleGuestIds.length === 0 && (
                              <span className="text-xs text-[#8A8982]">Standard</span>
                            )}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        {effEventId ? (
                          <div className="flex items-center gap-2">
                            <select
                              value={status}
                              onChange={(e) =>
                                handleStatusChange(g.guestId, e.target.value as AttendanceStatus)
                              }
                              className="rounded-lg border border-[#DFD9C9] bg-[#FFFFFF] px-2.5 py-1 text-xs font-medium text-[#10291F]"
                            >
                              <option value="expected">Expected</option>
                              <option value="confirmed">Confirmed</option>
                              <option value="manually_estimated">Manually Estimated</option>
                              <option value="not_responded">Not Responded</option>
                              <option value="declined">Declined</option>
                            </select>
                            <Badge tone={STATUS_BADGE[status]}>{status.replace('_', ' ')}</Badge>
                          </div>
                        ) : (
                          <span className="text-xs text-[#8A8982]">Create an event first</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {eg?.rsvpToken && (
                            <button
                              onClick={() => handleCopyRsvp(eg.rsvpToken, g.guestId)}
                              title="Copy optional RSVP link"
                              className="rounded-lg px-2 py-1 text-xs font-medium text-[#193B2D] hover:bg-[#E9F0E6] cursor-pointer"
                            >
                              <Copy className="inline h-3.5 w-3.5 mr-1" />
                              {copiedId === g.guestId ? 'Copied' : 'RSVP'}
                            </button>
                          )}
                          <button
                            onClick={() => openEdit(g)}
                            className="rounded-lg px-2 py-1 text-xs font-medium text-[#193B2D] hover:bg-[#E9F0E6] cursor-pointer"
                          >
                            Edit
                          </button>
                          <button
                            onClick={() => handleDelete(g.guestId)}
                            className="rounded-lg p-1.5 text-[#78342E] hover:bg-[#F4E5E2] cursor-pointer"
                            aria-label={`Delete ${g.name}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Add / Edit Guest Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title={editingGuest ? 'Edit Guest Profile' : 'Add Guest, Couple, or Family'}
      >
        <form onSubmit={handleSaveGuest} className="space-y-4">
          {!editingGuest && (
            <div className="grid grid-cols-3 gap-2 rounded-xl bg-[#EFE9DA] p-1">
              {(['individual', 'couple', 'family'] as const).map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => setEntryMode(m)}
                  className={`rounded-lg py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                    entryMode === m ? 'bg-[#193B2D] text-white' : 'text-[#4D5A52]'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          )}

          <Input
            label={entryMode === 'family' ? 'Primary Family Member Name *' : 'Full Name *'}
            value={gName}
            onChange={(e) => setGName(e.target.value)}
            required
          />

          {entryMode === 'couple' && (
            <Input
              label="Partner / Second Guest Name *"
              value={gPartnerName}
              onChange={(e) => setGPartnerName(e.target.value)}
              required
            />
          )}

          {entryMode === 'family' && (
            <label className="block space-y-1.5">
              <span className="block text-xs font-semibold uppercase tracking-wide text-[#4D5A52]">
                Additional Family Members (one per line)
              </span>
              <textarea
                rows={3}
                value={gFamilyMembers}
                onChange={(e) => setGFamilyMembers(e.target.value)}
                placeholder={'Grandmother\nParent 1\nChild 1'}
                className="w-full rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] px-3.5 py-2 text-sm text-[#10291F]"
              />
            </label>
          )}

          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Family / Group Label"
              placeholder="e.g., Sharma Family"
              value={gFamilyGroup}
              onChange={(e) => setGFamilyGroup(e.target.value)}
            />
            <Select label="Category" value={gCategory} onChange={(e) => setGCategory(e.target.value)}>
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <Select
              label="Age Category (Optional)"
              value={gAge}
              onChange={(e) => setGAge(e.target.value as 'adult' | 'elderly' | 'child')}
            >
              <option value="adult">Adult</option>
              <option value="elderly">Elderly Guest</option>
              <option value="child">Child</option>
            </Select>
            <Input
              label="Phone (Optional)"
              placeholder="Optional"
              value={gPhone}
              onChange={(e) => setGPhone(e.target.value)}
            />
          </div>

          <div className="space-y-2 rounded-xl border border-[#E4DEC9] bg-[#FFFFFF] p-3 text-sm">
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={gAccessible}
                onChange={(e) => setGAccessible(e.target.checked)}
              />
              <span>Requires step-free / accessible seating (Hard constraint)</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={gSheltered}
                onChange={(e) => setGSheltered(e.target.checked)}
              />
              <span>Prefers sheltered / covered / heated winter seating</span>
            </label>
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={gShortWalk}
                onChange={(e) => setGShortWalk(e.target.checked)}
              />
              <span>Prefers shorter walking distance near entrance</span>
            </label>
          </div>

          {guests.length > 0 && (
            <Select
              label="Must Not Sit Together With (Optional Hard Rule)"
              value={gIncompatibleId}
              onChange={(e) => setGIncompatibleId(e.target.value)}
            >
              <option value="">None</option>
              {guests
                .filter((x) => x.guestId !== editingGuest?.guestId)
                .map((x) => (
                  <option key={x.guestId} value={x.guestId}>
                    {x.name} ({x.familyGroupName || x.category})
                  </option>
                ))}
            </Select>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setAddOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">{editingGuest ? 'Save Profile' : 'Add to Directory'}</Button>
          </div>
        </form>
      </Modal>

      {/* Bulk Import Modal */}
      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Import Guests">
        <form onSubmit={handleBulkImport} className="space-y-4">
          <p className="text-xs text-[#5C6860]">
            Enter one guest per line as: <code>Name, Family Group, Category, Age (adult|elderly|child), Accessible (yes|no)</code>
          </p>
          <textarea
            rows={7}
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            className="w-full rounded-xl border border-[#DFD9C9] bg-[#FFFFFF] p-3 font-mono text-xs text-[#10291F]"
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setBulkOpen(false)}>
              Cancel
            </Button>
            <Button type="submit">Import Guests</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
