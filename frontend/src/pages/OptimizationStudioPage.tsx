import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  LayoutGrid,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { api } from '../api';
import { Badge, Button, Card, Input } from '../components/ui';
import type { OptimizationResult } from '../types';

export default function OptimizationStudioPage() {
  const { weddingId, eventId } = useParams();
  const navigate = useNavigate();
  const [result, setResult] = useState<OptimizationResult | null>(null);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Quick late-guest demo input
  const [lateGuestName, setLateGuestName] = useState('');
  const [lateGuestGroup, setLateGuestGroup] = useState('Nair Family');

  useEffect(() => {
    if (!eventId) return;
    api
      .getLatestOptimization(eventId)
      .then(setResult)
      .catch(() => setResult(null));
  }, [eventId]);

  const handleRun = async (preserveExisting: boolean) => {
    if (!eventId) return;
    setRunning(true);
    setError(null);
    try {
      const res = await api.optimizeEvent(eventId, { preserveExisting });
      setResult(res);
    } catch (e: any) {
      setError(e.message || 'Optimization failed');
    } finally {
      setRunning(false);
    }
  };

  const handleAddLateGuestAndReopt = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!weddingId || !eventId || !lateGuestName.trim()) return;
    setRunning(true);
    try {
      const fg = lateGuestGroup.trim() || undefined;
      await api.createGuest(weddingId, {
        name: lateGuestName.trim(),
        familyGroupName: fg,
        familyGroupId: fg ? `fam_${fg.toLowerCase().replace(/[^a-z0-9]+/g, '_')}` : undefined,
        category: 'Family',
      });
      setLateGuestName('');
      const res = await api.optimizeEvent(eventId, { preserveExisting: true });
      setResult(res);
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="font-serif-display text-4xl font-semibold text-[#10291F]">
            Optimization Studio
          </h1>
          <p className="mt-1 text-sm text-[#5C6860]">
            Powered by Google OR-Tools CP-SAT. Hard accessibility, capacity, and separation rules are never silently violated.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <Button
            variant="secondary"
            onClick={() => handleRun(true)}
            disabled={running}
          >
            <RefreshCw className="h-4 w-4" />
            Minimum-Disruption Re-Solve
          </Button>
          <Button onClick={() => handleRun(false)} disabled={running}>
            <Cpu className="h-4 w-4" />
            {running ? 'Running CP-SAT...' : 'Run Fresh Optimization'}
          </Button>
        </div>
      </div>

      {error && (
        <Card tone="blush" className="p-4 text-sm text-[#78342E]">
          {error}
        </Card>
      )}

      {/* Quick Late-Guest Reallocation Tool */}
      <Card tone="ivory" className="p-5">
        <form onSubmit={handleAddLateGuestAndReopt} className="flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <Input
              label="Late Guest Addition (Minimum-Disruption Test)"
              placeholder="Guest full name..."
              value={lateGuestName}
              onChange={(e) => setLateGuestName(e.target.value)}
            />
          </div>
          <div className="w-52">
            <Input
              label="Family / Group"
              value={lateGuestGroup}
              onChange={(e) => setLateGuestGroup(e.target.value)}
            />
          </div>
          <Button type="submit" variant="gold" disabled={running || !lateGuestName.trim()}>
            <UserPlus className="h-4 w-4" />
            Add &amp; Re-Optimize
          </Button>
        </form>
      </Card>

      {!result ? (
        <Card tone="sage" className="p-8 text-center">
          <Cpu className="mx-auto h-10 w-10 text-[#193B2D]" />
          <h2 className="mt-3 font-serif-display text-2xl font-semibold text-[#10291F]">
            Ready to optimize this event&apos;s seating
          </h2>
          <p className="mx-auto mt-2 max-w-lg text-sm text-[#394A40]">
            Ensure your layout has tables or chairs in the Seating Planner, then click{' '}
            <strong>Run Fresh Optimization</strong> to inspect every solver stage and real metric.
          </p>
          <div className="mt-5 flex justify-center gap-3">
            <Button
              variant="secondary"
              onClick={() =>
                navigate(`/app/weddings/${weddingId}/events/${eventId}/designer`)
              }
            >
              <LayoutGrid className="h-4 w-4" />
              Open Seating Studio
            </Button>
            <Button onClick={() => handleRun(false)} disabled={running}>
              <Cpu className="h-4 w-4" />
              Run Optimizer Now
            </Button>
          </div>
        </Card>
      ) : (
        <>
          {/* Real Solver Metrics */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
            <Card tone="white" className="p-4 tabular-nums">
              <div className="text-xs font-semibold uppercase text-[#5C6860]">Status</div>
              <div className="mt-1 flex items-center gap-2">
                <Badge tone={result.status === 'OPTIMAL' ? 'sage' : result.status === 'FEASIBLE' ? 'gold' : 'blush'}>
                  {result.status}
                </Badge>
                <span className="text-xs text-[#5C6860]">{result.solveDurationMs} ms</span>
              </div>
            </Card>
            <Card tone="sage" className="p-4 tabular-nums">
              <div className="text-xs font-semibold uppercase text-[#193B2D]">Assigned</div>
              <div className="mt-1 font-serif-display text-3xl font-semibold text-[#10291F]">
                {result.assignedCount} / {result.totalSeats}
              </div>
            </Card>
            <Card tone="peach" className="p-4 tabular-nums">
              <div className="text-xs font-semibold uppercase text-[#784A1E]">Preference Fit</div>
              <div className="mt-1 font-serif-display text-3xl font-semibold text-[#10291F]">
                {result.softSatisfactionPercent}%
              </div>
            </Card>
            <Card tone="lavender" className="p-4 tabular-nums">
              <div className="text-xs font-semibold uppercase text-[#473B66]">Guests Moved</div>
              <div className="mt-1 font-serif-display text-3xl font-semibold text-[#10291F]">
                {result.guestsMovedCount}
              </div>
            </Card>
            <Card tone={result.hardViolations.length > 0 ? 'blush' : 'mint'} className="p-4 tabular-nums">
              <div className="text-xs font-semibold uppercase text-[#193B2D]">Hard Violations</div>
              <div className="mt-1 font-serif-display text-3xl font-semibold text-[#10291F]">
                {result.hardViolations.length}
              </div>
            </Card>
          </div>

          {/* 5-Stage Verification Pipeline */}
          <Card tone="white" className="p-6">
            <h2 className="font-serif-display text-2xl font-semibold text-[#10291F]">
              Solver Pipeline Stages ({result.solver})
            </h2>
            <div className="mt-4 space-y-2.5">
              {result.stages.map((st, i) => (
                <div
                  key={st.stage}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#E4DEC9] bg-[#FBF8F1] px-4 py-3 text-sm"
                >
                  <div className="flex items-center gap-3">
                    {st.status === 'passed' ? (
                      <CheckCircle2 className="h-4 w-4 text-[#193B2D]" />
                    ) : (
                      <AlertTriangle className="h-4 w-4 text-[#9F7B38]" />
                    )}
                    <div>
                      <div className="font-medium text-[#10291F]">
                        {i + 1}. {st.label}
                      </div>
                      <div className="text-xs text-[#5C6860]">{st.summary}</div>
                    </div>
                  </div>
                  <span className="text-xs text-[#6B766E] tabular-nums">{st.durationMs} ms</span>
                </div>
              ))}
            </div>
          </Card>

          {/* Explanations & Unassigned Guests */}
          <div className="grid gap-6 md:grid-cols-2">
            <Card tone="ivory" className="p-6">
              <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                Constraint &amp; Decision Explanations
              </h3>
              <ul className="mt-3 space-y-2 text-sm text-[#394A40]">
                {result.explanations.map((ex, i) => (
                  <li key={i} className="flex items-start gap-2">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#193B2D]" />
                    <span>{ex}</span>
                  </li>
                ))}
              </ul>
              {result.suggestedAlternatives.length > 0 && (
                <div className="mt-4 rounded-xl border border-[#E8CEB0] bg-[#F8EBDD] p-3 text-xs text-[#784A1E]">
                  <strong>Suggested Alternatives:</strong>
                  <ul className="mt-1 list-disc pl-4">
                    {result.suggestedAlternatives.map((alt, i) => (
                      <li key={i}>{alt}</li>
                    ))}
                  </ul>
                </div>
              )}
            </Card>

            <Card tone="white" className="p-6">
              <h3 className="font-serif-display text-2xl font-semibold text-[#10291F]">
                Unassigned Guests ({result.unassignedGuests.length})
              </h3>
              {result.unassignedGuests.length === 0 ? (
                <p className="mt-3 text-sm text-[#193B2D]">
                  All active attending guests have been placed with zero hard constraint violations.
                </p>
              ) : (
                <ul className="mt-3 space-y-2">
                  {result.unassignedGuests.map((u) => (
                    <li
                      key={u.guestId}
                      className="rounded-xl border border-[#E4C7C2] bg-[#F4E5E2] px-3.5 py-2.5 text-xs text-[#78342E]"
                    >
                      <strong>{u.name}:</strong> {u.reason}
                    </li>
                  ))}
                </ul>
              )}
              <div className="mt-4">
                <Button
                  size="sm"
                  onClick={() =>
                    navigate(`/app/weddings/${weddingId}/events/${eventId}/designer`)
                  }
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                  Inspect &amp; Fine-Tune in 2D / 3D Studio
                </Button>
              </div>
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
