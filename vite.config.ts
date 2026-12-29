/// <reference types="vitest/config" />
import { execSync } from 'node:child_process'
import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import pkg from './package.json'

const gitVersion = (args: string): string | null => {
  try {
    return execSync(`git ${args}`, { encoding: 'utf8' }).trim() || null
  } catch {
    return null
  }
}

// Release CI passes VITE_APP_VERSION explicitly; locally fall back to the git
// tag/description so dev builds don't all report package.json's version.
// Under vitest keep package.json — tests must not depend on git state.
const appVersion =
  process.env.VITE_APP_VERSION ||
  (process.env.VITEST ? null : gitVersion('describe --tags --always --dirty')) ||
  pkg.version

export default defineConfig({
  define: {
    'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion),
  },
  plugins: [vue()],
  // ONNX Runtime ships its own wasm loader: pre-bundling breaks the dynamic
  // import of the .mjs glue next to the .wasm, so let Vite serve it as-is.
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  build: {
    rollupOptions: {
      output: {
        // Keep ONNX Runtime in its own chunk. With the WASM proxy enabled on
        // Android, ORT spawns a module worker from its own `import.meta.url`;
        // a shared app bundle would boot the whole app inside that worker.
        manualChunks(id) {
          if (id.includes('/node_modules/') && id.includes('onnxruntime')) return 'ort'
        },
      },
    },
  },
  server: {
    allowedHosts: true,
    host: '0.0.0.0',
    port: 7358,
  },
  test: {
    environment: 'jsdom',
    include: ['src/**/*.test.ts'],
  },
})
