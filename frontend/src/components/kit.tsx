import React, { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { AlertTriangle, CheckCircle2, Info, Loader2, X } from 'lucide-react';

const FOCUS = 'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#9F7B38]';

export function Button({
  variant = 'primary', size = 'md', busy = false, className = '', children, disabled, ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: 'primary' | 'secondary' | 'gold' | 'ghost' | 'danger'; size?: 'sm' | 'md' | 'lg'; busy?: boolean }) {
  const sizes = { sm: 'min-h-9 px-3 py-1.5 text-sm', md: 'min-h-11 px-4 py-2.5 text-base', lg: 'min-h-12 px-6 py-3 text-lg' }[size];
  const looks = {
    primary: 'bg-[#193B2D] text-white hover:bg-[#10291F] shadow-sm',
    secondary: 'bg-white text-[#193B2D] border border-[#CFC7B2] hover:bg-[#F2ECE0]',
    gold: 'bg-[#C6A66A] text-[#10291F] hover:bg-[#B89658] shadow-sm font-semibold',
    ghost: 'text-[#193B2D] hover:bg-[#E9F0E6]',
    danger: 'bg-white text-[#8A2F27] border border-[#DDB4AD] hover:bg-[#F9ECEA]',
  }[variant];
  return (
    <button
      type="button"
      className={`inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${FOCUS} ${sizes} ${looks} ${className}`}
      disabled={disabled || busy}
      {...props}
    >
      {busy && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
      {children}
    </button>
  );
}

export function Card({ className = '', children }: { className?: string; children: React.ReactNode }) {
  return <div className={`rounded-2xl border border-[#E4DEC9] bg-white p-5 shadow-[0_6px_24px_-16px_rgba(16,41,31,0.25)] ${className}`}>{children}</div>;
}

type Tone = 'good' | 'wait' | 'bad' | 'info' | 'plain';
const TONES: Record<Tone, string> = {
  good: 'bg-[#E9F0E6] text-[#193B2D] border-[#CBD8C6]',
  wait: 'bg-[#F8EFD9] text-[#674A12] border-[#E3CE9E]',
  bad: 'bg-[#F9ECEA] text-[#7D2E28] border-[#E5C6C0]',
  info: 'bg-[#EEF0F6] text-[#3B4468] border-[#D3D8E8]',
  plain: 'bg-[#F2ECE0] text-[#4F5A53] border-[#DFD9C9]',
};

export function Badge({ tone = 'plain', children }: { tone?: Tone; children: React.ReactNode }) {
  return <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-sm font-medium whitespace-nowrap ${TONES[tone]}`}>{children}</span>;
}

export function Notice({ tone = 'info', title, children, action }: { tone?: Tone; title?: string; children?: React.ReactNode; action?: React.ReactNode }) {
  const Icon = tone === 'good' ? CheckCircle2 : tone === 'bad' || tone === 'wait' ? AlertTriangle : Info;
  return (
    <div className={`flex flex-wrap items-start gap-3 rounded-2xl border p-4 ${TONES[tone]}`} role={tone === 'bad' ? 'alert' : 'status'}>
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1 basis-48 text-base">
        {title && <p className="font-semibold">{title}</p>}
        {children}
      </div>
      {action}
    </div>
  );
}

const FIELD = 'w-full min-h-11 rounded-xl border border-[#CFC7B2] bg-white px-3.5 py-2.5 text-base text-[#10291F] placeholder:text-[#8A8982] focus:border-[#193B2D] focus:outline-none focus:ring-2 focus:ring-[#CBD8C6]';

function Field({ label, hint, children }: { label?: string; hint?: string; children: (link: { id: string; 'aria-describedby'?: string }) => React.ReactNode }) {
  const id = useId();
  return (
    <div>
      {label && <label htmlFor={id} className="mb-1.5 block text-sm font-semibold text-[#36463D]">{label}</label>}
      {children({ id, ...(hint && { 'aria-describedby': `${id}-hint` }) })}
      {hint && <p id={`${id}-hint`} className="mt-1 text-sm text-[#5C6860]">{hint}</p>}
    </div>
  );
}
type FieldProps = { label?: string; hint?: string };

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement> & FieldProps>(function Input(
  { label, hint, className = '', ...props },
  ref,
) {
  return <Field label={label} hint={hint}>{(link) => <input ref={ref} className={`${FIELD} ${className}`} {...link} {...props} />}</Field>;
});
export function TextArea({ label, hint, className = '', ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement> & FieldProps) {
  return <Field label={label} hint={hint}>{(link) => <textarea rows={3} className={`${FIELD} ${className}`} {...link} {...props} />}</Field>;
}
export function Select({ label, hint, className = '', children, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & FieldProps) {
  return <Field label={label} hint={hint}>{(link) => <select className={`${FIELD} ${className}`} {...link} {...props}>{children}</select>}</Field>;
}

export function Check({ label, hint, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: string; hint?: string }) {
  return (
    <label className="flex min-h-11 cursor-pointer items-start gap-3 py-1.5">
      <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer accent-[#193B2D]" {...props} />
      <span className="text-base">
        {label}
        {hint && <span className="block text-sm text-[#5C6860]">{hint}</span>}
      </span>
    </label>
  );
}

/** A few choices shown side by side, for questions with two to six answers. */
export function Choice<T extends string>({ label, value, options, onChange }: { label?: string; value: T | null; options: { value: T; label: string }[]; onChange: (v: T) => void }) {
  const name = useId();
  return (
    <fieldset>
      {label && <legend className="mb-1.5 text-sm font-semibold text-[#36463D]">{label}</legend>}
      <div className="flex flex-wrap gap-2">
        {options.map((o) => (
          <label key={o.value} className={`flex min-h-11 cursor-pointer items-center rounded-xl border px-4 py-2 text-base has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-[#9F7B38] ${value === o.value ? 'border-[#193B2D] bg-[#193B2D] text-white' : 'border-[#CFC7B2] bg-white hover:bg-[#F2ECE0]'}`}>
            <input type="radio" name={name} className="sr-only" checked={value === o.value} onChange={() => onChange(o.value)} />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Modal({ open, onClose, title, children, wide = false }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode; wide?: boolean }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = box.current;
    if (open && dialog && !dialog.open) dialog.showModal();
  }, [open]);
  if (!open) return null;
  return (
    <dialog
      ref={box}
      aria-label={title}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      className={`m-auto max-h-[92dvh] w-[calc(100%-1.5rem)] overflow-y-auto rounded-2xl border border-[#DFD9C9] bg-[#FBF8F1] p-5 text-[#10291F] shadow-xl backdrop:bg-[#10291F]/45 sm:p-6 ${wide ? 'max-w-3xl' : 'max-w-lg'}`}
    >
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="text-2xl font-semibold">{title}</h2>
        <button type="button" onClick={onClose} aria-label="Close" className={`cursor-pointer rounded-lg p-2 text-[#5C6860] hover:bg-[#E9F0E6] ${FOCUS}`}><X className="h-5 w-5" /></button>
      </div>
      {children}
    </dialog>
  );
}

export function PageTitle({ title, hint, children }: { title: string; hint?: string; children?: React.ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-4xl font-semibold">{title}</h1>
        {hint && <p className="mt-1 max-w-2xl text-base text-[#4D5A52]">{hint}</p>}
      </div>
      {children && <div className="no-print flex flex-wrap gap-2">{children}</div>}
    </div>
  );
}

export function Empty({ title, hint, children }: { title: string; hint: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#CFC7B2] bg-[#FBF8F1] px-6 py-12 text-center">
      <h2 className="text-2xl font-semibold">{title}</h2>
      <p className="mx-auto mt-2 max-w-md text-base text-[#4D5A52]">{hint}</p>
      {children && <div className="mt-5 flex flex-wrap justify-center gap-3">{children}</div>}
    </div>
  );
}

export function Loading({ text = 'Loading…' }: { text?: string }) {
  return <div className="flex items-center justify-center gap-3 py-20 text-[#4D5A52]" role="status"><Loader2 className="h-5 w-5 animate-spin" aria-hidden />{text}</div>;
}

// ── Messages and questions ────────────────────────────────────────────────────
type Ask = { title: string; text: string; yes: string };
type Talk = { say: (text: string, tone?: 'good' | 'bad') => void; ask: (q: Ask) => Promise<boolean> };
const TalkContext = createContext<Talk>({ say: () => {}, ask: async () => false });
export const useTalk = () => useContext(TalkContext);

export function TalkProvider({ children }: { children: React.ReactNode }) {
  const [notes, setNotes] = useState<{ id: number; text: string; tone: 'good' | 'bad' }[]>([]);
  const [question, setQuestion] = useState<(Ask & { answer: (yes: boolean) => void }) | null>(null);
  const counter = useRef(0);
  const say = useCallback((text: string, tone: 'good' | 'bad' = 'good') => {
    const id = ++counter.current;
    setNotes((n) => [...n.slice(-1), { id, text, tone }]);
    setTimeout(() => setNotes((n) => n.filter((x) => x.id !== id)), tone === 'bad' ? 9000 : 4500);
  }, []);
  const ask = useCallback((q: Ask) => new Promise<boolean>((answer) => setQuestion({ ...q, answer })), []);
  const finish = (yes: boolean) => { question?.answer(yes); setQuestion(null); };
  const value = React.useMemo(() => ({ say, ask }), [say, ask]);
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Shown as a popover so messages also appear above an open dialog
    const el = bar.current;
    if (!el?.showPopover) return;
    if (el.matches(':popover-open')) el.hidePopover();
    if (notes.length) el.showPopover();
  }, [notes]);
  return (
    <TalkContext.Provider value={value}>
      {children}
      <div ref={bar} {...{ popover: 'manual' }} aria-live="polite" className="no-print pointer-events-none fixed inset-x-0 top-auto bottom-20 m-0 mx-auto w-full max-w-md flex-col gap-2 overflow-visible border-0 bg-transparent px-4 open:flex lg:bottom-6">
        {notes.map((n) => (
          <div key={n.id} className={`pointer-events-auto flex items-start gap-3 rounded-xl px-4 py-3 text-base text-white shadow-lg ${n.tone === 'bad' ? 'bg-[#8A2F27]' : 'bg-[#193B2D]'}`}>
            {n.tone === 'bad' ? <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0" aria-hidden /> : <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />}
            <span className="flex-1">{n.text}</span>
            <button type="button" aria-label="Dismiss" className="cursor-pointer" onClick={() => setNotes((all) => all.filter((x) => x.id !== n.id))}><X className="h-5 w-5" /></button>
          </div>
        ))}
      </div>
      <Modal open={question !== null} onClose={() => finish(false)} title={question?.title ?? ''}>
        <p className="text-base">{question?.text}</p>
        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={() => finish(false)}>Cancel</Button>
          <Button onClick={() => finish(true)}>{question?.yes}</Button>
        </div>
      </Modal>
    </TalkContext.Provider>
  );
}
