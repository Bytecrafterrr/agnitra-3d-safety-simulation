import { resolve } from 'node:path';
import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    outDir: 'portable',
    emptyOutDir: true,
    copyPublicDir: false,
    lib: {
      entry: resolve(process.cwd(), 'src/main.js'),
      name: 'AgnitraApp',
      formats: ['iife'],
      fileName: 'agnitra',
    },
    rollupOptions: {
      output: {
        assetFileNames: 'agnitra.[ext]',
      },
    },
  },
});
