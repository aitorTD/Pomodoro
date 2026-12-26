import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getRequestListener } from '@hono/node-server';
import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { createApp } from './server/app.ts';
import { openLocal } from './server/db.ts';

/** En desarrollo la API vive dentro del propio Vite: un solo comando, un solo puerto. */
function api(): Plugin {
  return {
    name: 'pomontana-api',
    apply: 'serve',
    async configureServer(server) {
      const app = createApp({ db: await openLocal(resolve('data', 'desarrollo.db')) });
      const listener = getRequestListener(app.fetch, { overrideGlobalObjects: false });
      server.middlewares.use((req, res, next) => {
        if (req.url?.startsWith('/api/')) void listener(req, res);
        else next();
      });
    },
  };
}

/** Escribe en el service worker la lista de archivos que hay que guardar para ir sin conexión. */
function offline(): Plugin {
  return {
    name: 'pomontana-offline',
    apply: 'build',
    generateBundle(_, bundle) {
      // Solo los alfabetos que usa la app; el resto los pide el navegador si hacen falta.
      const files = Object.keys(bundle).filter((f) => !/\.map$/.test(f) && !(f.endsWith('.woff2') && !/-latin-wght/.test(f)));
      const source = readFileSync(resolve('src/sw.js'), 'utf8').replace('__FILES__', JSON.stringify(files.map((f) => `./${f}`)));
      this.emitFile({ type: 'asset', fileName: 'sw.js', source });
    },
  };
}

export default defineConfig(({ command }) => ({
  base: './',
  define: {
    // El panel de pruebas va con `npm run dev` y con `npm run build:pruebas`, nunca en la versión publicada.
    __PRUEBAS__: JSON.stringify(command === 'serve' || process.env.VITE_PRUEBAS === '1'),
  },
  plugins: [api(), offline()],
  build: { target: 'es2022', chunkSizeWarningLimit: 900 },
}));
