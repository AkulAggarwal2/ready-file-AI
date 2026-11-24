import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { createReadStream, existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

// Section 8: no analytics, trackers, external fonts, or CDN calls. In production
// builds, a Content Security Policy makes the browser refuse any request to
// another site. It is left out in development because the dev server needs
// its own live-reload connection.
// Desk (desk.html) self-hosts its fonts, so only its policy allows fonts from
// this site. ReadyFile's policy still blocks fonts entirely.
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml(html, ctx) {
    const isDesk = ctx.path.endsWith('desk.html');
    const policy = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "connect-src 'none'",
      isDesk ? "font-src 'self'" : "font-src 'none'",
      "form-action 'none'",
      "base-uri 'none'",
      "object-src 'none'",
    ].join('; ');
    return html.replace(
      '<meta charset="UTF-8" />',
      `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
    );
  },
};

// Voice lab (voice-lab.html, development only). Its models, runtime, and
// sample recordings are in voice-lab/files, not public/, so they are never
// copied into the production build; the dev server serves them here. Whisper
// can use more than one processor thread only when the page is cross-origin
// isolated, so the lab gets those headers.
const LAB_FILES: [string, string][] = [
  ['/models/', 'voice-lab/files/models/'],
  ['/ort/', 'voice-lab/files/ort/'],
  ['/voice-lab/samples/', 'voice-lab/files/samples/'],
];
const LAB_TYPES: Record<string, string> = { mjs: 'text/javascript', wasm: 'application/wasm', json: 'application/json', wav: 'audio/wav' };

const voiceLab: Plugin = {
  name: 'voice-lab',
  apply: 'serve',
  configureServer(server) {
    server.middlewares.use((req, res, next) => {
      const url = req.url?.split('?')[0] ?? '';
      if (url.startsWith('/voice-lab') || url.startsWith('/models/') || url.startsWith('/ort/') || req.headers['sec-fetch-dest'] === 'worker') {
        res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
        res.setHeader('Cross-Origin-Embedder-Policy', 'require-corp');
      }
      const match = LAB_FILES.find(([prefix]) => url.startsWith(prefix));
      if (!match) return next();
      const file = resolve(import.meta.dirname, match[1], decodeURIComponent(url.slice(match[0].length)));
      if (!file.startsWith(resolve(import.meta.dirname, 'voice-lab/files')) || !existsSync(file) || !statSync(file).isFile()) {
        res.statusCode = 404;
        res.end();
        return;
      }
      res.setHeader('Content-Type', LAB_TYPES[file.split('.').pop() ?? ''] ?? 'application/octet-stream');
      createReadStream(file).pipe(res);
    });
  },
};

export default defineConfig({
  plugins: [react(), contentSecurityPolicy, voiceLab],
  build: {
    rollupOptions: {
      input: {
        main: resolve(import.meta.dirname, 'index.html'),
        desk: resolve(import.meta.dirname, 'desk.html'),
      },
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./tests/setup.ts'],
  },
});
