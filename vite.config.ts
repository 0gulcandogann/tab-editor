import pkg from './package.json' with { type: 'json' }
import { defineConfig } from 'vitest/config'

export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  test: {
    environment: 'node',
    globals: true,
    css: true,
    include: ['tests/**/*.test.{ts,mjs}'],
    // the video tests work through whole videos; a busy machine needs more than the usual 5 seconds
    testTimeout: 20_000,
  },
})
