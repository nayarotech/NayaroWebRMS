import { resolve } from 'node:path';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Production Content-Security-Policy, injected at build time so it can name
 * the deployment's API origin. Scripts load only from this origin, so an
 * injected <script> cannot run and read the session token from localStorage.
 * Development skips it because Vite's hot reload relies on inline scripts.
 * Hosting should also send this policy as an HTTP header.
 *
 * Online ordering adds two outside services: OpenStreetMap map tiles (images)
 * and address search (Photon, with OpenStreetMap Nominatim as fallback).
 */
function contentSecurityPolicy(apiUrl: string): Plugin {
  const api = apiUrl.startsWith('/') ? null : new URL(apiUrl);
  const socket = api ? `${api.protocol === 'https:' ? 'wss:' : 'ws:'}//${api.host}` : null;
  const policy = [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://tile.openstreetmap.org",
    "font-src 'self' data:",
    `connect-src 'self' https://photon.komoot.io https://nominatim.openstreetmap.org${api ? ` ${api.origin} ${socket}` : ''}`,
    "object-src 'none'",
    'frame-src https://www.youtube-nocookie.com',
    "frame-ancestors 'none'",
    "base-uri 'none'",
    "form-action 'self'",
  ].join('; ');
  return {
    name: 'nayaro-csp',
    apply: 'build',
    transformIndexHtml: (html) =>
      html.replace(
        '<meta charset="UTF-8" />',
        `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
      ),
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, resolve(__dirname, '../..'), 'VITE_');
  const apiUrl = process.env['VITE_API_URL'] ?? env['VITE_API_URL'] ?? '/api';
  return {
    envDir: resolve(__dirname, '../..'),
    plugins: [react(), tailwindcss(), contentSecurityPolicy(apiUrl)],
    resolve: {
      alias: {
        '@': resolve(__dirname, 'src'),
        '@nayaro/shared': resolve(__dirname, '../../packages/shared/src'),
      },
    },
    server: {
      port: 5180,
      strictPort: true,
      proxy: {
        '/api': {
          target: process.env['DEV_API_URL'] ?? 'http://localhost:4000',
          ws: true,
          rewrite: (path) => path.replace(/^\/api(?=\/|$)/, ''),
        },
      },
    },
    preview: { port: 5180 },
  };
});
