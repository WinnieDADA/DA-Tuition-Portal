import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      includeAssets: ['favicon.svg', 'da-monogram.png', 'da-logo-full.png'],
      manifest: {
        name: 'DA Tuition Portal',
        short_name: 'DA Tuition',
        description: 'Student and tutor portal for DA Tuition',
        theme_color: '#3A356D',
        background_color: '#FBFAFF',
        display: 'standalone',
        scope: '/',
        start_url: '/',
        icons: [
          {
            src: 'pwa-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
          {
            src: 'pwa-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any maskable',
          },
        ],
      },
      injectManifest: {
        globPatterns: ['**/*.{js,css,html,ico,png,svg,woff,woff2,ttf,eot}'],
        globIgnores: ['da-monogram.png.png'],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
      },
    }),
  ],
  test: {
    environment: 'jsdom',
    globals: true,
    include: ['src/**/*.test.{js,jsx,ts,tsx}'],
  },
  // Ensure Vite resolves KaTeX font files as static assets so they are
  // copied to dist/assets and their URLs are rewritten correctly in CSS.
  // Without this, woff/ttf fallback fonts in katex.min.css can fail with
  // ERR_CONNECTION_REFUSED in some dev-server configurations.
  assetsInclude: ['**/*.woff', '**/*.woff2', '**/*.ttf', '**/*.eot'],
  build: {
    // Isolate katex + react-katex in their own chunk so Rolldown/Oxc does not
    // mangle KaTeX's internal function-registry during tree-shaking.
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('katex')) return 'vendor-katex';
        },
      },
    },
  },
})
