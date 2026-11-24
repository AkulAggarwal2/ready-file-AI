// Voice lab: measures Whisper speech-to-text in this browser, on this
// computer, before it is built into ReadyFile. Development only (not in the
// production build). For each setup it measures the download, the time to
// load, the time per sentence, how many times faster than real time that is,
// how well it heard the words, and whether the page lagged while it worked.

interface Setup {
  id: string;
  label: string;
  model: string;
  device: 'wasm' | 'webgpu';
  dtype: Record<string, string>;
}

const SETUPS: Setup[] = [
  {
    id: 'tiny-cpu',
    label: 'Tiny (41 MB), processor',
    model: 'onnx-community/whisper-tiny.en',
    device: 'wasm',
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
  },
  {
    id: 'base-cpu',
    label: 'Base (77 MB), processor',
    model: 'onnx-community/whisper-base.en',
    device: 'wasm',
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
  },
  {
    id: 'tiny-gpu',
    label: 'Tiny (64 MB), graphics (WebGPU)',
    model: 'onnx-community/whisper-tiny.en',
    device: 'webgpu',
    dtype: { encoder_model: 'fp32', decoder_model_merged: 'q8' },
  },
];

// Fictional sentences, read by the computer's own voice.
const SAMPLES = [
  {
    id: 'long',
    expected:
      'Last Friday he waited outside my work and followed me to my car. I told him to stop calling me, but he called eleven more times that night.',
  },
  { id: 'short', expected: 'Outside my gym.' },
  { id: 'accent', expected: "I'm here about stalking. He's my ex boyfriend." },
];

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const log = (line: string) => {
  $('log').textContent += `${line}\n`;
};

// ---------------------------------------------------------------------------
// Audio: everything becomes 16 kHz mono, which is what Whisper takes.

async function to16kMono(buffer: AudioBuffer): Promise<Float32Array> {
  const length = Math.ceil(buffer.duration * 16000);
  const offline = new OfflineAudioContext(1, length, 16000);
  const source = offline.createBufferSource();
  source.buffer = buffer;
  source.connect(offline.destination);
  source.start();
  const rendered = await offline.startRendering();
  return rendered.getChannelData(0).slice();
}

async function loadSample(id: string): Promise<Float32Array> {
  const response = await fetch(`/voice-lab/samples/${id}.wav`);
  const context = new AudioContext();
  const buffer = await context.decodeAudioData(await response.arrayBuffer());
  await context.close();
  return to16kMono(buffer);
}

// Recording from the microphone, for trying it with her own voice.
let recording: { stop: () => Promise<Float32Array> } | null = null;

async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  const context = new AudioContext();
  const source = context.createMediaStreamSource(stream);
  // ScriptProcessor is old but works in every browser, which is what the lab is checking.
  const processor = context.createScriptProcessor(4096, 1, 1);
  const chunks: Float32Array[] = [];
  processor.onaudioprocess = (event) => chunks.push(event.inputBuffer.getChannelData(0).slice());
  source.connect(processor);
  processor.connect(context.destination);
  recording = {
    stop: async () => {
      processor.disconnect();
      source.disconnect();
      stream.getTracks().forEach((track) => track.stop());
      const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
      const buffer = context.createBuffer(1, total, context.sampleRate);
      let at = 0;
      for (const chunk of chunks) {
        buffer.copyToChannel(chunk, 0, at);
        at += chunk.length;
      }
      await context.close();
      return to16kMono(buffer);
    },
  };
}

// ---------------------------------------------------------------------------
// The worker, and how long the page's own work was held up while it ran.

function newWorker(): Worker {
  return new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
}

function ask<T>(worker: Worker, message: object, transfer: Transferable[] = []): Promise<T> {
  return new Promise((resolve, reject) => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data.type === 'progress') return;
      worker.removeEventListener('message', onMessage);
      if (data.type === 'error') reject(new Error(data.message));
      else resolve(data as T);
    };
    worker.addEventListener('message', onMessage);
    worker.postMessage(message, transfer);
  });
}

/** Runs `work`, measuring the longest the page went without a timer tick (lag a person would feel). */
async function withLagMeter<T>(work: () => Promise<T>): Promise<{ result: T; lagMs: number }> {
  let last = performance.now();
  let worst = 0;
  const timer = setInterval(() => {
    const now = performance.now();
    worst = Math.max(worst, now - last - 20);
    last = now;
  }, 20);
  try {
    const result = await work();
    return { result, lagMs: Math.max(0, Math.round(worst)) };
  } finally {
    clearInterval(timer);
  }
}

// ---------------------------------------------------------------------------
// How well it heard: the share of words right (1 - word error rate).

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => ({ eleven: '11' })[word] ?? word);

function wordAccuracy(expected: string, heard: string): number {
  const a = wordsOf(expected);
  const b = wordsOf(heard);
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const kept = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = kept;
    }
  }
  return Math.max(0, 1 - row[b.length] / Math.max(1, a.length));
}

// ---------------------------------------------------------------------------

interface SampleResult {
  sample: string;
  seconds: number;
  heard: string;
  firstMs: number;
  warmMs: number;
  timesRealTime: number;
  accuracy: number;
  lagMs: number;
}

