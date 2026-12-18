import React, { useEffect, useState } from 'react';
import { useOutletContext, useParams } from 'react-router-dom';
import { Save } from 'lucide-react';
import { api } from '../api';
import type { WorkspaceContextValue } from '../components/AppShell';
import { Button, Card, Input } from '../components/ui';

export default function SettingsPage() {
  const { weddingId } = useParams();
  const { wedding, refreshWorkspace } = useOutletContext<WorkspaceContextValue>();
  const [name, setName] = useState('');
  const [couple, setCouple] = useState('');
  const [organizer, setOrganizer] = useState('');
  const [groupsText, setGroupsText] = useState('');
  const [savedMsg, setSavedMsg] = useState(false);

  useEffect(() => {
    if (!wedding) return;
    setName(wedding.name);
    setCouple(wedding.coupleOrFamilyNames || '');
    setOrganizer(wedding.organizerName);
    setGroupsText(wedding.customGroupLabels.join(', '));
  }, [wedding]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weddingId) return;
    const labels = groupsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    await api.updateWedding(weddingId, {
      name: name.trim(),
      coupleOrFamilyNames: couple.trim() || undefined,
      organizerName: organizer.trim(),
      customGroupLabels: labels,
    });
    await refreshWorkspace();
    setSavedMsg(true);
    setTimeout(() => setSavedMsg(false), 2500);
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
          Celebration Settings &amp; Terminology
        </h1>
        <p className="mt-1 text-sm text-[#5C6860]">
          Customize celebration names and guest group categories to match your family&apos;s cultural traditions.
        </p>
      </div>

      <Card tone="ivory" className="p-6">
        <form onSubmit={handleSave} className="space-y-4">
          <Input label="Celebration Name" value={name} onChange={(e) => setName(e.target.value)} required />
          <Input
            label="Couple or Family Names (Optional)"
            value={couple}
            onChange={(e) => setCouple(e.target.value)}
          />
          <Input
            label="Organizer Name"
            value={organizer}
            onChange={(e) => setOrganizer(e.target.value)}
            required
          />
          <Input
            label="Custom Guest Group Labels (comma-separated)"
            value={groupsText}
            onChange={(e) => setGroupsText(e.target.value)}
            hint="Use neutral or tradition-specific labels such as Side A Family, Side B Family, Friends, Elders, VIP."
          />
          <div className="flex items-center gap-3 pt-2">
            <Button type="submit">
              <Save className="h-4 w-4" />
              Save Settings
            </Button>
            {savedMsg && <span className="text-sm font-medium text-[#193B2D]">Settings saved.</span>}
          </div>
        </form>
      </Card>
    </div>
  );
}
