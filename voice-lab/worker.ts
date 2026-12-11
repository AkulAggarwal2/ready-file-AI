// Runs Whisper (speech to text) in a background worker, so the page never
// freezes while it works. Everything is loaded from this site: the models
// from /models and the WebAssembly runtime from /ort. Nothing is sent anywhere.
import { env, pipeline } from '@huggingface/transformers';

env.allowRemoteModels = false;
env.allowLocalModels = true;
env.localModelPath = '/whisper/models/';
// The lab measures a first download each time, so nothing is cached.
env.useBrowserCache = false;
env.useWasmCache = false;
// By default the runtime comes from a CDN (jsDelivr). It must come from this
// site. A full address, so the dev server doesn't treat it as a module import.
// The graphics card needs the "asyncify" build. The processor uses the plain
// build, which Firefox runs much faster.
function useRuntime(device: string) {
  const runtime = `${self.location.origin}/whisper/ort/ort-wasm-simd-threaded${device === 'webgpu' ? '.asyncify' : ''}`;
  if (env.backends.onnx.wasm) env.backends.onnx.wasm.wasmPaths = { mjs: `${runtime}.mjs`, wasm: `${runtime}.wasm` };
}

type Transcriber = (audio: Float32Array) => Promise<{ text: string } | { text: string }[]>;
let transcribe: Transcriber | null = null;

self.onmessage = async (event: MessageEvent) => {
  const message = event.data;
  try {
    if (message.type === 'load') {
      useRuntime(message.device);
      if (message.threads && env.backends.onnx.wasm) env.backends.onnx.wasm.numThreads = message.threads;
      const started = performance.now();
      let bytes = 0;
      const pipe = await pipeline('automatic-speech-recognition', message.model, {
        device: message.device,
        dtype: message.dtype,
        progress_callback: (progress: { status: string; total?: number; file?: string }) => {
          if (progress.status === 'done' && progress.total) bytes += progress.total;
          if (progress.status === 'progress' || progress.status === 'done') {
            postMessage({ type: 'progress', file: progress.file, status: progress.status });
          }
        },
      });
      transcribe = pipe as unknown as Transcriber;
      postMessage({
        type: 'loaded',
        ms: performance.now() - started,
        bytes,
        threads: env.backends.onnx.wasm?.numThreads ?? null,
      });
    }
    if (message.type === 'transcribe') {
      if (!transcribe) throw new Error('not loaded');
      const started = performance.now();
      const output = await transcribe(message.audio);
      const text = Array.isArray(output) ? output.map((part) => part.text).join(' ') : output.text;
      postMessage({ type: 'text', text: text.trim(), ms: performance.now() - started });
    }
  } catch (error) {
    postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};
