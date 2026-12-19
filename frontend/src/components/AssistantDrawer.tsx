import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Loader2,
  Mic,
  MicOff,
  Send,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, ApiError } from '../api';
import type { AssistantLink, AssistantMessage, AssistantStatus, AssistantWelcome } from '../types';
import {
  browserSpeechSupported,
  speakText,
  startBrowserSpeech,
  stopSpeaking,
} from '../utils/voiceService';
import { Badge, Button, Notice } from './kit';

/** An AI model writes **bold** words with stars. */
function Formatted({ text }: { text: string }) {
  return <>{text.split(/\*\*([^*\n]+)\*\*/g).map((part, i) => (i % 2 ? <strong key={i}>{part}</strong> : part))}</>;
}

/** Full standing wedding-concierge robot character with a waving hand. */
export function StandingAssistantBot({
  className = 'h-24 w-20',
  wave = true,
}: {
  className?: string;
  wave?: boolean;
}) {
  return (
    <svg
      viewBox="0 0 96 122"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <ellipse cx="48" cy="115" rx="26" ry="5" fill="#10291F" fillOpacity="0.22" />
      <rect x="35" y="92" width="8" height="17" rx="4" fill="#193B2D" />
      <rect x="53" y="92" width="8" height="17" rx="4" fill="#193B2D" />
      <path d="M31 108C31 105.5 33 104 36 104H44C46 104 47 105.5 47 108V111H31V108Z" fill="#C6A66A" />
      <path d="M49 108C49 105.5 51 104 54 104H62C64 104 65 105.5 65 108V111H49V108Z" fill="#C6A66A" />

      {/* Left arm holding tiny wedding seating plan card */}
      <path d="M27 59C20 62 17 70 19 77" stroke="#193B2D" strokeWidth="6.5" strokeLinecap="round" />
      <rect
        x="10"
        y="71"
        width="15"
        height="19"
        rx="3"
        transform="rotate(-10 10 71)"
        fill="#F8F5ED"
        stroke="#C6A66A"
        strokeWidth="1.6"
      />
      <circle cx="17" cy="77" r="2" fill="#193B2D" />
      <line x1="14" y1="82" x2="21" y2="81" stroke="#C6A66A" strokeWidth="1.5" strokeLinecap="round" />

      {/* Right arm waving Hi! */}
      <g
        style={{
          transformOrigin: '69px 59px',
          animation: wave ? 'vivahBotWave 2.2s ease-in-out infinite' : undefined,
        }}
      >
        <path d="M69 59C77 52 83 41 81 30" stroke="#193B2D" strokeWidth="6.5" strokeLinecap="round" />
        <circle cx="81" cy="28" r="5" fill="#C6A66A" />
        <path d="M87 22L90 19" stroke="#C6A66A" strokeWidth="1.8" strokeLinecap="round" />
        <path d="M89 29H93" stroke="#C6A66A" strokeWidth="1.8" strokeLinecap="round" />
      </g>

      {/* Torso */}
      <rect x="27" y="52" width="42" height="43" rx="14" fill="#193B2D" stroke="#C6A66A" strokeWidth="2" />
      <rect x="36" y="59" width="24" height="27" rx="8" fill="#F8F5ED" />
      <path d="M43 60L48 64L53 60" stroke="#C6A66A" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="48" cy="72" r="3.2" fill="#193B2D" />
      <circle cx="48" cy="72" r="1.4" fill="#C6A66A" />
      <rect x="42" y="79" width="12" height="2.4" rx="1.2" fill="#C6A66A" />

      {/* Neck & Antenna */}
      <rect x="43" y="45" width="10" height="8" rx="3" fill="#C6A66A" />
      <line x1="48" y1="9" x2="48" y2="16" stroke="#C6A66A" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="48" cy="7.5" r="3.4" fill="#C6A66A" />

      {/* Side ear sensors & Head */}
      <rect x="20" y="25" width="5" height="12" rx="2.5" fill="#C6A66A" />
      <rect x="71" y="25" width="5" height="12" rx="2.5" fill="#C6A66A" />
      <rect x="24" y="15" width="48" height="33" rx="12" fill="#F8F5ED" stroke="#C6A66A" strokeWidth="2.2" />
      <circle cx="48" cy="19" r="1.5" fill="#C6A66A" />
      <rect x="30" y="23" width="36" height="15" rx="7.5" fill="#10291F" />
      <circle cx="40" cy="30.5" r="2.8" fill="#F8F5ED" />
      <circle cx="56" cy="30.5" r="2.8" fill="#F8F5ED" />
      <circle cx="40.8" cy="29.8" r="1" fill="#C6A66A" />
      <circle cx="56.8" cy="29.8" r="1" fill="#C6A66A" />
      <path d="M42 41.5C43.8 43.4 45.8 44.2 48 44.2C50.2 44.2 52.2 43.4 54 41.5" stroke="#193B2D" strokeWidth="2.2" strokeLinecap="round" />

      <style>{`
        @keyframes vivahBotWave {
          0%, 100% { transform: rotate(0deg); }
          20% { transform: rotate(16deg); }
          40% { transform: rotate(-10deg); }
          60% { transform: rotate(14deg); }
          80% { transform: rotate(0deg); }
        }
      `}</style>
    </svg>
  );
}

