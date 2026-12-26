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
  build: { target: 'es2022' },
  worker: { format: 'es' },
})
