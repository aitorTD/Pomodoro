import { existsSync } from 'node:fs';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { compress } from 'hono/compress';
import { secureHeaders } from 'hono/secure-headers';
import { Hono } from 'hono';
import { createApp } from './app.ts';
import { openLocal } from './db.ts';
import { CSP } from './headers.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dist = resolve(root, 'dist');
const port = Number(process.env.PORT ?? 3000);

if (!existsSync(resolve(dist, 'index.html'))) {
  console.error('Falta la carpeta dist. Ejecuta antes «npm run build».');
  process.exit(1);
}

const db = await openLocal(resolve(process.env.DATA_DIR ?? resolve(root, 'data'), 'pomontana.db'));
const server = new Hono();

server.use(secureHeaders({ contentSecurityPolicy: CSP }));
server.use(compress());
server.route('/', createApp({ db, trustProxy: process.env.TRUST_PROXY === '1' }));

const files = relative(process.cwd(), dist) || '.';
server.use(
  serveStatic({
    root: files,
    onFound: (path, c) => {
      const immutable = /[\\/]assets[\\/]/.test(path);
      c.header('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
    },
  }),
);
server.get('*', serveStatic({ root: files, path: 'index.html' }));

serve({ fetch: server.fetch, port }, (info) => {
  console.log(`Pomontaña en http://localhost:${info.port}`);
});

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    db.close();
    process.exit(0);
  });
}
