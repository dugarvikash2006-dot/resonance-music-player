import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';
import { GET as handleDiscoverGet } from './api/discover.ts';

function localDiscoverApiPlugin(): Plugin {
  return {
    name: 'local-discover-api',
    configureServer(server) {
      server.middlewares.use('/api/discover', async (req, res, next) => {
        const typedReq = req as { url?: string; method?: string };
        if (typedReq.method && typedReq.method !== 'GET') {
          next();
          return;
        }
        const reqUrl = new URL(typedReq.url ?? '/', 'http://localhost');
        const apiUrl = new URL(`/api/discover${reqUrl.search}`, 'http://localhost');
        const response = await handleDiscoverGet(new Request(apiUrl));
        res.statusCode = response.status;
        response.headers.forEach((value, key) => res.setHeader(key, value));
        res.end(await response.text());
      });
    },
  };
}

export default defineConfig({
  plugins: [
    localDiscoverApiPlugin(),
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      manifest: {
        name: 'Resonance — Adaptive Music Player',
        short_name: 'Resonance',
        description:
          'Offline-first personal music player with Web Audio DSP and adaptive taste engine.',
        theme_color: '#09090b',
        background_color: '#09090b',
        display: 'standalone',
        start_url: '/',
        icons: [
          {
            src: 'pwa-192x192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512x512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
          {
            src: 'icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff2}'],
        navigateFallbackDenylist: [/^\/api\//],
      },
    }),
  ],
});
