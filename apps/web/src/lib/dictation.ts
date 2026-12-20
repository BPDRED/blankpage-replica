/**
 * Voice dictation with no time limit.
 * Web and desktop: the browser's speech recognition (Chrome/Edge/Safari).
 * Android app: the native speech plugin when installed (see apps/android/README.md).
 */
type Listener = (text: string, final: boolean) => void;

export interface Dictation {
  stop(): void;
}

export function dictationSupported(): boolean {
  const w = window as any;
  return !!(w.SpeechRecognition || w.webkitSpeechRecognition || w.Capacitor?.Plugins?.SpeechRecognition);
}

export async function startDictation(onText: Listener, onEnd: (error?: string) => void, lang = navigator.language || 'en-US'): Promise<Dictation> {
  const w = window as any;
  const native = w.Capacitor?.isNativePlatform?.() && w.Capacitor?.Plugins?.SpeechRecognition;
  if (native) {
    const SR = native;
    await SR.requestPermissions?.();
    let stopped = false;
    await SR.addListener?.('partialResults', (d: { matches?: string[] }) => d.matches?.[0] && onText(d.matches[0], false));
    SR.start({ language: lang, partialResults: true, popup: false })
      .then((r: { matches?: string[] }) => {
        if (r?.matches?.[0]) onText(r.matches[0], true);
        if (!stopped) onEnd();
      })
      .catch((e: Error) => onEnd(e.message));
    return {
      stop() {
        stopped = true;
        SR.stop?.();
        SR.removeAllListeners?.();
        onEnd();
      },
    };
  }
  const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
  if (!Ctor) {
    onEnd('Dictation is not supported in this browser. Try Chrome, Edge or Safari.');
    return { stop() {} };
  }
  const rec = new Ctor();
  rec.lang = lang;
  rec.continuous = true;
  rec.interimResults = true;
  let active = true;
  rec.onresult = (e: any) => {
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const r = e.results[i];
      onText(r[0].transcript, r.isFinal);
    }
  };
  rec.onerror = (e: any) => {
    if (e.error === 'no-speech') return;
    active = false;
    onEnd(e.error === 'not-allowed' ? 'Microphone access was blocked.' : e.error === 'audio-capture' ? 'No microphone was found.' : `Dictation stopped (${e.error}).`);
  };
  // Browsers end a session after a pause; restart so there is no time cap.
  rec.onend = () => {
    if (active) {
      try {
        rec.start();
      } catch {
        onEnd();
      }
    } else onEnd();
  };
  rec.start();
  return {
    stop() {
      active = false;
      rec.stop();
    },
  };
}
