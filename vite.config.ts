import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: { port: 8000, strictPort: true },
  preview: { port: 8000, strictPort: true },
  // results.json (graded outputs) is one lazy chunk of about 1.8 MB raw, 140 kB gzipped.
  build: { chunkSizeWarningLimit: 1900 },
});
