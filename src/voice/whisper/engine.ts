// Voice typing where the browser has no on-device speech recognition (Firefox,
// Safari, Edge): Whisper, running in this browser. WhisperRecognition behaves
// like the browser's own speech recognition (src/voice/speechRecognition.ts),
// so every microphone in the app works with it unchanged: the field
// microphones, "Answer by voice", and voice control.
import {
  DEMO_MODE,
  WHISPER_BASE,
  WHISPER_ENABLED,
  WHISPER_MODEL,
  WHISPER_NO_SPEECH_MS,
  WHISPER_PHRASE_PAUSE_MS,
  WHISPER_TOO_SLOW_MS,
} from '../../config';
import type { Recognition, RecognitionErrorEvent, RecognitionResultEvent } from '../speechRecognition';
import { MicrophoneError, openMicrophone, type Microphone } from './microphone';
import { cleanTranscript, PhraseCutter, type PhraseEvent } from './phrases';
import type { WorkerReply } from './whisper.worker';

export type WhisperStatus = 'available' | 'downloadable' | 'unavailable';
// Why Whisper isn't offered after trying: this computer is too slow, or it failed to load.
export type WhisperProblem = 'slow' | 'failed';

let worker: Worker | null = null;
let loading: Promise<boolean> | null = null;
let ready = false;
let problem: WhisperProblem | null = null;
let nextId = 1;
const waiting = new Map<number, { resolve: (text: string) => void; reject: (error: Error) => void }>();
const watchers = new Set<() => void>();

/** Calls onChange when Whisper becomes ready, or turns out not to work here. */
export function watchWhisper(onChange: () => void): () => void {
  watchers.add(onChange);
  return () => watchers.delete(onChange);
}

const tellWatchers = () => watchers.forEach((watcher) => watcher());

// Phones and tablets: a model in a web page can use more memory than they
// allow a tab, and they are slower. Not offered there for now.
function isPhoneOrTablet(): boolean {
  const agent = navigator.userAgent;
  return /Android|iPhone|iPad|iPod|Mobile/i.test(agent) || (/Macintosh/.test(agent) && navigator.maxTouchPoints > 1);
}

/** True if this browser can run Whisper: the setting is on, and it has what Whisper needs. */
export function canUseWhisper(): boolean {
  if (!WHISPER_ENABLED || problem === 'slow' || typeof window === 'undefined') return false;
  if (typeof Worker === 'undefined' || typeof WebAssembly === 'undefined' || typeof AudioContext === 'undefined') return false;
  if (!navigator.mediaDevices?.getUserMedia) return false;
  return !isPhoneOrTablet();
}

export function whisperStatus(): WhisperStatus {
  if (!canUseWhisper()) return 'unavailable';
  return ready ? 'available' : 'downloadable';
}

export function whisperProblem(): WhisperProblem | null {
  return problem;
}

function onReply(event: MessageEvent<WorkerReply>) {
  const message = event.data;
  if (message.type === 'text' || message.type === 'error') {
    const request = waiting.get(message.id);
    waiting.delete(message.id);
    if (message.type === 'text') request?.resolve(message.text);
    else request?.reject(new Error(message.reason));
  }
}

/**
 * Downloads Whisper (about 48 MB, the first time only) and checks this
 * computer is fast enough. True when it is ready. Safe to call more than once.
 */
export function installWhisper(): Promise<boolean> {
  if (ready) return Promise.resolve(true);
  if (!canUseWhisper()) return Promise.resolve(false);
  // A download that failed before (a dropped connection) is tried again.
  if (problem === 'failed') problem = null;
  loading ??= new Promise<boolean>((resolve) => {
    const giveUp = (reason: WhisperProblem, detail = '') => {
      // Demo and development only: why, for whoever is testing. It never holds her words.
      if (DEMO_MODE) console.warn(`Whisper not used (${reason})${detail ? `: ${detail}` : ''}`);
      problem = reason;
      worker?.terminate();
      worker = null;
      loading = null;
      resolve(false);
      tellWatchers();
    };
    worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
    worker.onerror = (event) => giveUp('failed', event.message);
    worker.onmessage = (event: MessageEvent<WorkerReply>) => {
      const message = event.data;
      if (message.type === 'loaded') {
        if (message.testMs > WHISPER_TOO_SLOW_MS) {
          giveUp('slow', `${Math.round(message.testMs)} ms for the test phrase`);
          return;
        }
        ready = true;
        worker!.onmessage = onReply;
        resolve(true);
        tellWatchers();
      } else if (message.type === 'failed') {
        giveUp('failed', message.reason);
      }
    };
    worker.postMessage({ type: 'load', base: new URL(WHISPER_BASE, window.location.origin).href, model: WHISPER_MODEL });
  });
  return loading;
}

/** Whisper's text for one phrase, from the worker. */
function transcribe(audio: Float32Array): Promise<string> {
  if (!worker || !ready) return Promise.reject(new Error('not loaded'));
  const id = nextId++;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    worker!.postMessage({ type: 'transcribe', id, audio }, [audio.buffer]);
  });
}

