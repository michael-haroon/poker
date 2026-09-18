import { defineConfig } from 'vitest/config'
// path via import.meta.dirname

export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
    testTimeout: 30_000,
  },
  resolve: {
    alias: { '@': new URL('./src', import.meta.url).pathname },
  },
})
