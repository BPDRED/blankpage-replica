import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

// `--mode app` builds for the Android and desktop apps: relative paths, no service worker.
// BASE lets the web build run at a sub-path (GitHub Pages preview) or at the root (Cloudflare Pages).
export default defineConfig(({ mode }) => ({
  base: mode === 'app' ? './' : (process.env.BASE ?? '/'),
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: 'auto',
      // The native apps bundle the files themselves; the service worker is for the web app.
      disable: mode === 'app' || process.env.NO_PWA === '1',
      manifest: {
        name: 'Page',
        short_name: 'Page',
        description: 'A blank page for your thoughts. Works offline and syncs.',
        theme_color: '#f9f9f9',
        background_color: '#f9f9f9',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
        shortcuts: [{ name: 'New page', url: '?new=1' }],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        navigateFallback: 'index.html',
        navigateFallbackDenylist: [/^\/api\//, /^\/s\//, /^\/@/],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  define: { __APP_VERSION__: JSON.stringify(process.env.npm_package_version ?? '0.1.0') },
  build: { target: 'es2022', sourcemap: false, chunkSizeWarningLimit: 1500 },
  test: { environment: 'jsdom', setupFiles: ['test/setup.ts'] },
}) as never);
