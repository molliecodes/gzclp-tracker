import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

/**
 * GitHub Pages serves a project site from a subpath, so every asset URL and
 * the service worker's scope have to be prefixed. Overridable so a different
 * host (or a local `vite preview`) can serve from the root.
 */
const base = process.env.APP_BASE ?? '/gzclp-tracker/'

export default defineConfig({
  base,
  plugins: [
    react(),
    VitePWA({
      /**
       * `prompt`, deliberately not `autoUpdate`.
       *
       * autoUpdate takes control and reloads the page as soon as a new build
       * is found. In a gym app that means a deploy can swap the app out
       * between two sets and lose the in-progress workout. With `prompt` the
       * new worker waits, and the UI asks — and `UpdatePrompt` suppresses the
       * ask entirely while a workout is running.
       */
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon-180.png', 'fonts/*.woff2'],
      manifest: {
        name: 'GZCLP Tracker',
        short_name: 'GZCLP',
        description: 'A GZCLP workout tracker that works offline at the gym.',
        // Resolved against `base`, so these stay correct on a subpath host.
        start_url: '.',
        scope: '.',
        display: 'standalone',
        orientation: 'portrait',
        // Matches the light-mode --bg so the splash doesn't flash white.
        background_color: '#fff4ea',
        theme_color: '#fff4ea',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          {
            // `maskable` lets Android crop to its own shape without clipping
            // Clawd's legs; the source has padding built in for that.
            src: 'icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // Single-page app: any navigation inside scope resolves to index.html
        // from the cache, so a cold offline launch works.
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
      },
      devOptions: {
        // Off in dev: a service worker caching an HMR build is only ever
        // confusing. Verify the PWA against `vite preview` or the deploy.
        enabled: false,
      },
    }),
  ],
  server: {
    // Explicitly 0.0.0.0 rather than `host: true`, which bound IPv6-only here
    // and made the printed LAN URL time out from an iPhone while localhost
    // worked fine. Testing on a real phone is the whole point of phase 2.
    host: '0.0.0.0',
    port: 5173,
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
  },
})
