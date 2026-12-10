// Voice typing with Whisper, for browsers without on-device speech recognition
// (Firefox, Safari): finding phrases in microphone sound, cleaning Whisper's
// text, and the recognizer that behaves like the browser's. Synthetic sound,
// fake microphone, fake Whisper. No real model runs here.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanTranscript, downsample, PhraseCutter, SAMPLE_RATE, type PhraseEvent } from '../src/voice/whisper/phrases';
import { WhisperRecognition, type WhisperDeps } from '../src/voice/whisper/engine';
import { MicrophoneError } from '../src/voice/whisper/microphone';

/** Sound at 16 kHz: a list of [milliseconds, loudness]. Speech is a loud tone, quiet is faint hiss. */
function sound(...parts: [number, number][]): Float32Array {
  const total = parts.reduce((sum, [ms]) => sum + Math.round((ms / 1000) * SAMPLE_RATE), 0);
  const out = new Float32Array(total);
  let at = 0;
  for (const [ms, level] of parts) {
    const n = Math.round((ms / 1000) * SAMPLE_RATE);
    for (let i = 0; i < n; i++) {
      const tone = Math.sin((2 * Math.PI * 220 * (at + i)) / SAMPLE_RATE) * level;
      const hiss = (((at + i) * 7919) % 100) / 100000 - 0.0005;
      out[at + i] = tone + hiss;
    }
    at += n;
  }
  return out;
}

const QUIET = 0;
const TALK = 0.2;

/** Feeds sound to a cutter in microphone-sized chunks, collecting what it found. */
function cut(audio: Float32Array, cutter = new PhraseCutter({ pauseMs: 700 })): PhraseEvent[] {
  const events: PhraseEvent[] = [];
  for (let at = 0; at < audio.length; at += 683) events.push(...cutter.push(audio.slice(at, at + 683)));
  return events;
}

const phrases = (events: PhraseEvent[]) =>
  events.filter((event): event is Extract<PhraseEvent, { kind: 'phrase' }> => event.kind === 'phrase');
const ms = (audio: Float32Array) => Math.round((audio.length / SAMPLE_RATE) * 1000);

describe('microphone sound for Whisper', () => {
  it('turns 48 kHz into 16 kHz by averaging', () => {
    const input = new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]);
    expect(Array.from(downsample(input, 48000))).toEqual([2, 5, 8]);
    expect(downsample(new Float32Array(48000), 48000)).toHaveLength(16000);
    expect(Array.from(downsample(input, 16000))).toEqual(Array.from(input));
  });
});

describe('finding the phrases she says', () => {
  it('finds one phrase between quiet, with a little sound kept before it', () => {
    const found = phrases(cut(sound([1000, QUIET], [1200, TALK], [1500, QUIET])));
    expect(found).toHaveLength(1);
    // 1.2 s of speech, plus up to 0.3 s before it and 0.2 s after.
    expect(ms(found[0].audio)).toBeGreaterThanOrEqual(1200);
    expect(ms(found[0].audio)).toBeLessThanOrEqual(1800);
  });

  it('says when speech starts, before the phrase is finished', () => {
    const events = cut(sound([500, QUIET], [600, TALK]));
    expect(events.map((event) => event.kind)).toEqual(['speechStart']);
  });

  it('keeps a short breath inside one phrase, and splits at a real pause', () => {
    expect(phrases(cut(sound([500, QUIET], [800, TALK], [300, QUIET], [800, TALK], [1200, QUIET])))).toHaveLength(1);
    expect(phrases(cut(sound([500, QUIET], [800, TALK], [1000, QUIET], [800, TALK], [1200, QUIET])))).toHaveLength(2);
  });

  it('ignores a click or a cough', () => {
    expect(phrases(cut(sound([500, QUIET], [150, TALK], [1500, QUIET])))).toHaveLength(0);
  });

  it('ignores steady background noise, like a fan', () => {
    expect(phrases(cut(sound([3000, 0.003])))).toHaveLength(0);
  });

  it('sends a very long phrase on in parts, so she is not kept waiting', () => {
    const cutter = new PhraseCutter({ pauseMs: 700, maxPhraseMs: 3000 });
    expect(phrases(cut(sound([500, QUIET], [7000, TALK]), cutter)).length).toBeGreaterThanOrEqual(2);
  });

  it('gives the phrase she was in the middle of when listening ends', () => {
    const cutter = new PhraseCutter({ pauseMs: 700 });
    cut(sound([500, QUIET], [900, TALK]), cutter);
    expect(cutter.speaking).toBe(true);
    expect(phrases(cutter.flush())).toHaveLength(1);
    expect(cutter.speaking).toBe(false);
  });
});