interface Result {
  isFinal: boolean;
  [index: number]: { transcript: string };
}

const result = (transcript: string, isFinal: boolean): Result => Object.assign([{ transcript }], { isFinal });

export interface WhisperDeps {
  openMicrophone: (onSound: (chunk: Float32Array) => void) => Promise<Microphone>;
  transcribe: (audio: Float32Array) => Promise<string>;
  pauseMs: number;
  noSpeechMs: number;
}

/**
 * Speech recognition with Whisper, behaving like the browser's: start(),
 * then results as she talks (a "…" while she is mid-phrase, then her words
 * once the phrase is turned into text), then onend after stop() or abort().
 * Errors use the browser's names: "not-allowed", "no-speech", "audio-capture".
 */
export class WhisperRecognition implements Recognition {
  lang = 'en-US';
  continuous = true;
  interimResults = true;
  processLocally = true;
  onresult: ((event: RecognitionResultEvent) => void) | null = null;
  onerror: ((event: RecognitionErrorEvent) => void) | null = null;
  onend: (() => void) | null = null;

  private state: 'idle' | 'starting' | 'listening' | 'stopping' | 'ended' = 'idle';
  private microphone: Microphone | null = null;
  private cutter: PhraseCutter;
  private results: Result[] = [];
  // The result for the phrase she is saying now, shown as "…".
  private openSlot: number | null = null;
  private work: Promise<void> = Promise.resolve();
  private noSpeechTimer: ReturnType<typeof setTimeout> | undefined;
  // Ends a phrase when the sound itself stops (a muted or unplugged
  // microphone, or Firefox when the source goes quiet), not just when it gets quiet.
  private soundStoppedTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly deps: WhisperDeps) {
    this.cutter = new PhraseCutter({ pauseMs: deps.pauseMs });
  }

  start(): void {
    if (this.state !== 'idle') throw new DOMException('Already started', 'InvalidStateError');
    this.state = 'starting';
    this.deps
      .openMicrophone((chunk) => this.hear(chunk))
      .then(
        (microphone) => {
          if (this.state !== 'starting') {
            microphone.stop();
            return;
          }
          this.microphone = microphone;
          this.state = 'listening';
          this.noSpeechTimer = setTimeout(() => {
            this.fail('no-speech');
          }, this.deps.noSpeechMs);
        },
        (error) => this.fail(error instanceof MicrophoneError ? error.problem : 'audio-capture'),
      );
  }

  stop(): void {
    if (this.state === 'starting') {
      this.end();
      return;
    }
    if (this.state !== 'listening') return;
    this.state = 'stopping';
    this.closeMicrophone();
    // The phrase she was in the middle of still counts.
    this.cutter.flush().forEach((event) => this.handle(event));
    if (this.openSlot !== null) this.update(this.openSlot, '', false);
    void this.work.then(() => this.end());
  }

  abort(): void {
    this.end();
  }

  private hear(chunk: Float32Array) {
    if (this.state !== 'listening') return;
    this.cutter.push(chunk).forEach((event) => this.handle(event));
    clearTimeout(this.soundStoppedTimer);
    this.soundStoppedTimer = setTimeout(() => {
      if (this.state === 'listening' && this.cutter.speaking) this.cutter.flush().forEach((event) => this.handle(event));
    }, this.deps.pauseMs + 300);
  }

  private handle(event: PhraseEvent) {
    if (event.kind === 'speechStart') {
      clearTimeout(this.noSpeechTimer);
      this.openSlot = this.results.length;
      this.results.push(result('…', false));
      this.emit(this.openSlot);
      return;
    }
    const slot = this.openSlot ?? this.results.push(result('…', false)) - 1;
    this.openSlot = null;
    this.work = this.work
      .then(() => this.deps.transcribe(event.audio))
      .then(
        (text) => this.update(slot, cleanTranscript(text), true),
        () => this.update(slot, '', true),
      );
  }

  private update(slot: number, transcript: string, isFinal: boolean) {
    if (this.state === 'ended') return;
    this.results[slot] = result(transcript, isFinal);
    this.emit(slot);
  }

  private emit(resultIndex: number) {
    this.onresult?.({ resultIndex, results: this.results });
  }

  private fail(error: string) {
    if (this.state === 'ended') return;
    this.onerror?.({ error });
    this.end();
  }

  private closeMicrophone() {
    clearTimeout(this.noSpeechTimer);
    clearTimeout(this.soundStoppedTimer);
    this.microphone?.stop();
    this.microphone = null;
  }

  private end() {
    if (this.state === 'ended') return;
    this.state = 'ended';
    this.closeMicrophone();
    this.onend?.();
  }
}

export function createWhisperRecognition(lang: string): Recognition {
  const recognition = new WhisperRecognition({
    openMicrophone,
    transcribe,
    pauseMs: WHISPER_PHRASE_PAUSE_MS,
    noSpeechMs: WHISPER_NO_SPEECH_MS,
  });
  recognition.lang = lang;
  return recognition;
}
