import { defineConfig, type Plugin } from 'vitest/config';
import { loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { copyFileSync, createReadStream, existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

// Section 8: no analytics, trackers, external fonts, or CDN calls. In production
// builds, a Content Security Policy makes the browser refuse any request to
// another site. It is left out in development because the dev server needs
// its own live-reload connection.
// Desk (desk.html) and the About page (about.html) self-host their fonts, so
// only their policies allow fonts from this site. ReadyFile's policy still
// blocks fonts entirely. data: covers the one font file small enough that Vite
// inlines it into the CSS; it is still part of the page, not another site.
// With Whisper (voice typing in Firefox and Safari), ReadyFile may also load
// its model from this site (connect-src 'self') and run WebAssembly
// ('wasm-unsafe-eval'). Nothing from another site, ever.
const contentSecurityPolicy = (whisper: boolean): Plugin => ({
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml(html, ctx) {
    const isDesk = ctx.path.endsWith('desk.html');
    const allowsFonts = isDesk || ctx.path.endsWith('about.html');
    const withWhisper = whisper && !allowsFonts;
    const policy = [
      "default-src 'self'",
      withWhisper ? "script-src 'self' 'wasm-unsafe-eval'" : "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      withWhisper ? "connect-src 'self'" : "connect-src 'none'",
      allowsFonts ? "font-src 'self' data:" : "font-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      "object-src 'none'",
    ].join('; ');
    return html.replace(
      '<meta charset="UTF-8" />',
      `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
    );
  },
});

// The Whisper files a build with Whisper serves at /whisper/: the smallest
// English model and the WebAssembly runtime, from whisper-files/ (fetched once
// with `node scripts/fetch-voice-models.mjs`, not in git).
const WHISPER_FILES = [
  ...[
    'config.json',
    'generation_config.json',
    'preprocessor_config.json',
    'tokenizer.json',
    'tokenizer_config.json',
    'special_tokens_map.json',
    'added_tokens.json',
    'normalizer.json',
    'vocab.json',
    'merges.txt',
    'onnx/encoder_model_quantized.onnx',
    'onnx/decoder_model_merged_quantized.onnx',
  ].map((file) => `models/onnx-community/whisper-tiny.en/${file}`),
  'ort/ort-wasm-simd-threaded.mjs',
  'ort/ort-wasm-simd-threaded.wasm',
];

const copyWhisper: Plugin = {
  name: 'copy-whisper',
  apply: 'build',
  closeBundle() {
    const from = resolve(import.meta.dirname, 'whisper-files');
    const to = resolve(import.meta.dirname, 'dist/whisper');
    const missing = WHISPER_FILES.filter((file) => !existsSync(resolve(from, file)));
    if (missing.length > 0) {
      throw new Error(`Whisper files are missing (${missing[0]}…). Run: node scripts/fetch-voice-models.mjs`);
    }
    for (const file of WHISPER_FILES) {
      mkdirSync(dirname(resolve(to, file)), { recursive: true });
      copyFileSync(resolve(from, file), resolve(to, file));
    }
  },
};

// Voice lab (voice-lab.html, development only). Its models, runtime, and
// sample recordings are in voice-lab/files, not public/, so they are never
// copied into the production build; the dev server serves them here. Whisper
// can use more than one processor thread only when the page is cross-origin
// isolated, so the lab gets those headers.
const LAB_FILES: [string, string][] = [
  ['/whisper/', 'whisper-files/'],
  ['/voice-lab/samples/', 'voice-lab/files/samples/'],
];
const LAB_TYPES: Record<string, string> = { mjs: 'text/javascript', wasm: 'application/wasm', json: 'application/json', wav: 'audio/wav' };

const voiceLab: Plugin = {
  name: 'voice-lab',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = req.url?.split('?')[0] ?? '';
      if (url.startsWith('/voice-lab') || url.startsWith('/whisper/') || req.headers['sec-fetch-dest'] === 'worker') {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      }
      const match = LAB_FILES.find(([prefix]) => url.startsWith(prefix));
      if (!match) return next();
      const file = resolve(import.meta.dirname, match[1], decodeURIComponent(url.slice(match[0].length)));
      if (!file.startsWith(resolve(import.meta.dirname, match[1])) || !existsSync(file) || !statSync(file).isFile()) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader('Content-Type', LAB_TYPES[file.split('.').pop() ?? ''] ?? 'application/octet-stream');
      createReadStream(file).pipe(res);
    });
  },
};

// vercel.json sends "/" to the About page in production; the dev server needs
// the same rule so local runs also open on the landing page first.
const landingFirst: Plugin = {
  name: 'landing-first',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      if (req.url === '/' || req.url?.startsWith('/?')) req.url = '/about.html' + req.url.slice(1);
      next();
    });
  },
};

export default defineConfig(({ command, mode }) => {
  const env = loadEnv(mode, import.meta.dirname, 'VITE_');
  // Whisper is on in development and demo builds, or when asked for
  // (VITE_ENABLE_WHISPER=true). Otherwise the build has none of it: no code,
  // no model, no runtime (src/voice/whisper/disabled.ts stands in).
  const whisper = command === 'serve' || env.VITE_DEMO_MODE === 'true' || env.VITE_ENABLE_WHISPER === 'true';
  return {
    plugins: [react(), contentSecurityPolicy(whisper), voiceLab, landingFirst, ...(command === 'build' && whisper ? [copyWhisper] : [])],
    resolve: {
      alias: whisper
        ? []
        : [{ find: /^\.\/whisper\/engine$/, replacement: resolve(import.meta.dirname, 'src/voice/whisper/disabled.ts') }],
    },
    worker: { format: 'es' as const },
    build: {
      rollupOptions: {
        input: {
          main: resolve(import.meta.dirname, 'index.html'),
          desk: resolve(import.meta.dirname, 'desk.html'),
          about: resolve(import.meta.dirname, 'about.html'),
        },
      },
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./tests/setup.ts'],
    },
  };
});
