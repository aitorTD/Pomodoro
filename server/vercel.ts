/** La API como función de Vercel. Las cuentas viven en Turso porque ahí no hay disco propio. */
import { getRequestListener } from '@hono/node-server';
import { createClient } from '@libsql/client/http';
import type { Hono } from 'hono';
import type { ErrorResponse } from '../shared/api.ts';
import { createApp } from './app.ts';
import { openTurso } from './db.ts';

async function open(): Promise<Hono> {
  const url = process.env.TURSO_DATABASE_URL;
  if (!url) throw new Error('Falta TURSO_DATABASE_URL.');
  const db = await openTurso(createClient({ url, authToken: process.env.TURSO_AUTH_TOKEN }));
  // Vercel reescribe X-Forwarded-For con la IP real, así que es de fiar.
  return createApp({ db, trustProxy: true });
}

let app: Promise<Hono> | undefined;

export default getRequestListener(async (request) => {
  try {
    return await (await (app ??= open())).fetch(request);
  } catch (error) {
    // Si la base de datos no ha respondido, la próxima petición lo vuelve a intentar.
    app = undefined;
    console.error(error);
    return Response.json(
      { error: 'Las cuentas no están disponibles ahora mismo. Prueba otra vez en un momento.' } satisfies ErrorResponse,
      { status: 503, headers: { 'cache-control': 'no-store' } },
    );
  }
});
