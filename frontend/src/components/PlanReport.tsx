/** What a plan keeps, what it does not and why, in the order in which it was worked out. */
import { Check as Tick, TriangleAlert } from 'lucide-react';
import { count } from '../lib';
import type { PlanReport as Report, PriorityResult } from '../types';

export default function PlanReport({ report }: { report: Report }) {
  const levels: [string, PriorityResult][] = [['High priority', report.high], ['Medium priority', report.medium], ['Low priority', report.low]];
  return (
    <div className="space-y-3 text-base text-[#36463D]">
      <p>{report.summary}</p>
      <ul className="space-y-2">
        <Line good={report.hardSatisfied === report.hardChecked} title="Must be kept" done={report.hardSatisfied} of={report.hardChecked}>
          {report.hardConflicts.map((c) => <p key={c.message}>{c.message} {c.suggestion}</p>)}
        </Line>
        {levels.filter(([, r]) => r.satisfied + r.unsatisfied > 0).map(([title, r]) => (
          <Line key={title} good={!r.unsatisfied} title={title} done={r.satisfied} of={r.satisfied + r.unsatisfied}>
            {r.missed.length > 0 && (
              <details>
                <summary className="cursor-pointer underline underline-offset-4">What was not possible, and why</summary>
                <ul className="mt-1 max-h-56 space-y-2 overflow-y-auto">
                  {r.missed.map((m) => <li key={m.constraintId + m.reason}><strong>{m.description}</strong>{m.guests.length > 0 && !m.guests.every((g) => m.description.includes(g)) && ` (${m.guests.slice(0, 4).join(', ')}${m.guests.length > 4 ? '…' : ''})`}<span className="block">{m.reason}</span></li>)}
                </ul>
              </details>
            )}
          </Line>
        ))}
      </ul>
      <More title={`${count(report.moves.length, 'guest')} moved, and why`} lines={report.moves.map((m) => m.reason)} />
      <More title="Please mark these in the room" lines={report.incomplete} open />
      <More title="Only you can decide these" lines={report.needsReview} />
    </div>
  );
}

function Line({ good, title, done, of, children }: { good: boolean; title: string; done: number; of: number; children?: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      {good ? <Tick className="mt-1 h-4 w-4 shrink-0 text-[#2F6B4F]" aria-label="All kept" /> : <TriangleAlert className="mt-1 h-4 w-4 shrink-0 text-[#B3541E]" aria-label="Not all kept" />}
      <div className="min-w-0"><strong>{title}:</strong> {done} of {of}{children}</div>
    </li>
  );
}

function More({ title, lines, open = false }: { title: string; lines: string[]; open?: boolean }) {
  if (!lines.length) return null;
  return (
    <details open={open}>
      <summary className="cursor-pointer font-semibold">{title}</summary>
      <ul className="mt-1 max-h-44 list-disc space-y-1 overflow-y-auto pl-5">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
    </details>
  );
}
