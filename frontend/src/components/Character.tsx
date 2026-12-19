import { memo } from 'react';
import { lookOf, type Look } from '../room';
import type { Guest } from '../types';

const INK = '#2A211B';

function Hair({ l }: { l: Look }) {
  const c = l.hair;
  if (l.age === 'child') {
    return l.gender === 'female'
      ? <><circle cx={-7.6} cy={-8} r={2.7} fill={c} /><circle cx={7.6} cy={-8} r={2.7} fill={c} /><circle cx={-6.3} cy={-10.2} r={1.3} fill="#E0607E" /><circle cx={6.3} cy={-10.2} r={1.3} fill="#E0607E" /><path d="M-6.8 -9a6.8 6.8 0 0 1 13.6 0c-3 -2.6 -10.6 -2.6 -13.6 0z" fill={c} /></>
      : <path d="M-6.7 -9.4a6.7 6.7 0 0 1 13.4 0l-2.6 -1.6l-1.6 1.2l-2 -1.8l-2 1.8l-2 -1.6z M-1.4 -15.4l2.2 -2.4l1 2.6z" fill={c} />;
  }
  if (l.age === 'elderly') {
    return l.gender === 'male'
      ? <><path d="M-6.9 -6.6a6.9 6.9 0 0 1 1.2 -5.4l1.2 1.6l-.6 4z M6.9 -6.6a6.9 6.9 0 0 0 -1.2 -5.4l-1.2 1.6l.6 4z" fill={c} /><path d="M-3.4 -5.6q3.4 -2 6.8 0q-1 5.4 -3.4 5.4t-3.4 -5.4z" fill={c} /></>
      : <><circle cy={-16.2} r={2.9} fill={c} /><path d="M-6.8 -8.4a6.8 6.8 0 0 1 13.6 0c-1.6 -3.4 -4.6 -4.4 -6.8 -4.4s-5.2 1 -6.8 4.4z" fill={c} /></>;
  }
  if (l.gender === 'female') return <path d="M-6.9 -8.6a6.9 6.9 0 0 1 13.8 0c-1.4 -3 -4.4 -4.2 -6.9 -4.6c-2.5 .4 -5.5 1.6 -6.9 4.6z" fill={c} />;
  return <><path d="M-6.8 -8.6a6.8 6.8 0 0 1 13.6 0c-1.4 -2.6 -3.4 -3.6 -6.8 -3.6s-5.4 1 -6.8 3.6z" fill={c} />{l.gender === 'male' && <path d="M-2.6 -5.3q1.3 -1.2 2.6 -.2q1.3 -1 2.6 .2q-1.3 .9 -2.6 .5q-1.3 .4 -2.6 -.5z" fill={c} />}</>;
}

/** One person, drawn around the middle of their chair. Sitting, or with legs that walk. */
export const Figure = memo(function Figure({ look: l, walking = false }: { look: Look; walking?: boolean }) {
  const woman = l.gender === 'female';
  const child = l.age === 'child';
  const old = l.age === 'elderly';
  const stands = walking && !l.wheelchair;
  return (
    <g transform={child ? 'translate(0 2) scale(0.78)' : undefined} className={stands ? 'walker' : undefined}>
      <g transform={stands ? 'translate(0 -8)' : undefined}>
        {l.wheelchair && <><rect x={-9} y={-3} width={18} height={13} rx={3} fill="#4357A8" /><circle cx={-10} cy={7} r={5.5} fill="#fff" fillOpacity={0.8} stroke="#4357A8" strokeWidth={2} /><circle cx={10} cy={7} r={5.5} fill="#fff" fillOpacity={0.8} stroke="#4357A8" strokeWidth={2} /></>}
        {stands && (woman
          ? <><rect className="leg leg-a" x={-4} y={14} width={3.2} height={5} rx={1.5} fill={INK} /><rect className="leg leg-b" x={0.8} y={14} width={3.2} height={5} rx={1.5} fill={INK} /><path d={child ? 'M-5 6h10l3 8h-16z' : 'M-6 6h12l2 11h-16z'} fill={l.clothes} /></>
          : <><rect className="leg leg-a" x={-5} y={7} width={4} height={11} rx={2} fill={child ? l.skin : '#EFE7D6'} stroke={INK} strokeWidth={0.4} /><rect className="leg leg-b" x={1} y={7} width={4} height={11} rx={2} fill={child ? l.skin : '#EFE7D6'} stroke={INK} strokeWidth={0.4} /></>)}
        {old && stands && <path className="stick" d="M11.5 2v15M11.5 2q-3.4 -1.4 -3.4 1.4" stroke="#7A5230" strokeWidth={1.6} fill="none" strokeLinecap="round" />}
        {woman && l.age === 'adult' && <path d="M-7.4 -8q0 -7 7.4 -7t7.4 7v8.4h-14.8z" fill={l.hair} />}
        <path d={woman ? 'M-9 9.5q0 -11.5 9 -11.5t9 11.5z' : 'M-9.5 9.5v-5q0 -6.5 9.5 -6.5t9.5 6.5v5z'} fill={l.clothes} />
        {woman && !child && <path d="M-5.4 -.6q3 .6 4.2 2.6l7 7.5h-5.6q-5 -4.6 -7.4 -8z" fill="#fff" fillOpacity={0.45} />}
        {!woman && !child && <path d="M0 -1.6v8M-1.8 -1.8l1.8 2l1.8 -2" stroke="#fff" strokeOpacity={0.65} strokeWidth={1.1} fill="none" />}
        {l.host && <path d="M-5.4 -1.4q.6 8 5.4 8t5.4 -8" stroke="#F08A1D" strokeWidth={2.3} fill="none" strokeDasharray="1.8 .5" />}
        <circle cy={-8} r={6.5} fill={l.skin} />
        <Hair l={l} />
        <circle cx={-2.3} cy={-7.8} r={0.8} fill={INK} /><circle cx={2.3} cy={-7.8} r={0.8} fill={INK} />
        {old && <path d="M-4.3 -7.8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0M.3 -7.8a2 2 0 1 0 4 0a2 2 0 1 0 -4 0" stroke="#5E6A72" strokeWidth={0.6} fill="none" />}
        {!(old && l.gender === 'male') && <path d="M-1.7 -4.4q1.7 1.5 3.4 0" stroke="#8C4A3A" strokeWidth={0.9} fill="none" strokeLinecap="round" />}
        {woman && !child && <circle cy={-10.6} r={0.8} fill="#B3261E" />}
      </g>
    </g>
  );
});

/** The same person on their own, for lists and cards. */
export default function Character({ guest, size = 48 }: { guest: Pick<Guest, 'guestId' | 'ageCategory' | 'gender' | 'requiresAccessibleSeat'> & Partial<Guest>; size?: number }) {
  return <svg viewBox="-17 -20 34 34" width={size} height={size} aria-hidden className="shrink-0"><Figure look={lookOf(guest)} /></svg>;
}
