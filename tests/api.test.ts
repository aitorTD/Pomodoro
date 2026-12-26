import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { createClient } from '@libsql/client';
import type { Hono } from 'hono';
import type { SessionResponse, SyncResponse } from '../shared/api.ts';
import { createApp } from '../server/app.ts';
import { openLocal, openTurso } from '../server/db.ts';
import { DEFAULT_LOOK, isLook, randomLook, toLook } from '../shared/look.ts';
import type { Db } from '../server/db.ts';

const MIN = 60_000;
const ana = { name: 'Ana', email: 'Ana@Example.com', password: 'botas-de-monte' };

function client(app: Hono) {
  let cookie = '';
  const send = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`http://localhost${path}`, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie && { cookie }), ...headers },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    const set = res.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0]!;
    return res;
  };
  return {
    app,
    get: (path: string) => send('GET', path),
    post: (path: string, body: unknown = {}, headers?: Record<string, string>) => send('POST', path, body, headers),
    cookie: () => cookie,
  };
}

const hike = (over = {}) => {
  const finishedAt = Date.now();
  return { id: crypto.randomUUID(), routeId: 'fuente', startedAt: finishedAt - 25 * MIN, finishedAt, ...over };
};

/** Las mismas pruebas para el archivo local y para el cliente de Turso. */
const engines: Record<string, () => Promise<Db>> = {
  'archivo local': () => openLocal(':memory:'),
  Turso: async () => {
    const folder = mkdtempSync(join(tmpdir(), 'pomontana-'));
    process.once('exit', () => rmSync(folder, { recursive: true, force: true }));
    return openTurso(createClient({ url: `file:${join(folder, 'prueba.db')}` }));
  },
};

for (const [name, open] of Object.entries(engines)) describe(name, () => {
  const fresh = async () => createApp({ db: await open() });

  test('crear cuenta abre sesión y salir la cierra', async () => {
    const c = client(await fresh());
    const res = await c.post('/api/register', ana);
    assert.equal(res.status, 201);
    assert.match(res.headers.get('set-cookie')!, /HttpOnly/);
    assert.match(res.headers.get('set-cookie')!, /SameSite=Lax/);

    const me = (await (await c.get('/api/session')).json()) as SessionResponse;
    assert.equal(me.user?.email, 'ana@example.com');
    assert.equal(JSON.stringify(me).includes('password'), false);

    const stolen = c.cookie();
    await c.post('/api/logout');
    const after = await c.app.request('http://localhost/api/session', { headers: { cookie: stolen } });
    assert.equal(((await after.json()) as SessionResponse).user, null);
  });

  test('el alta señala el campo que falla', async () => {
    const c = client(await fresh());
    for (const [change, field] of [
      [{ name: ' ' }, 'name'],
      [{ email: 'ana@' }, 'email'],
      [{ password: 'corta' }, 'password'],
    ] as const) {
      const res = await c.post('/api/register', { ...ana, ...change });
      assert.equal(res.status, 400);
      assert.equal(((await res.json()) as { field: string }).field, field);
    }
    await c.post('/api/register', ana);
    assert.equal((await c.post('/api/register', { ...ana, email: 'ANA@example.com' })).status, 409);
  });

  test('entrar acepta la contraseña buena y frena los intentos repetidos', async () => {
    const c = client(await fresh());
    await c.post('/api/register', ana);
    await c.post('/api/logout');
    assert.equal((await c.post('/api/login', { email: 'ana@example.com', password: ana.password })).status, 200);
    await c.post('/api/logout');
    for (let i = 0; i < 8; i++) {
      assert.equal((await c.post('/api/login', { email: ana.email, password: 'otra-cosa' })).status, 401);
    }
    assert.equal((await c.post('/api/login', { email: ana.email, password: ana.password })).status, 429);
  });

  test('las rutas se guardan una vez y solo si han durado lo suyo', async () => {
    const c = client(await fresh());
    assert.equal((await c.post('/api/hikes', { hikes: [] })).status, 401);
    await c.post('/api/register', ana);

    const good = hike();
    const bad = [
      hike({ routeId: 'cumbre' }),
      hike({ routeId: 'constructor' }),
      hike({ finishedAt: Date.now() + 60 * MIN }),
      hike({ startedAt: 'ayer' }),
      null,
    ];
    const first = (await (await c.post('/api/hikes', { hikes: [good, ...bad] })).json()) as SyncResponse;
    assert.deepEqual(first.hikes, [good]);
    assert.equal(first.rejected.length, bad.length);

    const again = (await (await c.post('/api/hikes', { hikes: [good] })).json()) as SyncResponse;
    assert.equal(again.hikes.length, 1);
  });

  test('cada persona ve solo sus rutas', async () => {
    const c = client(await fresh());
    await c.post('/api/register', ana);
    await c.post('/api/hikes', { hikes: [hike()] });
    const other = client(c.app);
    await other.post('/api/register', { ...ana, email: 'leo@example.com' });
    assert.equal(((await (await other.get('/api/session')).json()) as SessionResponse).hikes.length, 0);
  });

  test('el aspecto se guarda con la cuenta y vuelve al entrar', async () => {
    const c = client(await fresh());
    assert.equal((await c.post('/api/look', { look: DEFAULT_LOOK })).status, 401);
    await c.post('/api/register', ana);
    const now = async () => ((await (await c.get('/api/session')).json()) as SessionResponse).look;
    assert.equal(await now(), null);

    assert.equal((await c.post('/api/look', { look: { ...DEFAULT_LOOK, hat: 'tomate' } })).status, 200);
    const last = { ...DEFAULT_LOOK, hat: 'boina', dog: 'salchicha' };
    assert.equal((await c.post('/api/look', { look: { ...last, sobra: 'x'.repeat(50) } })).status, 200);
    assert.deepEqual(await now(), last);

    for (const look of [null, 'boina', { ...last, hat: 'corona' }, { ...last, skin: 99 }, { ...last, skin: 1.5 }]) {
      assert.equal((await c.post('/api/look', { look })).status, 400);
    }
    assert.deepEqual(await now(), last);

    await c.post('/api/logout');
    const back = (await (await c.post('/api/login', { email: ana.email, password: ana.password })).json()) as SessionResponse;
    assert.deepEqual(back.look, last);
  });

  test('solo se aceptan peticiones JSON del propio sitio', async () => {
    const c = client(await fresh());
    assert.equal((await c.post('/api/login', {}, { 'content-type': 'text/plain' })).status >= 400, true);
    const res = await c.post(
      '/api/logout',
      {},
      { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://malo.example', 'sec-fetch-site': 'cross-site' },
    );
    assert.equal(res.status, 403);
  });
});

test('un aspecto roto se arregla pieza a pieza', () => {
  for (let i = 0; i < 50; i++) assert.equal(isLook(randomLook()), true);
  assert.deepEqual(toLook(null), DEFAULT_LOOK);
  assert.deepEqual(toLook({ hat: 'corona', dog: 'mastin', skin: -1 }), { ...DEFAULT_LOOK, dog: 'mastin' });
});
