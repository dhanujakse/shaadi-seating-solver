/** Modular Speech-to-Text (STT) and Text-to-Speech (TTS) utilities for English, Hindi & Tamil. */
import { api } from '../api';

export type VoiceLangHint = 'auto' | 'en' | 'hi' | 'ta';

interface SpeechRecLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export function detectScriptBcp47(text: string): 'ta-IN' | 'hi-IN' | 'en-IN' {
  if (/[\u0B80-\u0BFF]/.test(text)) return 'ta-IN';
  if (/[\u0900-\u097F]/.test(text)) return 'hi-IN';
  return 'en-IN';
}

export function browserSpeechSupported(): boolean {
  const w = window as unknown as Record<string, unknown>;
  return Boolean(w.SpeechRecognition || w.webkitSpeechRecognition);
}

export function startBrowserSpeech(
  langHint: VoiceLangHint,
  onTranscript: (text: string) => void,
  onError: (msg: string) => void,
  onEnd: () => void,
): () => void {
  const w = window as unknown as Record<string, new () => SpeechRecLike>;
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    onError('Browser speech recognition is not supported here.');
    onEnd();
    return () => {};
  }
  const rec = new Ctor();
  rec.lang = langHint === 'ta' ? 'ta-IN' : langHint === 'hi' ? 'hi-IN' : 'en-IN';
  rec.interimResults = true;
  rec.continuous = true;

  rec.onresult = (ev) => {
    let full = '';
    for (let i = 0; i < ev.results.length; i += 1) {
      full += ev.results[i][0]?.transcript ?? '';
    }
    if (full.trim()) onTranscript(full.trim());
  };
  rec.onerror = (ev) => {
    if (ev.error !== 'aborted') {
      onError(`Microphone recognition error (${ev.error || 'unknown'}).`);
    }
  };
  rec.onend = onEnd;
  rec.start();
  return () => {
    try {
      rec.abort();
    } catch {
      // ignore stop errors
    }
  };
}

let activeAudio: HTMLAudioElement | null = null;
let activeObjectUrl: string | null = null;

export function stopSpeaking(): void {
  if (activeAudio) {
    activeAudio.pause();
    activeAudio.src = '';
    activeAudio = null;
  }
  if (activeObjectUrl) {
    URL.revokeObjectURL(activeObjectUrl);
    activeObjectUrl = null;
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
}

export async function speakText(
  text: string,
  preferBackendTts: boolean,
  onFinish?: () => void,
): Promise<void> {
  stopSpeaking();
  const clean = text.trim();
  if (!clean) {
    onFinish?.();
    return;
  }

  if (preferBackendTts) {
    try {
      const blob = await api.speakVoice(clean);
      const url = URL.createObjectURL(blob);
      activeObjectUrl = url;
      const audio = new Audio(url);
      activeAudio = audio;
      audio.onended = () => {
        stopSpeaking();
        onFinish?.();
      };
      audio.onerror = () => {
        stopSpeaking();
        onFinish?.();
      };
      await audio.play();
      return;
    } catch {
      // Fallback cleanly to browser speech synthesis if backend TTS is unavailable
    }
  }

  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    const utter = new SpeechSynthesisUtterance(clean);
    const bcp47 = detectScriptBcp47(clean);
    utter.lang = bcp47;
    const voices = window.speechSynthesis.getVoices();
    const match =
      voices.find((v) => v.lang.toLowerCase() === bcp47.toLowerCase()) ||
      voices.find((v) => v.lang.toLowerCase().startsWith(bcp47.slice(0, 2)));
    if (match) utter.voice = match;
    utter.onend = () => onFinish?.();
    utter.onerror = () => onFinish?.();
    window.speechSynthesis.speak(utter);
  } else {
    onFinish?.();
  }
}
