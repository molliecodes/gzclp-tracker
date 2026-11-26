import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // `host: true` so the dev server is reachable from a phone on the same
    // Wi-Fi — that's how this gets tested at the end of phase 2.
    host: true,
    port: 5173,
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
  },
})
