import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiError } from './api';
import { useTalk } from './components/kit';
import type { Answer, GuestSource } from './types';

export const messageOf = (err: unknown) => (err instanceof ApiError ? err.message : 'Something went wrong. Please try again.');

/** Loads data for a page. `reload` keeps the old data on screen until the new data arrives. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: string | null }>({ data: null, error: null });
  const turn = useRef(0);
  const reload = useCallback(async () => {
    const mine = ++turn.current;
    try {
      const data = await load();
      if (mine === turn.current) setState({ data, error: null });
    } catch (err) {
      if (mine === turn.current) setState((s) => ({ data: s.data, error: messageOf(err) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => {
    setState({ data: null, error: null });
    void reload();
    return () => { turn.current++; };
  }, [reload]);
  const setData = useCallback((data: T) => { turn.current++; setState({ data, error: null }); }, []);
  return { ...state, reload, setData };
}

/** Runs a button's work: shows it is busy, then says clearly whether it worked. */
export function useAction() {
  const { say } = useTalk();
  const [busy, setBusy] = useState<string | null>(null);
  const run = useCallback(async (name: string, work: () => Promise<unknown>, done?: string): Promise<boolean> => {
    setBusy(name);
    try {
      await work();
      if (done) say(done);
      return true;
    } catch (err) {
      console.error(err);
      say(messageOf(err), 'bad');
      return false;
    } finally {
      setBusy(null);
    }
  }, [say]);
  return { busy, run };
}

export function niceDate(day: string, withYear = true): string {
  const d = new Date(`${day}T00:00:00`);
  return Number.isNaN(d.getTime()) ? day : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'long', ...(withYear && { year: 'numeric' }) });
}
export function niceTime(clock: string): string {
  const [h, m] = clock.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')}\u00a0${h < 12 ? 'am' : 'pm'}`;
}
export const niceDays = (from: string, to: string) => (from === to ? niceDate(from) : `${niceDate(from, false)} to ${niceDate(to)}`);
export const niceMoment = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
export const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-IN')} ${n === 1 ? one : many}`;

/** The three answers people understand. Older records may hold finer statuses, which all mean "no reply yet". */
export const ANSWERS = { confirmed: 'Coming', expected: 'No reply yet', declined: 'Not coming' } as const;
export const simpleAnswer = (a: Answer | undefined): keyof typeof ANSWERS => (a === 'confirmed' || a === 'declined' ? a : 'expected');
export const GENDERS = { adult: { female: 'Woman', male: 'Man' }, elderly: { female: 'Senior woman', male: 'Senior man' }, child: { female: 'Girl', male: 'Boy' } } as const;
/** How an organizer gets to know who is coming. */
export const SOURCES = [{ value: 'ask' as GuestSource, label: 'Ask guests with a QR code' }, { value: 'list' as GuestSource, label: 'I have my own list' }];
export const SOURCE_HINT = { ask: 'You share one QR code. Families say for themselves who is coming.', list: 'You upload your list. Nobody is asked to reply, and everyone on it gets a seat.' } as const;
export const AGES = { adult: 'Adult', elderly: 'Senior', child: 'Child' } as const;

export async function copyText(text: string): Promise<void> {
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const box = document.createElement('textarea'); // pages opened over plain http have no clipboard API
  box.value = text;
  (document.querySelector('dialog[open]') ?? document.body).appendChild(box);
  box.select();
  document.execCommand('copy');
  box.remove();
}

declare const __PHONE_ORIGIN__: string;
/** The address to put in a link. While testing at home, `npm run phone` fills in one that other phones can open. */
export function shareOrigin(): string {
  return isOnlyThisComputer() && __PHONE_ORIGIN__ ? __PHONE_ORIGIN__ : window.location.origin;
}
export const isOnlyThisComputer = () => ['localhost', '127.0.0.1'].includes(window.location.hostname);
export const phoneCannotOpen = () => isOnlyThisComputer() && !__PHONE_ORIGIN__;
