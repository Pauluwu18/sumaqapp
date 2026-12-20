import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

// Identificador de cada publicación: la app lo compara con /version.json para avisar que hay una versión nueva
const BUILD_ID = Date.now().toString(36);

const versionJson = () => ({
  name: 'sumaq-version-json',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) });
  }
});

// https://vite.dev/config/
export default defineConfig({
  base: './',
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID)
  },
  plugins: [
    react(),
    tailwindcss(),
    versionJson()
  ],
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        operario: resolve(__dirname, 'operario/index.html')
      }
    }
  },
  server: {
    port: 3000,
    host: true
  }
});
