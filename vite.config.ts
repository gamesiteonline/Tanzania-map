import { existsSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';

const PROJECT_DIR = fileURLToPath(new URL('.', import.meta.url));

// Exposes the PMTiles packs that are physically present in public/tiles so the
// app can serve them from the local dev server (fast, Range-capable) instead
// of streaming them from R2 over the network. Packs not present locally keep
// falling back to the remote bucket.
function localTilesPlugin(): Plugin {
  const virtualId = 'virtual:local-tiles';
  const resolvedId = '\0' + virtualId;
  return {
    name: 'local-tiles',
    resolveId(id) {
      if (id === virtualId) return resolvedId;
    },
    load(id) {
      if (id !== resolvedId) return;
      const dir = `${PROJECT_DIR}public/tiles`;
      const files = existsSync(dir)
        ? readdirSync(dir).filter((f) => f.endsWith('.pmtiles'))
        : [];
      return `export default ${JSON.stringify(files)};`;
    },
  };
}

export default defineConfig({
  plugins: [localTilesPlugin()],
  server: {
    host: '0.0.0.0',
    port: 5173,
    allowedHosts: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 4173,
    allowedHosts: true,
  },
});
