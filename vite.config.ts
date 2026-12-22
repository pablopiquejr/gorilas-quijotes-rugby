import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

const buildTime = process.env.VITE_BUILD_TIMESTAMP || new Date().toISOString();

export default defineConfig({
  base: './',
  define: {
    __BUILD_TIME__: JSON.stringify(buildTime),
    __REPO__: JSON.stringify(process.env.GITHUB_REPOSITORY || 'pablopiquejr/gorilas-quijotes-rugby'),
    __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0'),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icons/*.png', 'assets/logos/*.png'],
      manifest: {
        name: 'Gorilas Quijotes Rugby',
        short_name: 'GQJ Rugby',
        description: 'Rugby arcade pixel art de la Unión Quijote Gorilas Rugby',
        lang: 'es',
        start_url: './',
        scope: './',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#050505',
        theme_color: '#FF4FA3',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,woff,woff2,json,mp3}'],
        ignoreURLParametersMatching: [/^v$/, /^utm_/],
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.includes('/data/'),
            handler: 'NetworkFirst',
            options: { cacheName: 'gqj-data', networkTimeoutSeconds: 4 },
          },
        ],
      },
    }),
  ],
});
