import { defineConfig, type Plugin } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';

// Section 8: no analytics, trackers, external fonts, or CDN calls. In production
// builds, a Content Security Policy makes the browser refuse any request to
// another site. It is left out in development because the dev server needs
// its own live-reload connection.
// Desk (desk.html) and the About page (about.html) self-host their fonts, so
// only their policies allow fonts from this site. ReadyFile's policy still
// blocks fonts entirely. data: covers the one font file small enough that Vite
// inlines it into the CSS; it is still part of the page, not another site.
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml(html, ctx) {
    const allowsFonts = ctx.path.endsWith('desk.html') || ctx.path.endsWith('about.html');
    const policy = [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data:",
      "connect-src 'none'",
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
};

export default defineConfig({
  plugins: [react(), contentSecurityPolicy],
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
});
