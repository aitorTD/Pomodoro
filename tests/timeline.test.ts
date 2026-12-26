import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ROUTES, ROUTE_BY_ID } from '../shared/routes.ts';
import { elapsedAt, elevationAt, locate, pause, resume, settle, timelineOf } from '../shared/timeline.ts';

const MIN = 60_000;

test('las rutas van de más corta a más larga', () => {
  const totals = ROUTES.map((r) => timelineOf(r).total / MIN);
  assert.deepEqual(totals, [25, 55, 85, 115, 185, 250]);
});

test('solo la llegada va sin descanso', () => {
  for (const route of ROUTES) {
    route.stops.forEach((stop, i) => assert.equal(stop.rest === 0, i === route.stops.length - 1, stop.name));
  }
});

test('locate distingue tramos, descansos y llegada', () => {
  const tl = timelineOf(ROUTE_BY_ID.hayedo);
  assert.equal(locate(tl, 0).segment.kind, 'walk');
  assert.equal(locate(tl, 25 * MIN - 1).segment.index, 0);

  const rest = locate(tl, 25 * MIN);
  assert.equal(rest.segment.kind, 'rest');
  assert.equal(rest.left, 5 * MIN);
  assert.equal(rest.walked, 25 * MIN);

  const second = locate(tl, 31 * MIN);
  assert.equal(second.segment.index, 1);
  assert.equal(second.walked, 26 * MIN);

  const end = locate(tl, 99 * MIN);
  assert.equal(end.done, true);
  assert.equal(end.left, 0);
  assert.equal(end.walked, 50 * MIN);
});

test('pausar congela el tiempo y reanudar no lo pierde', () => {
  let clock = { banked: 0, since: 1000 as number | null, seen: 0 };
  clock = pause(clock, 6000);
  assert.equal(elapsedAt(clock, 90_000), 5000);
  clock = resume(clock, 90_000);
  assert.equal(elapsedAt(clock, 91_000), 6000);
  assert.equal(resume(clock, 95_000), clock);
});

test('settle avisa una sola vez de cada segmento terminado', () => {
  const tl = timelineOf(ROUTE_BY_ID.hayedo);
  const start = { banked: 0, since: 0, seen: 0 };
  const a = settle(tl, start, 26 * MIN, true);
  assert.deepEqual(a.finished.map((s) => s.kind), ['walk']);
  const b = settle(tl, a.clock, 27 * MIN, true);
  assert.equal(b.finished.length, 0);
});

test('con la app cerrada, settle recupera todo lo ocurrido', () => {
  const tl = timelineOf(ROUTE_BY_ID.hayedo);
  const r = settle(tl, { banked: 0, since: 0, seen: 0 }, 500 * MIN, true);
  assert.deepEqual(r.finished.map((s) => s.kind), ['walk', 'rest', 'walk']);
});

test('sin reanudación automática, el reloj espera al final del descanso', () => {
  const tl = timelineOf(ROUTE_BY_ID.hayedo);
  const r = settle(tl, { banked: 0, since: 0, seen: 0 }, 500 * MIN, false);
  assert.deepEqual(r.finished.map((s) => s.kind), ['walk', 'rest']);
  assert.equal(r.clock.since, null);
  assert.equal(r.clock.banked, 30 * MIN);
  const again = settle(tl, resume(r.clock, 600 * MIN), 601 * MIN, false);
  assert.equal(again.finished.length, 0);
  assert.equal(locate(tl, elapsedAt(again.clock, 601 * MIN)).segment.kind, 'walk');
});

test('el perfil pasa por sus puntos y no se sale de ellos', () => {
  for (const route of ROUTES) {
    const lo = Math.min(...route.profile);
    const hi = Math.max(...route.profile);
    for (let i = 0; i <= 400; i++) {
      const y = elevationAt(route, i / 400);
      assert.ok(y >= lo - 0.01 && y <= hi + 0.01, `${route.id} en ${i}`);
    }
    route.profile.forEach((y, i) => {
      assert.ok(Math.abs(elevationAt(route, i / (route.profile.length - 1)) - y) < 1e-6);
    });
  }
});
