// Turns microphone sound into phrases for Whisper, and Whisper's text into
// her words. Pure functions, no browser APIs.
//
// The browser's own speech recognition hears words as she says them and ends
// a phrase when she pauses. Whisper only turns a finished recording into
// text, so the app listens for when she starts and stops talking (by how loud
// the sound is), and sends each phrase to Whisper on its own.

export const SAMPLE_RATE = 16000;
const FRAME = 480; // 30 ms at 16 kHz
const FRAME_MS = 30;

/** Sound at the microphone's rate, as 16 kHz, which Whisper takes. Averages, so it doesn't alias. */
export function downsample(input: Float32Array, fromRate: number, toRate = SAMPLE_RATE): Float32Array {
  if (fromRate === toRate) return input.slice();
  const ratio = fromRate / toRate;
  const out = new Float32Array(Math.floor(input.length / ratio));
  for (let i = 0; i < out.length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    out[i] = end > start ? sum / (end - start) : 0;
  }
  return out;
}

function loudness(frame: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < frame.length; i++) sum += frame[i] * frame[i];
  return Math.sqrt(sum / frame.length);
}

export interface PhraseOptions {
  // Quiet for this long ends a phrase.
  pauseMs: number;
  // Shorter sounds (a click, a cough) are not speech.
  minSpeechMs?: number;
  // A phrase this long is sent on, even mid-speech, so she isn't kept waiting.
  maxPhraseMs?: number;
  // Sound kept from just before speech starts, so the first word isn't clipped.
  preRollMs?: number;
}

export type PhraseEvent = { kind: 'speechStart' } | { kind: 'phrase'; audio: Float32Array };

/**
 * Listens to 16 kHz sound, a chunk at a time, and gives each phrase she says.
 * Speech is sound well above the room's own noise, which it keeps learning,
 * so a fan or traffic doesn't count as talking.
 */
export class PhraseCutter {
  private readonly pauseFrames: number;
  private readonly minSpeechFrames: number;
  private readonly maxFrames: number;
  private readonly preRollFrames: number;
  private leftover = new Float32Array(0);
  private noise = 0.004;
  private loudRun = 0;
  private before: Float32Array[] = [];
  private phrase: Float32Array[] | null = null;
  private speechFrames = 0;
  private quietFrames = 0;

  constructor({ pauseMs, minSpeechMs = 250, maxPhraseMs = 20000, preRollMs = 300 }: PhraseOptions) {
    this.pauseFrames = Math.ceil(pauseMs / FRAME_MS);
    this.minSpeechFrames = Math.ceil(minSpeechMs / FRAME_MS);
    this.maxFrames = Math.ceil(maxPhraseMs / FRAME_MS);
    this.preRollFrames = Math.ceil(preRollMs / FRAME_MS);
  }

  /** True while she is talking. */
  get speaking(): boolean {
    return this.phrase !== null;
  }

  push(chunk: Float32Array): PhraseEvent[] {
    const events: PhraseEvent[] = [];
    const all = new Float32Array(this.leftover.length + chunk.length);
    all.set(this.leftover);
    all.set(chunk, this.leftover.length);
    let at = 0;
    for (; at + FRAME <= all.length; at += FRAME) this.frame(all.slice(at, at + FRAME), events);
    this.leftover = all.slice(at);
    return events;
  }

  /** Listening ended: the phrase she was in the middle of, if it was speech. */
  flush(): PhraseEvent[] {
    const events: PhraseEvent[] = [];
    if (this.phrase) this.finish(events);
    return events;
  }

  private threshold(): number {
    return Math.max(0.012, this.noise * 3);
  }

  private frame(frame: Float32Array, events: PhraseEvent[]) {
    const level = loudness(frame);
    if (!this.phrase) {
      // Learn the room's noise while she isn't talking.
      if (level < this.threshold()) this.noise = Math.max(0.001, this.noise * 0.95 + level * 0.05);
      this.before.push(frame);
      if (this.before.length > this.preRollFrames) this.before.shift();
      this.loudRun = level >= this.threshold() ? this.loudRun + 1 : 0;
      // Three loud frames in a row (90 ms) is speech starting.
      if (this.loudRun >= 3) {
        this.phrase = [...this.before];
        this.before = [];
        this.speechFrames = this.loudRun;
        this.quietFrames = 0;
        events.push({ kind: 'speechStart' });
      }
      return;
    }

    this.phrase.push(frame);
    // A little quieter than the start still counts as speech, so a soft word doesn't end it.
    if (level >= this.threshold() * 0.6) {
      this.speechFrames += 1 + this.quietFrames;
      this.quietFrames = 0;
    } else {
      this.quietFrames += 1;
    }
    if (this.quietFrames >= this.pauseFrames || this.phrase.length >= this.maxFrames) this.finish(events);
  }

  private finish(events: PhraseEvent[]) {
    const frames = this.phrase ?? [];
    this.phrase = null;
    this.loudRun = 0;
    // Keep a little of the quiet after the last word, not all of it.
    const keep = Math.max(0, frames.length - Math.max(0, this.quietFrames - 7));
    this.quietFrames = 0;
    if (this.speechFrames < this.minSpeechFrames) return;
    const audio = new Float32Array(keep * FRAME);
    for (let i = 0; i < keep; i++) audio.set(frames[i], i * FRAME);
    events.push({ kind: 'phrase', audio });
  }
}

// Whisper sometimes "hears" these in a noise or a breath, from the videos it
// learned from. They are dropped when they are all it heard.
const NOT_SPEECH = new Set([
  'you',
  'thanks for watching',
  'thank you for watching',
  'please subscribe',
  'subtitles by the amaraorg community',
]);

/**
 * Whisper's text as her words: sound labels like "[BLANK_AUDIO]" or
 * "(coughs)" removed, and empty when it heard no real words.
 */
export function cleanTranscript(text: string): string {
  const cleaned = text
    .replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|♪+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!/[a-z0-9]/i.test(cleaned)) return '';
  const plain = cleaned
    .toLowerCase()
    .replace(/[^a-z0-9 ]+/g, '')
    .trim();
  return NOT_SPEECH.has(plain) ? '' : cleaned;
}
