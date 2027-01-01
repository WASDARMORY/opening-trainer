import { copyFileSync, mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { defineConfig } from 'vitest/config'

const root = dirname(fileURLToPath(import.meta.url))

/** The engine is served as static files, so copy it out of node_modules. */
function copyEngine() {
  return {
    name: 'copy-stockfish',
    buildStart() {
      const from = resolve(root, 'node_modules/stockfish')
      const to = resolve(root, 'public/engine')
      mkdirSync(to, { recursive: true })
      for (const f of ['stockfish-19-lite-single.js', 'stockfish-19-lite-single.wasm']) {
        copyFileSync(resolve(from, 'bin', f), resolve(to, f))
      }
      copyFileSync(resolve(from, 'Copying.txt'), resolve(to, 'COPYING.txt'))
    },
  }
}

/**
 * Builds the Home Screen icon into the page. iPhones show a plain letter when they
 * fail to fetch it while adding the app, and this leaves nothing to fetch.
 */
function inlineHomeIcon() {
  return {
    name: 'inline-home-icon',
    transformIndexHtml: {
      order: 'post' as const,
      handler(html: string) {
        const icon = readFileSync(resolve(root, 'public/apple-touch-icon.png')).toString('base64')
        const out = html.replace(/href="[^"]*apple-touch-icon\.png"/, `href="data:image/png;base64,${icon}"`)
        if (out === html) throw new Error('No Home Screen icon in index.html')
        return out
      },
    },
  }
}

export default defineConfig({
  base: './',
  define: {
    // Shown in Settings, to tell which version a phone is running. GitHub sets GITHUB_SHA.
    __VERSION__: JSON.stringify(
      `${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC${process.env.GITHUB_SHA ? ` (${process.env.GITHUB_SHA.slice(0, 7)})` : ''}`,
    ),
  },
  plugins: [
    copyEngine(),
    inlineHomeIcon(),
    react(),
    // Makes the site installable and keeps it working offline, engine included.
    VitePWA({
      registerType: 'autoUpdate',
      // src/services/updates.ts registers it, and looks for new versions.
      injectRegister: false,
      workbox: {
        // Without these a new version waits until every copy of the app is closed.
        skipWaiting: true,
        clientsClaim: true,
        globPatterns: ['**/*.{html,js,css,wasm,png}'],
        maximumFileSizeToCacheInBytes: 4 * 1024 * 1024,
      },
      manifest: {
        name: 'Opening Trainer',
        short_name: 'Openings',
        description: 'Drill the opening mistakes from your own chess games.',
        start_url: './',
        scope: './',
        display: 'standalone',
        background_color: '#eef1f4',
        theme_color: '#1f5fae',
        icons: [
          { src: 'apple-touch-icon.png', sizes: '180x180', type: 'image/png', purpose: 'any' },
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  test: { include: ['test/**/*.test.ts'], testTimeout: 120_000 },
})