describe("cleaning Whisper's text", () => {
  it.each([
    [' He followed me to my car. ', 'He followed me to my car.'],
    ['[BLANK_AUDIO]', ''],
    ['(coughs) He called me.', 'He called me.'],
    ['♪♪', ''],
    [' you', ''],
    ['Thanks for watching!', ''],
    ['...', ''],
    ['Thank you.', 'Thank you.'],
    ['Yes.', 'Yes.'],
  ])('"%s" is "%s"', (text, words) => {
    expect(cleanTranscript(text)).toBe(words);
  });
});

// ---------------------------------------------------------------------------

interface FakeMic {
  feed: (audio: Float32Array) => void;
  stopped: boolean;
}

function setup(overrides: Partial<WhisperDeps> = {}) {
  const mic: FakeMic = { feed: () => {}, stopped: false };
  const heard: Float32Array[] = [];
  const deps: WhisperDeps = {
    openMicrophone: async (onSound) => {
      mic.feed = (audio) => {
        for (let at = 0; at < audio.length; at += 683) onSound(audio.slice(at, at + 683));
      };
      return {
        stop: () => {
          mic.stopped = true;
        },
      };
    },
    transcribe: async (audio) => {
      heard.push(audio);
      return 'He waited by my car.';
    },
    pauseMs: 700,
    noSpeechMs: 5000,
    ...overrides,
  };
  const recognition = new WhisperRecognition(deps);
  const results: { text: string; isFinal: boolean }[][] = [];
  const errors: string[] = [];
  let ended = 0;
  recognition.onresult = (event) => {
    const list = [];
    for (let i = 0; i < event.results.length; i++) {
      list.push({ text: event.results[i][0].transcript, isFinal: event.results[i].isFinal });
    }
    results.push(list);
  };
  recognition.onerror = (event) => errors.push(event.error);
  recognition.onend = () => {
    ended += 1;
  };
  return { recognition, mic, heard, results, errors, ended: () => ended };
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('speech recognition with Whisper', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs on this device, and keeps listening through pauses', () => {
    const { recognition } = setup();
    expect(recognition).toMatchObject({ processLocally: true, continuous: true, interimResults: true });
  });

  it('shows "…" while she talks, then her words once the phrase is turned into text', async () => {
    const { recognition, mic, results, heard } = setup();
    recognition.start();
    await settle();
    mic.feed(sound([500, QUIET], [1000, TALK]));
    expect(results.at(-1)).toEqual([{ text: '…', isFinal: false }]);
    mic.feed(sound([1000, QUIET]));
    await settle();
    expect(heard).toHaveLength(1);
    expect(results.at(-1)).toEqual([{ text: 'He waited by my car.', isFinal: true }]);
  });

  it('gives each phrase its own result, in order', async () => {
    let n = 0;
    const { recognition, mic, results } = setup({ transcribe: async () => `Phrase ${++n}.` });
    recognition.start();
    await settle();
    mic.feed(sound([500, QUIET], [800, TALK], [1000, QUIET], [800, TALK], [1000, QUIET]));
    await settle();
    await settle();
    expect(results.at(-1)).toEqual([
      { text: 'Phrase 1.', isFinal: true },
      { text: 'Phrase 2.', isFinal: true },
    ]);
  });

  it('on stop, finishes the phrase she was saying, then ends', async () => {
    const { recognition, mic, results, ended } = setup();
    recognition.start();
    await settle();
    mic.feed(sound([500, QUIET], [900, TALK]));
    recognition.stop();
    expect(mic.stopped).toBe(true);
    expect(ended()).toBe(0);
    await settle();
    await settle();
    expect(results.at(-1)).toEqual([{ text: 'He waited by my car.', isFinal: true }]);
    expect(ended()).toBe(1);
  });

  it('on abort, ends at once and adds nothing more', async () => {
    const { recognition, mic, results, ended } = setup();
    recognition.start();
    await settle();
    mic.feed(sound([500, QUIET], [900, TALK], [1000, QUIET]));
    recognition.abort();
    await settle();
    expect(ended()).toBe(1);
    expect(results.every((list) => list.every((result) => !result.isFinal))).toBe(true);
  });

  it('adds nothing for a noise Whisper mistakes for words', async () => {
    const { recognition, mic, results } = setup({ transcribe: async () => ' you' });
    recognition.start();
    await settle();
    mic.feed(sound([500, QUIET], [600, TALK], [1000, QUIET]));
    await settle();
    expect(results.at(-1)).toEqual([{ text: '', isFinal: true }]);
  });

  it('says "no-speech" and ends when she says nothing', async () => {
    vi.useFakeTimers();
    const { recognition, errors, ended, mic } = setup();
    recognition.start();
    await vi.advanceTimersByTimeAsync(5000);
    expect(errors).toEqual(['no-speech']);
    expect(ended()).toBe(1);
    expect(mic.stopped).toBe(true);
  });

  it('says "not-allowed" when the microphone is blocked', async () => {
    const { recognition, errors, ended } = setup({
      openMicrophone: async () => {
        throw new MicrophoneError('not-allowed');
      },
    });
    recognition.start();
    await settle();
    expect(errors).toEqual(['not-allowed']);
    expect(ended()).toBe(1);
  });

  it('turns the microphone off if stopped while it was still opening', async () => {
    const { recognition, mic, ended } = setup();
    recognition.start();
    recognition.stop();
    await settle();
    expect(ended()).toBe(1);
    expect(mic.stopped).toBe(true);
  });

  it('can only be started once, like the browser', () => {
    const { recognition } = setup();
    recognition.start();
    expect(() => recognition.start()).toThrow();
  });
});

