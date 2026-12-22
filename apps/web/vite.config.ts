import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Static-hosting friendly: relative base + hash routing in the app, so the
// build can be dropped on any static host / nginx without rewrites.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: 'dist', sourcemap: false, chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: { react: ['react', 'react-dom'], viem: ['viem'] } } },
  },
});
