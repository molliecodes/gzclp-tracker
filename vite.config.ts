import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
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
