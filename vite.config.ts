import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: {
    watch: {
      // The Python AI service has its own venv with tens of thousands of files
      // (PyTorch); watching them makes the dev server crawl.
      ignored: ['**/ai-service/**', '**/.venv/**'],
    },
  },
  test: {
    include: ['src/**/*.test.ts'],
  },
})
