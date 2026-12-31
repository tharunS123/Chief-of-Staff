import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

// Declared here because @types/node is not a dependency of this project.
declare const process: { env: Record<string, string | undefined> };

// Same variable the watcher reads, so a second watcher can be tested side by side.
const watcherPort = Number.parseInt(process.env.COS_WATCHER_PORT ?? '', 10) || 4174;

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${watcherPort}`,
        changeOrigin: false,
        ws: false,
      },
    },
  },
  build: {
    outDir: 'dist',
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
    rollupOptions: {
      output: {
        manualChunks: {
          three: ['three'],
          r3f: ['@react-three/fiber', '@react-three/drei'],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./src/__tests__/setup.ts'],
    include: ['src/__tests__/**/*.test.{ts,tsx}'],
    css: false,
  },
});