describe('when the sound itself stops', () => {
  it('ends the phrase if the microphone sends nothing more mid-phrase (muted, unplugged, or Firefox)', async () => {
    vi.useFakeTimers();
    const { recognition, mic, results } = setup();
    recognition.start();
    await vi.advanceTimersByTimeAsync(0);
    // She talks, then no more sound at all arrives: not even quiet.
    mic.feed(sound([500, QUIET], [900, TALK]));
    expect(results.at(-1)).toEqual([{ text: '…', isFinal: false }]);
    await vi.advanceTimersByTimeAsync(1100);
    expect(results.at(-1)).toEqual([{ text: 'He waited by my car.', isFinal: true }]);
  });
});

describe("Whisper's download, with a fake worker", () => {
  // What the next fake worker answers when asked to load: 'failed', or how long the speed test took.
  const replies: ('failed' | number)[] = [];

  class FakeWorker {
    onmessage: ((event: { data: unknown }) => void) | null = null;
    onerror: ((event: { message: string }) => void) | null = null;
    postMessage(message: { type: string }) {
      if (message.type !== 'load') return;
      const reply = replies.shift();
      setTimeout(() =>
        this.onmessage?.({ data: reply === 'failed' ? { type: 'failed', reason: 'network' } : { type: 'loaded', testMs: reply } }),
      );
    }
    terminate() {}
  }

  async function freshEngine() {
    vi.useRealTimers();
    vi.resetModules();
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('AudioContext', class {});
    Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia: async () => ({}) }, configurable: true });
    return import('../src/voice/whisper/engine');
  }

  afterEach(() => {
    vi.unstubAllGlobals();
    Object.defineProperty(navigator, 'mediaDevices', { value: undefined, configurable: true });
    replies.length = 0;
  });

  it('tries the download again after it failed (a dropped connection)', async () => {
    const engine = await freshEngine();
    replies.push('failed', 300);
    expect(await engine.installWhisper()).toBe(false);
    expect(engine.whisperProblem()).toBe('failed');
    // Still offered: the next press tries again.
    expect(engine.whisperStatus()).toBe('downloadable');
    expect(await engine.installWhisper()).toBe(true);
    expect(engine.whisperStatus()).toBe('available');
    // And it no longer says it failed.
    expect(engine.whisperProblem()).toBeNull();
  });

  it('is not offered again on a computer too slow for it', async () => {
    const engine = await freshEngine();
    const changed = vi.fn();
    engine.watchWhisper(changed);
    replies.push(60000);
    expect(await engine.installWhisper()).toBe(false);
    expect(engine.whisperProblem()).toBe('slow');
    expect(engine.canUseWhisper()).toBe(false);
    expect(engine.whisperStatus()).toBe('unavailable');
    expect(changed).toHaveBeenCalled();
  });
});
