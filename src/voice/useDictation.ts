import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { VOICE_LANGUAGE } from '../config';
import { noteVoiceActivity } from '../safety/useInactivityTimeout';
import {
  canAskForOnDeviceSpeech,
  checkOnDeviceSpeech,
  createOnDeviceRecognition,
  installOnDeviceSpeech,
  missingSpeechDetail,
  type Recognition,
  type RecognitionResultEvent,
  type SpeechEngine,
} from './speechRecognition';
import { canUseWhisper, watchWhisper, whisperProblem } from './whisper/engine';

export type DictationStatus =
  // Asking the browser whether it can recognize speech on this device.
  | 'checking'
  // It can't, so voice typing is not offered.
  | 'unavailable'
  | 'ready'
  // Downloading the on-device speech model, the first time only.
  | 'preparing'
  | 'listening';

// 'slow': this computer is too slow for voice typing with Whisper.
// 'download': Whisper's download failed (a dropped connection); pressing again retries.
export type DictationError = 'blocked' | 'noSpeech' | 'install' | 'download' | 'slow' | 'other';

export interface Dictation {
  status: DictationStatus;
  // The browser's own speech recognition, or Whisper where the browser has none.
  engine: SpeechEngine;
  error: DictationError | null;
  // Words heard so far in the current phrase, not final yet. Shown, never saved.
  pending: string;
  // What the browser said when asked about on-device speech. Demo note only.
  detail: string;
  start: () => Promise<void>;
  stop: () => void;
}

function toDictationError(browserError: string): DictationError | null {
  switch (browserError) {
    case 'aborted':
      return null;
    case 'not-allowed':
    case 'service-not-allowed':
      return 'blocked';
    case 'no-speech':
      return 'noSpeech';
    default:
      return 'other';
  }
}

// The browser has one microphone. Starting voice typing in one place turns it
// off anywhere else, so two fields never hear the same words.
let activeListener: Recognition | null = null;
const micWatchers = new Set<() => void>();

function setActiveListener(listener: Recognition | null) {
  activeListener = listener;
  for (const watcher of micWatchers) watcher();
}

function watchMicrophone(onChange: () => void): () => void {
  micWatchers.add(onChange);
  return () => micWatchers.delete(onChange);
}

// Fields still working on what she said (tidying it), after listening ended.
let fieldsWorking = 0;

const microphoneOn = () => activeListener !== null || fieldsWorking > 0;

/** True right now if a field is still working on what she said (tidying it). */
export const isFieldWorking = () => fieldsWorking > 0;

/**
 * True while any field, the incident questions, or voice control is
 * listening, or a field is still tidying what she said.
 */
export function useMicrophoneOn(): boolean {
  return useSyncExternalStore(watchMicrophone, microphoneOn, () => false);
}

/** Counts this field as busy while `working` is true, so voice control waits for it. */
export function useHoldMicrophone(working: boolean) {
  useEffect(() => {
    if (!working) return;
    fieldsWorking += 1;
    for (const watcher of micWatchers) watcher();
    return () => {
      fieldsWorking -= 1;
      for (const watcher of micWatchers) watcher();
    };
  }, [working]);
}

/**
 * Voice typing for one field. onPhrase gets each finished phrase (usually
 * what she said before a pause). The microphone turns off when the component
 * using this hook goes away: after a step change, a timeout, or Quick exit.
 */
export function useDictation(onPhrase: (phrase: string) => void): Dictation {
  const [status, setStatus] = useState<DictationStatus>(() =>
    canAskForOnDeviceSpeech() ? 'checking' : 'unavailable',
  );
  const [error, setError] = useState<DictationError | null>(null);
  const [pending, setPending] = useState('');
  const [detail, setDetail] = useState(() => (canAskForOnDeviceSpeech() ? '' : missingSpeechDetail()));
  const needsDownload = useRef(false);
  // The browser's own speech recognition, or Whisper where the browser has none.
  const engine = useRef<SpeechEngine>('browser');
  const recognition = useRef<Recognition | null>(null);
  const mounted = useRef(true);
  const onPhraseRef = useRef(onPhrase);

  useEffect(() => {
    onPhraseRef.current = onPhrase;
  }, [onPhrase]);

  useEffect(() => {
    mounted.current = true;
    if (canAskForOnDeviceSpeech()) {
      checkOnDeviceSpeech(VOICE_LANGUAGE).then((check) => {
        if (!mounted.current) return;
        needsDownload.current = check.status === 'downloadable';
        engine.current = check.engine ?? 'browser';
        setDetail(check.detail);
        setStatus(check.status === 'unavailable' ? 'unavailable' : 'ready');
      });
    }
    return () => {
      mounted.current = false;
      recognition.current?.abort();
      recognition.current = null;
    };
  }, []);

  // Whisper turned out to be too slow on this computer (found by another
  // box): no microphone here either, rather than one that can't work.
  useEffect(
    () =>
      watchWhisper(() => {
        if (mounted.current && engine.current === 'whisper' && !canUseWhisper()) setStatus('unavailable');
      }),
    [],
  );

  const handleResult = useCallback((event: RecognitionResultEvent) => {
    noteVoiceActivity();
    let notFinal = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const result = event.results[i];
      const text = result[0].transcript;
      if (result.isFinal) onPhraseRef.current(text);
      else notFinal += text;
    }
    setPending(notFinal.trim());
  }, []);

  const start = useCallback(async () => {
    if (recognition.current) return;
    setError(null);

    if (needsDownload.current) {
      setStatus('preparing');
      const installed = await installOnDeviceSpeech(VOICE_LANGUAGE, engine.current);
      if (!mounted.current) return;
      if (!installed) {
        setStatus('ready');
        const problem = engine.current === 'whisper' ? whisperProblem() : null;
        setError(problem === 'slow' ? 'slow' : problem === 'failed' ? 'download' : 'install');
        // Tried again next time, as long as it might still work.
        if (problem === 'failed') needsDownload.current = true;
        return;
      }
      needsDownload.current = false;
    }

    const listener = createOnDeviceRecognition(VOICE_LANGUAGE, engine.current);
    if (!listener) {
      setStatus('unavailable');
      return;
    }
    listener.onresult = handleResult;
    listener.onerror = (event) => setError(toDictationError(event.error));
    listener.onend = () => {
      recognition.current = null;
      if (activeListener === listener) setActiveListener(null);
      if (!mounted.current) return;
      setPending('');
      setStatus('ready');
    };

    activeListener?.abort();
    recognition.current = listener;
    setActiveListener(listener);
    try {
      listener.start();
      setStatus('listening');
    } catch {
      recognition.current = null;
      setActiveListener(null);
      setStatus('ready');
      setError('other');
    }
  }, [handleResult]);

  // stop() lets the browser finish the last phrase; onend then sets 'ready'.
  const stop = useCallback(() => recognition.current?.stop(), []);

  return { status, engine: engine.current, error, pending, detail, start, stop };
}