interface SetupResult {
  setup: string;
  ok: boolean;
  error?: string;
  loadMs?: number;
  downloadMB?: number;
  threads?: number | null;
  samples?: SampleResult[];
}

async function runSetup(setup: Setup, audio: Map<string, Float32Array>): Promise<SetupResult> {
  const worker = newWorker();
  try {
    log(`${setup.label}: loading…`);
    const loaded = await ask<{ ms: number; bytes: number; threads: number | null }>(worker, {
      type: 'load',
      model: setup.model,
      device: setup.device,
      dtype: setup.dtype,
      // ?threads=1 in the address, to compare one thread with several.
      threads: Number(new URLSearchParams(location.search).get('threads')) || undefined,
    });
    log(`  loaded in ${(loaded.ms / 1000).toFixed(1)} s`);
    const samples: SampleResult[] = [];
    for (const sample of SAMPLES) {
      const pcm = audio.get(sample.id)!;
      const first = await withLagMeter(() => ask<{ text: string; ms: number }>(worker, { type: 'transcribe', audio: pcm.slice() }));
      const warm = await withLagMeter(() => ask<{ text: string; ms: number }>(worker, { type: 'transcribe', audio: pcm.slice() }));
      const seconds = pcm.length / 16000;
      const result: SampleResult = {
        sample: sample.id,
        seconds: Math.round(seconds * 10) / 10,
        heard: warm.result.text,
        firstMs: Math.round(first.result.ms),
        warmMs: Math.round(warm.result.ms),
        timesRealTime: Math.round((seconds * 1000) / warm.result.ms * 10) / 10,
        accuracy: Math.round(wordAccuracy(sample.expected, warm.result.text) * 100),
        lagMs: Math.max(first.lagMs, warm.lagMs),
      };
      samples.push(result);
      log(`  ${sample.id} (${result.seconds}s): ${result.warmMs} ms, ${result.accuracy}% words right, page lag ${result.lagMs} ms — "${result.heard}"`);
    }
    return {
      setup: setup.id,
      ok: true,
      loadMs: Math.round(loaded.ms),
      downloadMB: Math.round(loaded.bytes / 1e5) / 10,
      threads: loaded.threads,
      samples,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`  failed: ${message}`);
    return { setup: setup.id, ok: false, error: message };
  } finally {
    // Frees the model's memory.
    worker.terminate();
  }
}

async function about() {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  let webgpu = false;
  try {
    webgpu = !!(gpu && (await gpu.requestAdapter()));
  } catch {
    webgpu = false;
  }
  return {
    userAgent: navigator.userAgent,
    cores: navigator.hardwareConcurrency ?? null,
    memoryGB: (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null,
    webgpu,
    // Needed for more than one processor thread.
    crossOriginIsolated: self.crossOriginIsolated,
    builtInSpeech: 'SpeechRecognition' in window || 'webkitSpeechRecognition' in window,
  };
}

async function runAll(only?: string[]) {
  $('results').textContent = '';
  $('log').textContent = '';
  const browser = await about();
  log(JSON.stringify(browser));
  const audio = new Map<string, Float32Array>();
  for (const sample of SAMPLES) audio.set(sample.id, await loadSample(sample.id));
  const results: SetupResult[] = [];
  for (const setup of SETUPS) {
    if (only && !only.includes(setup.id)) continue;
    if (setup.device === 'webgpu' && !browser.webgpu) {
      results.push({ setup: setup.id, ok: false, error: 'no WebGPU in this browser' });
      log(`${setup.label}: skipped, no WebGPU`);
      continue;
    }
    results.push(await runSetup(setup, audio));
  }
  const report = { browser, results };
  $('results').textContent = JSON.stringify(report, null, 2);
  (window as unknown as { labReport: unknown }).labReport = report;
  return report;
}

// Tries one sentence in her own voice with the smallest model.
let liveWorker: Worker | null = null;
async function recordToggle(button: HTMLButtonElement) {
  if (!recording) {
    if (!liveWorker) {
      liveWorker = newWorker();
      log('Loading Tiny for your voice…');
      const setup = SETUPS[0];
      await ask(liveWorker, { type: 'load', model: setup.model, device: setup.device, dtype: setup.dtype });
      log('Ready. Talk, then press Stop.');
    }
    await startRecording();
    button.textContent = 'Stop';
    return;
  }
  const pcm = await recording.stop();
  recording = null;
  button.textContent = 'Record my voice';
  const { result, lagMs } = await withLagMeter(() => ask<{ text: string; ms: number }>(liveWorker!, { type: 'transcribe', audio: pcm }));
  log(`You (${(pcm.length / 16000).toFixed(1)}s): "${result.text}" in ${Math.round(result.ms)} ms, page lag ${lagMs} ms`);
}

$('run').addEventListener('click', () => void runAll());
$('record').addEventListener('click', (event) => void recordToggle(event.currentTarget as HTMLButtonElement));
// For automated runs in each browser: window.runLab(['tiny-cpu']).
(window as unknown as { runLab: typeof runAll }).runLab = runAll;
