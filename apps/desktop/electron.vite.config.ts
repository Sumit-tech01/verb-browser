import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  main: {
    plugins: [
      externalizeDepsPlugin({
        exclude: [
          '@verb/shared-types',
          '@verb/security',
          '@verb/intent-engine',
          '@verb/tab-manager',
          '@verb/session-manager',
          '@verb/browser-core',
          '@verb/database',
          '@verb/reader-engine',
          '@verb/model-manager',
          '@verb/ai-runtime',
          '@verb/context-engine',
          '@verb/intelligence',
          '@verb/permission-engine',
          '@verb/agent-tools',
          '@verb/task-verification',
          '@verb/agent-engine',
          '@verb/audio-engine',
          '@verb/speech-recognition',
          '@verb/speech-synthesis',
          '@verb/voice-engine',
        ],
      }),
    ],
    build: {
      rollupOptions: {
        external: ['canvas'],
        input: {
          index: resolve(__dirname, 'src/main/index.ts'),
          'ai-worker': resolve(__dirname, 'src/worker/ai-worker.ts'),
        },
      },
    },
  },
  preload: {
    plugins: [externalizeDepsPlugin({ exclude: ['@verb/shared-types'] })],
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/preload/index.ts'),
      },
    },
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    build: {
      rollupOptions: {
        input: resolve(__dirname, 'src/renderer/index.html'),
      },
    },
    plugins: [react(), tailwindcss()],
  },
});