const QUIET = 'ask-ai-greeted';
/** Questions that only an AI model understands in full. */
const OTHER_LANGUAGES = ['என்னோட reception-க்கு எத்தனை பேர் வராங்க?', 'कितने मेहमान आ रहे हैं?'];

/** Floating corner character + greeting bubble + slide-over chat drawer. */
export function AssistantConcierge({
  weddingId,
  eventId,
  onMutated,
}: {
  weddingId?: string;
  eventId?: string;
  onMutated: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [showBubble, setShowBubble] = useState(() => !sessionStorage.getItem(QUIET));
  const hideBubble = () => {
    sessionStorage.setItem(QUIET, '1');
    setShowBubble(false);
  };
  useEffect(() => {
    if (!showBubble) return;
    const timer = setTimeout(hideBubble, 12_000); // it covers part of the page on a phone
    return () => clearTimeout(timer);
  }, [showBubble]);
  const start = () => {
    hideBubble(); // once is enough: after that the robot alone is a reminder
    setOpen(true);
  };

  return (
    <>
      {!open && (
        <div className="ask-ai no-print pointer-events-none fixed right-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-30 flex flex-col items-end gap-2 lg:right-7 lg:bottom-5">
          {showBubble && (
            <div className="pointer-events-auto relative max-w-[250px] rounded-2xl border border-[#C6A66A]/75 bg-[#FBF8F1] px-4 py-3 text-base text-[#10291F] shadow-[0_12px_30px_-10px_rgba(16,41,31,0.3)]">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  hideBubble();
                }}
                aria-label="Dismiss greeting"
                className="absolute -top-3 -right-2 flex h-8 w-8 items-center justify-center rounded-full border border-[#DFD9C9] bg-white text-[#5C6860] hover:text-[#10291F] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={start}
                className="text-left leading-snug cursor-pointer"
              >
                <span className="font-semibold text-[#193B2D]">Hi! </span>
                <span>
                  {weddingId
                    ? 'Ask me how many are coming, or how to do something here.'
                    : 'New here? I can show you how to start.'}
                </span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={start}
            aria-label="Open Ask AI"
            className="group pointer-events-auto relative flex flex-col items-center rounded-2xl p-1 transition-transform duration-200 hover:-translate-y-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#C6A66A] cursor-pointer"
          >
            <StandingAssistantBot className="h-16 w-14 lg:h-24 lg:w-20 drop-shadow-[0_10px_16px_rgba(16,41,31,0.22)]" />
            <span className="-mt-1 rounded-full border border-[#C6A66A]/80 bg-[#193B2D] px-3 py-0.5 text-sm font-semibold text-[#F8F5ED] shadow-sm group-hover:bg-[#10291F]">
              Ask AI
            </span>
          </button>
        </div>
      )}

      <AssistantDrawer
        weddingId={weddingId}
        eventId={eventId}
        open={open}
        onClose={() => setOpen(false)}
        onMutated={onMutated}
      />
    </>
  );
}

export default function AssistantDrawer({
  weddingId,
  eventId,
  open,
  onClose,
  onMutated,
}: {
  weddingId?: string;
  eventId?: string;
  open: boolean;
  onClose: () => void;
  onMutated: () => Promise<void>;
}) {
  const navigate = useNavigate();
  const [status, setStatus] = useState<AssistantStatus | null>(null);
  const [welcome, setWelcome] = useState<AssistantWelcome | null>(null);
  const [messages, setMessages] = useState<AssistantMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [jobStep, setJobStep] = useState('');

  // Voice interaction state
  const [recording, setRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [voiceMode, setVoiceMode] = useState<'whisper' | 'browser' | null>(null);
  const [transcriptionNote, setTranscriptionNote] = useState('');
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<string | null>(null);

  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const cancelRecordingRef = useRef(false);
  const stopBrowserRecRef = useRef<(() => void) | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLTextAreaElement | null>(null);
  const historyRef = useRef<Promise<void>>(Promise.resolve()); // the earlier conversation, while it is loading

  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    if (window.matchMedia('(min-width: 1024px)').matches) boxRef.current?.focus(); // on a phone the keyboard would cover the answers
    const close = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', close);
    return () => {
      document.removeEventListener('keydown', close);
      before?.focus?.();
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    let active = true;
    setLoadingHistory(true);
    setError('');
    historyRef.current = Promise.all([api.assistantStatus(), api.assistantHistory(weddingId)])
      .then(([st, hist]) => {
        if (!active) return;
        setStatus(st);
        setMessages(hist.messages);
        setWelcome(hist.welcome);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'This could not be opened. Please try again.');
      })
      .finally(() => {
        if (active) setLoadingHistory(false);
      });
    return () => {
      active = false;
    };
  }, [open, weddingId]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, sending, open]);

  const cleanupRecording = () => {
    mediaStreamRef.current?.getTracks().forEach((t) => t.stop());
    mediaStreamRef.current = null;
    mediaRecRef.current = null;
    audioChunksRef.current = [];
    if (stopBrowserRecRef.current) {
      stopBrowserRecRef.current();
      stopBrowserRecRef.current = null;
    }
    setRecording(false);
    setVoiceMode(null);
  };

  useEffect(() => cleanupRecording, []);

  const readReplyAloud = async (msgId: string, text: string) => {
    if (speakingMsgId === msgId) {
      stopSpeaking();
      setSpeakingMsgId(null);
      return;
    }
    setSpeakingMsgId(msgId);
    await speakText(text, Boolean(status?.voiceConfigured), () => {
      setSpeakingMsgId((cur) => (cur === msgId ? null : cur));
    });
  };

  const sendMessage = async (textOverride?: string) => {
    const text = (textOverride ?? draft).trim();
    if (!text || sending) return;
    setError('');
    setTranscriptionNote('');
    if (!textOverride) setDraft('');
    const optimistic: AssistantMessage = {
      id: `local_${Date.now()}`,
      role: 'user',
      content: text,
      language: 'auto',
      toolTrace: [],
      createdAt: new Date().toISOString(),
    };
    setSending(true);
    await historyRef.current; // or the earlier conversation would arrive later and replace this question
    setMessages((prev) => [...prev, optimistic]);
    try {
      const res = await api.assistantChat(weddingId, {
        message: text,
        preferredLanguage: 'auto',
        eventId,
        currentPath: window.location.pathname,
      });
      setMessages((prev) => (prev.some((m) => m.id === res.message.id) ? prev : [...prev, res.message]));
      if (autoSpeak) {
        void readReplyAloud(res.message.id, res.message.content);
      }
    } catch (err) {
      setMessages((prev) => prev.filter((m) => m.id !== optimistic.id));
      if (!textOverride) setDraft(text);
      setError(err instanceof ApiError ? err.message : 'Your question could not be sent. Please try again.');
    } finally {
      setSending(false);
      if (window.matchMedia('(min-width: 1024px)').matches) setTimeout(() => boxRef.current?.focus());
    }
  };

  const startVoiceCapture = async () => {
    if (recording || transcribing) return;
    setError('');
    setTranscriptionNote('');
    stopSpeaking();
    setSpeakingMsgId(null);

    const canRecord =
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices?.getUserMedia) &&
      typeof MediaRecorder !== 'undefined';

    if (canRecord && status?.voiceConfigured) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
        audioChunksRef.current = [];
        cancelRecordingRef.current = false;
        const mime = MediaRecorder.isTypeSupported('audio/webm') ? 'audio/webm' : '';
        const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        mediaRecRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };
        recorder.onstop = async () => {
          const cancelled = cancelRecordingRef.current;
          const chunks = [...audioChunksRef.current];
          const type = recorder.mimeType || 'audio/webm';
          cleanupRecording();
          if (cancelled || chunks.length === 0) return;

          const blob = new Blob(chunks, { type });
          setTranscribing(true);
          try {
            const out = await api.transcribeVoice(blob);
            if (out.text) {
              setDraft((prev) => (prev ? `${prev} ${out.text}` : out.text));
              setTranscriptionNote('This is what I heard. Change it if needed, then press Send.');
            } else {
              setError('I could not hear anything. Please try again.');
            }
          } catch (err) {
            setError(err instanceof Error ? err.message : 'I could not understand that. Please type it instead.');
          } finally {
            setTranscribing(false);
          }
        };

        recorder.start();
        setRecording(true);
        setVoiceMode('whisper');
        return;
      } catch {
        setError('Please allow the microphone in your browser, or type your question.');
        cleanupRecording();
        return;
      }
    }

    if (browserSpeechSupported()) {
      setRecording(true);
      setVoiceMode('browser');
      stopBrowserRecRef.current = startBrowserSpeech(
        'auto',
        (recognized) => {
          setDraft(recognized);
          setTranscriptionNote('This is what I heard. Change it if needed, then press Send.');
        },
        (msg) => setError(msg),
        () => {
          setRecording(false);
          setVoiceMode(null);
          stopBrowserRecRef.current = null;
        },
      );
      return;
    }

    setError('This browser cannot listen. Please type your question.');
  };

  const finishVoiceCapture = () => {
    cancelRecordingRef.current = false;
    if (voiceMode === 'whisper' && mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    } else {
      cleanupRecording();
    }
  };

  const cancelVoiceCapture = () => {
    cancelRecordingRef.current = true;
    setTranscriptionNote('');
    if (voiceMode === 'whisper' && mediaRecRef.current && mediaRecRef.current.state !== 'inactive') {
      mediaRecRef.current.stop();
    } else {
      cleanupRecording();
    }
  };

  const handleConfirm = async (actionId: string, approve: boolean) => {
    setConfirmingId(actionId);
    setError('');
    setJobStep('');
    await historyRef.current;
    try {
      const res = await api.confirmAssistantAction(weddingId, actionId, approve);
      setMessages((prev) =>
        prev.map((m) =>
          m.pendingAction?.actionId === actionId ? { ...m, pendingAction: res.action } : m,
        ),
      );
      let said = res.summary;
      if (approve && res.jobId) {
        let job = await api.assistantJob(res.jobId);
        while (job.status === 'QUEUED' || job.status === 'RUNNING') {
          setJobStep(job.step || 'Making the seating plan…');
          await new Promise((r) => setTimeout(r, 700));
          job = await api.assistantJob(res.jobId);
        }
        setJobStep('');
        if (job.status === 'FAILED') said = job.error || 'The seating plan could not be made. Please open Seating to see why.';
        else {
          const result = job.result;
          said = result && (result.status === 'OPTIMAL' || result.status === 'FEASIBLE') ? `The seating plan is ready. ${result.assignedCount} guests have a seat.` : result?.problems[0]?.message || 'The seating plan could not be made. Please open Seating to see why.';
        }
      }
      if (approve) {
        await onMutated();
      }
      setMessages((prev) => [
        ...prev,
        {
          id: `confirm_${Date.now()}`,
          role: 'assistant',
          content: said,
          language: 'auto',
          toolTrace: [],
          createdAt: new Date().toISOString(),
        },
      ]);
      if (approve && res.createdWeddingId) {
        onClose();
        navigate(`/app/weddings/${res.createdWeddingId}`);
      }
    } catch (err) {
      setJobStep('');
      setError(err instanceof Error ? err.message : 'That did not work. Please try again.');
    } finally {
      setConfirmingId(null);
    }
  };

  const handleClear = async () => {
    setError('');
    stopSpeaking();
    setSpeakingMsgId(null);
    try {
      await api.clearAssistantHistory(weddingId);
      setMessages([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'That did not work. Please try again.');
    }
  };

  if (!open) return null;

  const canListen = Boolean(status?.voiceConfigured) || browserSpeechSupported();
  const links = (list: AssistantLink[] | undefined) => !!list?.length && (
    <div className="mt-2 flex flex-wrap gap-2">
      {list.map((l) => (
        <Link key={l.to + l.label} to={l.to} onClick={onClose} className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#193B2D] px-4 py-2 text-base font-medium text-white hover:bg-[#10291F]">
          {l.label}<ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      ))}
    </div>
  );
  const ideas = (list: string[] | undefined) => !!list?.length && (
    <div className="mt-2 flex flex-wrap gap-2">
      {list.map((text) => (
        <button key={text} type="button" disabled={sending} onClick={() => void sendMessage(text)} className="min-h-10 cursor-pointer rounded-2xl border border-[#CFC7B2] bg-white px-3.5 py-1.5 text-left text-base text-[#193B2D] hover:border-[#193B2D] hover:bg-[#E9F0E6] disabled:opacity-50">
          {text}
        </button>
      ))}
    </div>
  );

  return (
    <div className="no-print fixed inset-0 z-50 flex justify-end bg-[#10291F]/35 backdrop-blur-[1px]" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div
        className="flex h-full w-full max-w-lg flex-col border-l border-[#DFD9C9] bg-[#FBF8F1] shadow-2xl"
        role="dialog"
        aria-modal="true"
        aria-label="Ask AI"
      >
        <div className="flex items-center justify-between gap-3 border-b border-[#DFD9C9] bg-[#F8F5ED] px-5 py-4">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#E9F0E6] ring-1 ring-[#C6A66A]/60">
              <StandingAssistantBot className="h-9 w-8" wave={false} />
            </div>
            <div className="min-w-0">
              <h2 className="font-display truncate text-xl font-semibold text-[#10291F]">
                Ask AI
              </h2>
            </div>
          </div>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                if (autoSpeak) stopSpeaking();
                setAutoSpeak((v) => !v);
              }}
              title={autoSpeak ? 'Stop reading answers aloud' : 'Read answers aloud'}
              aria-label={autoSpeak ? 'Stop reading answers aloud' : 'Read answers aloud'}
              className={`rounded-xl p-3 cursor-pointer transition ${
                autoSpeak
                  ? 'bg-[#E9F0E6] text-[#193B2D]'
                  : 'text-[#5C6860] hover:bg-[#E9F0E6] hover:text-[#10291F]'
              }`}
            >
              {autoSpeak ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
            </button>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={handleClear}
                title="Clear this conversation"
                aria-label="Clear this conversation"
                className="rounded-xl p-3 text-[#5C6860] hover:bg-[#E9F0E6] hover:text-[#10291F] cursor-pointer"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="rounded-xl p-3 text-[#5C6860] hover:bg-[#E9F0E6] hover:text-[#10291F] cursor-pointer"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Thread */}
        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4" aria-live="polite">
          {error && <Notice tone="bad">{error}</Notice>}

          {loadingHistory ? (
            <div className="flex items-center justify-center py-12 text-sm text-[#5C6860] gap-2">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Loading…</span>
            </div>
          ) : messages.length === 0 ? (
            welcome && (
              <div className="pt-2">
                <div className="rounded-2xl border border-[#E4DEC9] bg-white p-4 text-base leading-relaxed whitespace-pre-wrap text-[#10291F]">{welcome.text}</div>
                {links(welcome.links)}
                <p className="mt-6 text-base font-semibold text-[#36463D]">You can ask me</p>
                {ideas([...welcome.suggestions, ...(status?.canPrepare && weddingId ? OTHER_LANGUAGES : [])])}
              </div>
            )
          ) : (
            messages.map((msg, i) => {
              const isUser = msg.role === 'user';
              const pa = msg.pendingAction;
              const isSpeakingThis = speakingMsgId === msg.id;
              return (
                <div key={msg.id} className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}>
                  <div
                    className={`max-w-[88%] rounded-2xl px-4 py-3 text-base leading-relaxed whitespace-pre-wrap ${
                      isUser
                        ? 'bg-[#193B2D] text-white'
                        : 'border border-[#E4DEC9] bg-white text-[#10291F]'
                    }`}
                  >
                    {isUser ? msg.content : <Formatted text={msg.content} />}
                  </div>

                  {!isUser && (
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => void readReplyAloud(msg.id, msg.content)}
                        className="inline-flex items-center gap-1 rounded-full border border-[#DFD9C9] bg-white px-3 py-1 text-sm font-medium text-[#36463D] hover:bg-[#E9F0E6] cursor-pointer"
                      >
                        {isSpeakingThis ? (
                          <>
                            <Square className="h-3 w-3 text-[#7D2E28]" />
                            <span>Stop</span>
                          </>
                        ) : (
                          <>
                            <Volume2 className="h-3 w-3 text-[#193B2D]" />
                            <span>Listen</span>
                          </>
                        )}
                      </button>
                    </div>
                  )}

                  {!isUser && links(msg.links)}
                  {!isUser && i === messages.length - 1 && !sending && ideas(msg.suggestions)}

                  {!isUser && pa && (
                    <div className="mt-2 w-full max-w-[92%] rounded-2xl border border-[#C6A66A]/60 bg-[#F8F5ED] p-4 text-base">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-[#10291F]">{pa.title}</span>
                        <Badge tone={pa.risk === 'high' ? 'bad' : 'wait'}>
                          {pa.risk === 'high' ? 'Please check' : 'Not saved yet'}
                        </Badge>
                      </div>
                      <p className="mt-1 text-[#36463D]">{pa.summary}</p>
                      {pa.impact.length > 0 && (
                        <ul className="mt-2 space-y-1 text-[#4F5A53]">
                          {pa.impact.map((line, i) => (
                            <li key={i}>• {line}</li>
                          ))}
                        </ul>
                      )}
                      {pa.warnings.length > 0 && (
                        <div className="mt-2 flex items-start gap-1.5 rounded-lg bg-[#F9ECEA] p-2 text-[#7D2E28]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                          <span>{pa.warnings.join(' ')}</span>
                        </div>
                      )}
                      <div className="mt-3 flex items-center gap-2">
                        {pa.status === 'pending' ? (
                          <>
                            <Button
                              size="sm"
                              busy={confirmingId === pa.actionId}
                              onClick={() => void handleConfirm(pa.actionId, true)}
                            >
                              <Check className="h-3.5 w-3.5" />
                              Yes, do it
                            </Button>
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={confirmingId === pa.actionId}
                              onClick={() => void handleConfirm(pa.actionId, false)}
                            >
                              Cancel
                            </Button>
                          </>
                        ) : (
                          <Badge tone={pa.status === 'approved' ? 'good' : 'plain'}>
                            {pa.status === 'approved' ? 'Done' : 'Cancelled'}
                          </Badge>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}

          {(sending || jobStep) && (
            <div className="flex items-center gap-2 text-base text-[#5C6860]">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#193B2D]" />
              <span>{jobStep || 'One moment…'}</span>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Voice Recording / Transcription Bar + Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage();
          }}
          className="border-t border-[#DFD9C9] bg-white p-4 space-y-2.5"
        >
          {recording && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#C6A66A] bg-[#F8F5ED] px-3 py-2 text-base">
              <div className="flex items-center gap-2 text-[#193B2D] font-medium">
                <span className="h-2.5 w-2.5 rounded-full bg-[#B3541E] animate-pulse" />
                <span>Listening…</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={finishVoiceCapture}
                  className="rounded-lg bg-[#193B2D] px-2.5 py-1 text-base font-semibold text-white cursor-pointer"
                >
                  Stop
                </button>
                <button
                  type="button"
                  onClick={cancelVoiceCapture}
                  className="rounded-lg border border-[#DFD9C9] bg-white px-2 py-1 text-base font-medium text-[#7D2E28] cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {transcribing && (
            <div className="flex items-center gap-2 rounded-xl bg-[#F8F5ED] px-3 py-2 text-base text-[#193B2D]">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              <span>Writing down what you said…</span>
            </div>
          )}

          {transcriptionNote && !recording && !transcribing && (
            <div className="flex items-center justify-between gap-2 rounded-xl bg-[#E9F0E6] px-3 py-1.5 text-sm text-[#193B2D]">
              <span>{transcriptionNote}</span>
              <button
                type="button"
                onClick={() => setTranscriptionNote('')}
                className="text-[#193B2D] hover:opacity-70 cursor-pointer"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            {canListen && (
            <button
              type="button"
              onClick={recording ? finishVoiceCapture : () => void startVoiceCapture()}
              disabled={sending || transcribing}
              title={recording ? 'Stop listening' : 'Speak instead of typing'}
              aria-label={recording ? 'Stop listening' : 'Speak instead of typing'}
              className={`inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition cursor-pointer disabled:opacity-50 ${
                recording
                  ? 'border-[#B3541E] bg-[#F9ECEA] text-[#B3541E]'
                  : 'border-[#CFC7B2] bg-[#FBF8F1] text-[#193B2D] hover:bg-[#E9F0E6]'
              }`}
            >
              {recording ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            </button>
            )}
            <textarea
              ref={boxRef}
              aria-label="Your question"
              maxLength={2000}
              rows={1}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void sendMessage();
                }
              }}
              placeholder="Type your question"
              disabled={sending || transcribing}
              className="flex-1 resize-none rounded-xl border border-[#CFC7B2] bg-[#FBF8F1] px-3.5 py-2.5 text-base text-[#10291F] placeholder:text-[#6B6F67] focus:border-[#193B2D] focus:outline-none"
            />
            <Button type="submit" size="md" aria-label="Send" disabled={sending || transcribing || !draft.trim()}>
              <Send className="h-4 w-4" />
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
