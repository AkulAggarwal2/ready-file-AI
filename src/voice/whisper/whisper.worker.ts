// Runs Whisper in a background worker, so the page never freezes while it
// works. The model and the WebAssembly runtime come from this site only
// (WHISPER_BASE): Transformers.js would otherwise fetch them from Hugging Face
// and a CDN. What she says stays in this worker's memory and is never sent anywhere.
import { env, pipeline } from '@huggingface/transformers';

type Transcriber = (
  audio: Float32Array,
  options?: { max_new_tokens?: number },
) => Promise<{ text: string } | { text: string }[]>;

let transcriber: Transcriber | null = null;

export type WorkerRequest =
  | { type: 'load'; base: string; model: string }
  | { type: 'transcribe'; id: number; audio: Float32Array };

export type WorkerReply =
  | { type: 'loaded'; testMs: number }
  | { type: 'failed'; reason: string }
  | { type: 'text'; id: number; text: string }
  | { type: 'error'; id: number; reason: string };

const reply = (message: WorkerReply) => (self as unknown as Worker).postMessage(message);

function textOf(output: { text: string } | { text: string }[]): string {
  return (Array.isArray(output) ? output.map((part) => part.text).join(' ') : output.text).trim();
}

async function load(base: string, model: string) {
  env.allowRemoteModels = false;
  env.allowLocalModels = true;
  // A path on this site: Transformers.js doesn't find models at a full address.
  env.localModelPath = new URL('models/', base).pathname;
  // The browser's normal cache keeps the files; nothing else is stored.
  env.useBrowserCache = false;
  env.useWasmCache = false;
  if (env.backends.onnx.wasm) {
    env.backends.onnx.wasm.wasmPaths = {
      mjs: `${base}ort/ort-wasm-simd-threaded.mjs`,
      wasm: `${base}ort/ort-wasm-simd-threaded.wasm`,
    };
  }
  const pipe = await pipeline('automatic-speech-recognition', model, {
    device: 'wasm',
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' },
  });
  transcriber = pipe as unknown as Transcriber;

  // How fast this computer is: a second and a half of quiet hiss, timed.
  const test = new Float32Array(24000).map(() => (Math.random() - 0.5) * 0.002);
  const started = performance.now();
  await transcriber(test, { max_new_tokens: 16 });
  return performance.now() - started;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const message = event.data;
  if (message.type === 'load') {
    try {
      reply({ type: 'loaded', testMs: await load(message.base, message.model) });
    } catch (error) {
      reply({ type: 'failed', reason: error instanceof Error ? error.message : String(error) });
    }
    return;
  }
  if (message.type === 'transcribe') {
    try {
      if (!transcriber) throw new Error('not loaded');
      reply({ type: 'text', id: message.id, text: textOf(await transcriber(message.audio)) });
    } catch (error) {
      reply({ type: 'error', id: message.id, reason: error instanceof Error ? error.message : String(error) });
    }
  }
};
