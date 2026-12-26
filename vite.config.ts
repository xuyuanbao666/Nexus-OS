import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    watch: { ignored: ['**/src-tauri/**', '**/test-results/**'] },
  },
  optimizeDeps: {
    include: ['quickjs-emscripten-core', '@jitl/quickjs-singlefile-browser-release-sync'],
  },
  test: { include: ['tests/**/*.test.ts'] },
  build: {
    target: 'es2022',
    rollupOptions: {
      output: {
        manualChunks: {
          react: ['react', 'react-dom/client', 'zustand'],
          markdown: ['react-markdown'],
          schema: ['zod'],
        },
      },
    },
  },
  preview: {
    headers: {
      'Content-Security-Policy':
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; worker-src 'self'; object-src 'none'; base-uri 'none'",
      'Referrer-Policy': 'no-referrer',
    },
  },
  worker: { format: 'es' },
})
