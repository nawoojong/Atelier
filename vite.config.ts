import { defineConfig } from 'vitest/config'
import { loadEnv } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_')

  return {
    base: env.VITE_BASE_PATH ?? '/',
    plugins: [react()],
    worker: {
      format: 'es',
    },
    test: {
      environment: 'jsdom',
      setupFiles: ['./tests/setup.ts'],
      globals: true,
      server: {
        deps: {
          external: ['@techstark/opencv-js'],
        },
      },
    },
  }
})
