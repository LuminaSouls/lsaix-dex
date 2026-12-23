import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static-hosting friendly: relative base + hash routing in the app, so the
// build can be dropped on any static host / nginx without rewrites.
const BUILD_VERSION = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.BUILD_VERSION ?? '20261223-12';

export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900,
    rollupOptions: { output: {
      manualChunks: { react: ['react', 'react-dom'], viem: ['viem'] },
      entryFileNames: `assets/[name]-[hash]-v${BUILD_VERSION}.js`,
      chunkFileNames: `assets/[name]-[hash]-v${BUILD_VERSION}.js`,
      assetFileNames: `assets/[name]-[hash]-v${BUILD_VERSION}[extname]`,
    } },
  },
});
