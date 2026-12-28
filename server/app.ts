import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import type { ErrorResponse, Field, Hike, LookResponse, SessionResponse, SyncResponse, User } from '../shared/api.ts';
import { isLook, toLook } from '../shared/look.ts';
import type { Look } from '../shared/look.ts';
import { isRouteId, ROUTE_BY_ID } from '../shared/routes.ts';
import { timelineOf } from '../shared/timeline.ts';
import { hashPassword, hashToken, newToken, RateLimiter, verifyPassword } from './auth.ts';
import type { Db } from './db.ts';

const COOKIE = 'pomontana';
const SESSION_MS = 180 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_HIKES_PER_SYNC = 500;
/** Margen para relojes desajustados entre el dispositivo y el servidor. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export interface AppOptions {
  db: Db;
  /** Fiarse de X-Forwarded-For. Solo detrás de un proxy propio. */
  trustProxy?: boolean;
}

export function createApp({ db, trustProxy = false }: AppOptions): Hono {
  const app = new Hono();
  const attemptsByAccount = new RateLimiter(db, 'cuenta', 8, WINDOW_MS);
  const attemptsByIp = new RateLimiter(db, 'ip', 40, WINDOW_MS);
  // Se compara contra este hash cuando el correo no existe, para que la
  // respuesta tarde lo mismo y no delate qué correos tienen cuenta.
  const decoy = hashPassword('no hay nadie en casa');

  const findByEmail = (email: string) =>
    db.get<User & { password_hash: string }>('SELECT id, name, email, password_hash FROM users WHERE email = ?', email);

  const fail = (c: Context, status: 400 | 401 | 409 | 415 | 429, error: string, field?: Field) =>
    c.json<ErrorResponse>({ error, ...(field && { field }) }, status);

  const clientIp = (c: Context): string => {
    if (trustProxy) {
      const forwarded = c.req.header('x-forwarded-for')?.split(',').at(-1)?.trim();
      if (forwarded) return forwarded;
    }
    try {
      return getConnInfo(c).remote.address ?? 'desconocida';
    } catch {
      return 'desconocida';
    }
  };

  const currentUser = async (c: Context): Promise<User | null> => {
    const token = getCookie(c, COOKIE);
    if (!token) return null;
    const row = await db.get<User>(
      `SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ? AND s.expires_at > ?`,
      hashToken(token),
      Date.now(),
    );
    return row ? { id: row.id, name: row.name, email: row.email } : null;
  };

  const hikesOf = (userId: number): Promise<Hike[]> =>
    db.all<Hike>(
      `SELECT id, route_id AS routeId, started_at AS startedAt, finished_at AS finishedAt
       FROM hikes WHERE user_id = ? ORDER BY finished_at`,
      userId,
    );

  const lookOf = async (userId: number): Promise<Look | null> => {
    const row = await db.get<{ data: string }>('SELECT data FROM looks WHERE user_id = ?', userId);
    return row ? toLook(JSON.parse(row.data)) : null;
  };

  /** Todo lo que el cliente necesita saber de una persona al entrar. */
  const sessionOf = async (user: User | null): Promise<SessionResponse> => {
    if (!user) return { user: null, hikes: [], look: null };
    const [hikes, look] = await Promise.all([hikesOf(user.id), lookOf(user.id)]);
    return { user, hikes, look };
  };

  const openSession = async (c: Context, userId: number): Promise<void> => {
    const { token, hash } = newToken();
    const now = Date.now();
    await db.batch([
      { sql: 'DELETE FROM sessions WHERE expires_at <= ?', args: [now] },
      { sql: 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', args: [hash, userId, now + SESSION_MS] },
    ]);
    const https = new URL(c.req.url).protocol === 'https:' || c.req.header('x-forwarded-proto') === 'https';
    setCookie(c, COOKIE, token, {
      httpOnly: true,
      sameSite: 'Lax',
      secure: https,
      path: '/',
      maxAge: SESSION_MS / 1000,
    });
  };

  const body = async (c: Context): Promise<Record<string, unknown>> => {
    const data: unknown = await c.req.json().catch(() => null);
    return data && typeof data === 'object' && !Array.isArray(data) ? (data as Record<string, unknown>) : {};
  };
  const text = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

  app.use('/api/*', csrf());
  app.use('/api/*', bodyLimit({ maxSize: 256 * 1024 }));
  app.use('/api/*', async (c, next) => {
    // Un formulario de otra web no puede enviar JSON sin pasar por CORS.
    if (c.req.method === 'POST' && !c.req.header('content-type')?.startsWith('application/json')) {
      return fail(c, 415, 'La petición tiene que ser JSON.');
    }
    await next();
    c.header('Cache-Control', 'no-store');
  });

  app.get('/api/session', async (c) => c.json<SessionResponse>(await sessionOf(await currentUser(c))));

  app.post('/api/register', async (c) => {
    const ip = `alta:${clientIp(c)}`;
    if (await attemptsByIp.blocked(ip)) return fail(c, 429, 'Demasiados intentos. Espera 15 minutos y prueba otra vez.');
    const data = await body(c);
    const name = text(data.name);
    const email = text(data.email).toLowerCase();
    const password = typeof data.password === 'string' ? data.password : '';
    if (!name) return fail(c, 400, 'Escribe tu nombre.', 'name');
    if (name.length > 40) return fail(c, 400, 'El nombre puede tener 40 letras como máximo.', 'name');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail(c, 400, 'Escribe el correo completo, como nombre@ejemplo.com.', 'email');
    }
    if (password.length < 8) return fail(c, 400, 'La contraseña necesita 8 caracteres o más.', 'password');
    if (password.length > 200) return fail(c, 400, 'La contraseña puede tener 200 caracteres como máximo.', 'password');

    await attemptsByIp.add(ip);
    const taken = () => fail(c, 409, 'Ya hay una cuenta con este correo. Inicia sesión.', 'email');
    if (await findByEmail(email)) return taken();
    const hash = await hashPassword(password);
    let id: number;
    try {
      id = await db.run('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)', email, name, hash, Date.now());
    } catch (err) {
      // Dos altas simultáneas con el mismo correo: gana la primera.
      if (await findByEmail(email)) return taken();
      throw err;
    }
    await openSession(c, id);
    return c.json<SessionResponse>({ user: { id, name, email }, hikes: [], look: null }, 201);
  });

  app.post('/api/login', async (c) => {
    const data = await body(c);
    const email = text(data.email).toLowerCase();
    const password = typeof data.password === 'string' ? data.password.slice(0, 200) : '';
    if (!email) return fail(c, 400, 'Escribe tu correo.', 'email');
    if (!password) return fail(c, 400, 'Escribe tu contraseña.', 'password');

    const ip = clientIp(c);
    const account = `${ip}|${email}`;
    if ((await attemptsByAccount.blocked(account)) || (await attemptsByIp.blocked(ip))) {
      return fail(c, 429, 'Demasiados intentos. Espera 15 minutos y prueba otra vez.');
    }
    const row = await findByEmail(email);
    const ok = await verifyPassword(password, row?.password_hash ?? (await decoy));
    if (!row || !ok) {
      await attemptsByAccount.add(account);
      await attemptsByIp.add(ip);
      return fail(c, 401, 'El correo o la contraseña no son correctos.', 'password');
    }
    await attemptsByAccount.clear(account);
    await openSession(c, row.id);
    return c.json<SessionResponse>(await sessionOf({ id: row.id, name: row.name, email: row.email }));
  });

  app.post('/api/logout', async (c) => {
    const token = getCookie(c, COOKIE);
    if (token) await db.run('DELETE FROM sessions WHERE token_hash = ?', hashToken(token));
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.post('/api/hikes', async (c) => {
    const user = await currentUser(c);
    if (!user) return fail(c, 401, 'Tu sesión ha caducado. Inicia sesión otra vez para guardar tus rutas.');
    const { hikes } = await body(c);
    if (!Array.isArray(hikes) || hikes.length > MAX_HIKES_PER_SYNC) {
      return fail(c, 400, 'La lista de rutas no es válida.');
    }
    const rejected: string[] = [];
    const latest = Date.now() + CLOCK_SKEW_MS;
    const accepted: Hike[] = [];
    for (const item of hikes) {
      const hike = parseHike(item, latest);
      if (hike) accepted.push(hike);
      else rejected.push(String((item as Partial<Hike> | null)?.id ?? '').slice(0, 64));
    }
    await db.batch(
      accepted.map((hike) => ({
        sql: 'INSERT INTO hikes (user_id, id, route_id, started_at, finished_at) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING',
        args: [user.id, hike.id, hike.routeId, hike.startedAt, hike.finishedAt],
      })),
    );
    return c.json<SyncResponse>({ hikes: await hikesOf(user.id), rejected });
  });

  app.post('/api/look', async (c) => {
    const user = await currentUser(c);
    if (!user) return fail(c, 401, 'Tu sesión ha caducado. Inicia sesión otra vez para guardar tu personaje.');
    const { look } = await body(c);
    if (!isLook(look)) return fail(c, 400, 'El personaje no es válido.');
    // Se guarda solo lo que la app conoce, sin campos de más.
    const clean = toLook(look);
    await db.run(
      `INSERT INTO looks (user_id, data, updated_at) VALUES (?, ?, ?)
       ON CONFLICT (user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
      user.id,
      JSON.stringify(clean),
      Date.now(),
    );
    return c.json<LookResponse>({ look: clean });
  });

  app.all('/api/*', (c) => c.json<ErrorResponse>({ error: 'Esa dirección no existe.' }, 404));

  app.onError((err, c) => {
    if ('getResponse' in err) return err.getResponse();
    console.error(err);
    return c.json<ErrorResponse>({ error: 'Ha fallado el servidor. Prueba otra vez en un momento.' }, 500);
  });

  return app;
}

/** Una ruta solo cuenta si ha pasado, como mínimo, el tiempo que dura. */
function parseHike(value: unknown, latest: number): Hike | null {
  if (!value || typeof value !== 'object') return null;
  const { id, routeId, startedAt, finishedAt } = value as Partial<Hike>;
  if (typeof id !== 'string' || !/^[\w-]{8,64}$/.test(id) || !isRouteId(routeId)) return null;
  if (!Number.isSafeInteger(startedAt) || !Number.isSafeInteger(finishedAt)) return null;
  if (startedAt! <= 0 || finishedAt! > latest) return null;
  if (finishedAt! - startedAt! < timelineOf(ROUTE_BY_ID[routeId]).total - 2000) return null;
  return { id, routeId, startedAt: startedAt!, finishedAt: finishedAt! };
}
