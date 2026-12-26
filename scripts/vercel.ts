/**
 * Compila la app y deja en `.vercel/output` lo que Vercel publica: los archivos
 * estáticos y una sola función con la API. Sin base de datos conectada, compila
 * la versión de invitado, que no enseña el inicio de sesión.
 */
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'vite';
import { CSP } from '../server/headers.ts';

const out = resolve('.vercel/output');
const accounts = !!process.env.TURSO_DATABASE_URL;
if (!accounts) process.env.VITE_SIN_CUENTAS = '1';
console.log(accounts ? 'Base de datos conectada: versión con cuentas.' : 'Sin base de datos: versión de invitado.');

rmSync(out, { recursive: true, force: true });
await build();
cpSync(resolve('dist'), resolve(out, 'static'), { recursive: true });

const write = (path: string, data: unknown): void => writeFileSync(resolve(out, path), JSON.stringify(data, null, 2));

if (accounts) {
  const fn = resolve(out, 'functions/api.func');
  mkdirSync(fn, { recursive: true });
  await build({
    configFile: false,
    publicDir: false,
    logLevel: 'warn',
    ssr: { noExternal: true },
    build: {
      ssr: resolve('server/vercel.ts'),
      outDir: fn,
      target: 'node22',
      rollupOptions: { output: { format: 'es', entryFileNames: 'index.mjs', codeSplitting: false } },
    },
  });
  write('functions/api.func/.vc-config.json', {
    runtime: 'nodejs22.x',
    handler: 'index.mjs',
    launcherType: 'Nodejs',
    // Irlanda, junto a la base de datos.
    regions: ['dub1'],
    maxDuration: 15,
  });
}

const csp = Object.entries(CSP)
  .map(([name, values]) => `${name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)} ${values.join(' ')}`)
  .join('; ');

write('config.json', {
  version: 3,
  routes: [
    {
      src: '/.*',
      headers: {
        'content-security-policy': csp,
        'cross-origin-opener-policy': 'same-origin',
        'cross-origin-resource-policy': 'same-origin',
        'referrer-policy': 'no-referrer',
        'x-content-type-options': 'nosniff',
        'x-frame-options': 'SAMEORIGIN',
      },
      continue: true,
    },
    ...(accounts ? [{ src: '/api/.*', dest: '/api' }] : []),
    { handle: 'filesystem' },
    { src: '/(?:api|assets)/.*', status: 404 },
    { src: '/.*', dest: '/index.html' },
    // Solo los que existen: un 404 guardado un año estropearía la siguiente versión.
    { handle: 'hit' },
    { src: '/assets/.*', headers: { 'cache-control': 'public, max-age=31536000, immutable' }, continue: true, important: true },
  ],
});
