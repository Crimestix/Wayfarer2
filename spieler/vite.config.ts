import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Spieler-App: wird in den Ordner des Dienstes gebaut, der sie ausliefert. Beim Entwickeln leitet Vite „/api“ an den
// lokal laufenden Dienst weiter (npm run dev im Ordner dienst).
export default defineConfig({
  root: 'spieler', // aus dem Projektordner gestartet (npm run spieler:build)
  plugins: [react()],
  clearScreen: false,
  server: { port: 5430, strictPort: true, host: true, proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
  build: { target: 'es2022', outDir: '../dienst/public', emptyOutDir: true },
});
