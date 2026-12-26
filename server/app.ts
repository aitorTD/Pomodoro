import type { DatabaseSync } from 'node:sqlite';
import { getConnInfo } from '@hono/node-server/conninfo';
import { Hono } from 'hono';
import type { Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { csrf } from 'hono/csrf';
import type { ErrorResponse, Field, Hike, SessionResponse, SyncResponse, User } from '../shared/api.ts';
import { isRouteId, ROUTE_BY_ID } from '../shared/routes.ts';
import { timelineOf } from '../shared/timeline.ts';
import { hashPassword, hashToken, newToken, RateLimiter, verifyPassword } from './auth.ts';

const COOKIE = 'pomontana';
const SESSION_MS = 180 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAX_HIKES_PER_SYNC = 500;
/** Margen para relojes desajustados entre el dispositivo y el servidor. */
const CLOCK_SKEW_MS = 5 * 60 * 1000;

export interface AppOptions {
  db: DatabaseSync;
  /** Fiarse de X-Forwarded-For. Solo detrás de un proxy propio. */
  trustProxy?: boolean;
}

export function createApp({ db, trustProxy = false }: AppOptions): Hono {
  const app = new Hono();
  const attemptsByAccount = new RateLimiter(8, WINDOW_MS);
  const attemptsByIp = new RateLimiter(40, WINDOW_MS);
  // Se compara contra este hash cuando el correo no existe, para que la
  // respuesta tarde lo mismo y no delate qué correos tienen cuenta.
  const decoy = hashPassword('no hay nadie en casa');

  const sql = {
    userByEmail: db.prepare('SELECT id, name, email, password_hash FROM users WHERE email = ?'),
    insertUser: db.prepare('INSERT INTO users (email, name, password_hash, created_at) VALUES (?, ?, ?, ?)'),
    userByToken: db.prepare(`
      SELECT u.id, u.name, u.email FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ? AND s.expires_at > ?`),
    insertSession: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)'),
    deleteSession: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    purgeSessions: db.prepare('DELETE FROM sessions WHERE expires_at <= ?'),
    hikes: db.prepare(`
      SELECT id, route_id AS routeId, started_at AS startedAt, finished_at AS finishedAt
      FROM hikes WHERE user_id = ? ORDER BY finished_at`),
    insertHike: db.prepare(`
      INSERT INTO hikes (user_id, id, route_id, started_at, finished_at) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT DO NOTHING`),
  };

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

  const currentUser = (c: Context): User | null => {
    const token = getCookie(c, COOKIE);
    if (!token) return null;
    const row = sql.userByToken.get(hashToken(token), Date.now()) as unknown as User | undefined;
    return row ? { id: row.id, name: row.name, email: row.email } : null;
  };

  const hikesOf = (userId: number): Hike[] =>
    (sql.hikes.all(userId) as unknown as Hike[]).map((h) => ({ ...h }));

  const openSession = (c: Context, userId: number): void => {
    const { token, hash } = newToken();
    const now = Date.now();
    sql.purgeSessions.run(now);
    sql.insertSession.run(hash, userId, now + SESSION_MS);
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

  app.get('/api/session', (c) => {
    const user = currentUser(c);
    return c.json<SessionResponse>({ user, hikes: user ? hikesOf(user.id) : [] });
  });

  app.post('/api/register', async (c) => {
    const ip = `alta:${clientIp(c)}`;
    if (attemptsByIp.blocked(ip)) return fail(c, 429, 'Demasiados intentos. Espera unos minutos y prueba otra vez.');
    const data = await body(c);
    const name = text(data.name);
    const email = text(data.email).toLowerCase();
    const password = typeof data.password === 'string' ? data.password : '';
    if (!name) return fail(c, 400, 'Escribe tu nombre.', 'name');
    if (name.length > 40) return fail(c, 400, 'El nombre puede tener 40 letras como máximo.', 'name');
    if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return fail(c, 400, 'Ese correo no parece completo. Revisa que tenga @ y dominio.', 'email');
    }
    if (password.length < 8) return fail(c, 400, 'La contraseña necesita 8 caracteres o más.', 'password');
    if (password.length > 200) return fail(c, 400, 'La contraseña puede tener 200 caracteres como máximo.', 'password');

    attemptsByIp.add(ip);
    const taken = () => fail(c, 409, 'Ya hay una cuenta con ese correo. Prueba a entrar.', 'email');
    if (sql.userByEmail.get(email)) return taken();
    const hash = await hashPassword(password);
    let id: number;
    try {
      id = Number(sql.insertUser.run(email, name, hash, Date.now()).lastInsertRowid);
    } catch (err) {
      // Dos altas simultáneas con el mismo correo: gana la primera.
      if (sql.userByEmail.get(email)) return taken();
      throw err;
    }
    openSession(c, id);
    return c.json<SessionResponse>({ user: { id, name, email }, hikes: [] }, 201);
  });

  app.post('/api/login', async (c) => {
    const data = await body(c);
    const email = text(data.email).toLowerCase();
    const password = typeof data.password === 'string' ? data.password.slice(0, 200) : '';
    if (!email) return fail(c, 400, 'Escribe tu correo.', 'email');
    if (!password) return fail(c, 400, 'Escribe tu contraseña.', 'password');

    const ip = clientIp(c);
    const account = `${ip}|${email}`;
    if (attemptsByAccount.blocked(account) || attemptsByIp.blocked(ip)) {
      return fail(c, 429, 'Demasiados intentos. Espera unos minutos y prueba otra vez.');
    }
    const row = sql.userByEmail.get(email) as unknown as (User & { password_hash: string }) | undefined;
    const ok = await verifyPassword(password, row?.password_hash ?? (await decoy));
    if (!row || !ok) {
      attemptsByAccount.add(account);
      attemptsByIp.add(ip);
      return fail(c, 401, 'El correo o la contraseña no coinciden.', 'password');
    }
    attemptsByAccount.clear(account);
    openSession(c, row.id);
    return c.json<SessionResponse>({
      user: { id: row.id, name: row.name, email: row.email },
      hikes: hikesOf(row.id),
    });
  });

  app.post('/api/logout', (c) => {
    const token = getCookie(c, COOKIE);
    if (token) sql.deleteSession.run(hashToken(token));
    deleteCookie(c, COOKIE, { path: '/' });
    return c.json({ ok: true });
  });

  app.post('/api/hikes', async (c) => {
    const user = currentUser(c);
    if (!user) return fail(c, 401, 'Tu sesión ha caducado. Entra de nuevo para guardar tus rutas.');
    const { hikes } = await body(c);
    if (!Array.isArray(hikes) || hikes.length > MAX_HIKES_PER_SYNC) {
      return fail(c, 400, 'La lista de rutas no es válida.');
    }
    const rejected: string[] = [];
    const latest = Date.now() + CLOCK_SKEW_MS;
    db.exec('BEGIN');
    try {
      for (const item of hikes) {
        const hike = parseHike(item, latest);
        if (hike) sql.insertHike.run(user.id, hike.id, hike.routeId, hike.startedAt, hike.finishedAt);
        else rejected.push(String((item as Partial<Hike> | null)?.id ?? '').slice(0, 64));
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return c.json<SyncResponse>({ hikes: hikesOf(user.id), rejected });
  });

  app.all('/api/*', (c) => c.json<ErrorResponse>({ error: 'Esa dirección no existe.' }, 404));

  app.onError((err, c) => {
    if ('getResponse' in err) return err.getResponse();
    console.error(err);
    return c.json<ErrorResponse>({ error: 'El servidor ha tenido un problema. Prueba otra vez en un momento.' }, 500);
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
