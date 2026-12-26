/**
 * El tiempo de una ruta, sin relojes: funciones puras que convierten
 * «milisegundos transcurridos» en «dónde está el senderista».
 */
import type { Route, Stop } from './routes.ts';

const MIN = 60_000;

/** Metros por segundo a los que se camina, tanto en el mundo 3D como en los datos. */
export const WALK_SPEED = 1.3;

export interface Segment {
  kind: 'walk' | 'rest';
  /** Tramo o parada a la que pertenece, empezando en 0. */
  index: number;
  start: number;
  end: number;
  /** En un tramo, la parada a la que se llega; en un descanso, donde se está. */
  stop: Stop;
}

export interface Timeline {
  route: Route;
  segments: Segment[];
  total: number;
  walkTotal: number;
}

export interface Place {
  segment: Segment;
  segmentIndex: number;
  /** Milisegundos dentro del segmento actual. */
  into: number;
  /** Milisegundos hasta que acabe el segmento actual. */
  left: number;
  /** Milisegundos caminados desde la salida (los descansos no suman). */
  walked: number;
  done: boolean;
}

const cache = new WeakMap<Route, Timeline>();

export function timelineOf(route: Route): Timeline {
  const hit = cache.get(route);
  if (hit) return hit;
  const segments: Segment[] = [];
  let at = 0;
  route.stops.forEach((stop, index) => {
    segments.push({ kind: 'walk', index, start: at, end: at + route.walk * MIN, stop });
    at += route.walk * MIN;
    if (stop.rest > 0) {
      segments.push({ kind: 'rest', index, start: at, end: at + stop.rest * MIN, stop });
      at += stop.rest * MIN;
    }
  });
  const timeline = { route, segments, total: at, walkTotal: route.walk * MIN * route.stops.length };
  cache.set(route, timeline);
  return timeline;
}

export function locate(timeline: Timeline, elapsed: number): Place {
  const t = Math.min(Math.max(elapsed, 0), timeline.total);
  const { segments } = timeline;
  let i = segments.findIndex((s) => t < s.end);
  if (i < 0) i = segments.length - 1;
  const segment = segments[i]!;
  const into = t - segment.start;
  const walkMs = timeline.route.walk * MIN;
  return {
    segment,
    segmentIndex: i,
    into,
    left: segment.end - t,
    walked: segment.kind === 'walk' ? segment.index * walkMs + into : (segment.index + 1) * walkMs,
    done: elapsed >= timeline.total,
  };
}

/** Distancia total del camino, en metros. */
export function routeLength(route: Route): number {
  return (timelineOf(route).walkTotal / 1000) * WALK_SPEED;
}

/** Punto kilométrico (en metros) de cada parada. */
export function stopDistances(route: Route): number[] {
  return route.stops.map((_, i) => (i + 1) * route.walk * 60 * WALK_SPEED);
}

export function climbOf(route: Route): number {
  let up = 0;
  for (let i = 1; i < route.profile.length; i++) up += Math.max(0, route.profile[i]! - route.profile[i - 1]!);
  return up;
}

/**
 * Altura del perfil en un punto del recorrido (0 a 1). Interpolación cúbica
 * monótona: no inventa cimas entre dos puntos y es suave al caminar.
 */
export function elevationAt(route: Route, t: number): number {
  const p = route.profile;
  const n = p.length - 1;
  const x = Math.min(Math.max(t, 0), 1) * n;
  const i = Math.min(Math.floor(x), n - 1);
  const f = x - i;
  const slope = (k: number) => {
    if (k <= 0 || k >= n) return 0;
    const a = p[k]! - p[k - 1]!;
    const b = p[k + 1]! - p[k]!;
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const f2 = f * f;
  const f3 = f2 * f;
  return (
    (2 * f3 - 3 * f2 + 1) * p[i]! +
    (f3 - 2 * f2 + f) * slope(i) +
    (-2 * f3 + 3 * f2) * p[i + 1]! +
    (f3 - f2) * slope(i + 1)
  );
}

/* ------------------------------------------------------------------ */
/* El reloj de una ruta en marcha                                      */
/* ------------------------------------------------------------------ */

/** Lo mínimo que hay que guardar para poder cerrar la app y seguir la ruta. */
export interface Clock {
  /** Milisegundos acumulados hasta la última pausa. */
  banked: number;
  /** Momento (epoch) en que se reanudó, o null si está en pausa. */
  since: number | null;
  /** Hasta dónde se había avisado ya a la persona. */
  seen: number;
}

export function elapsedAt(clock: Clock, now: number): number {
  return clock.banked + (clock.since === null ? 0 : Math.max(0, now - clock.since));
}

export function pause(clock: Clock, now: number): Clock {
  return { ...clock, banked: elapsedAt(clock, now), since: null };
}

export function resume(clock: Clock, now: number): Clock {
  return clock.since === null ? { ...clock, since: now } : clock;
}

export interface Settled {
  clock: Clock;
  /** Segmentos que han terminado desde la última vez que se miró el reloj. */
  finished: Segment[];
}

/**
 * Pone el reloj al día. Si `autoResume` es falso, el tiempo se detiene al
 * final de cada descanso hasta que la persona decide seguir caminando.
 */
export function settle(timeline: Timeline, clock: Clock, now: number, autoResume: boolean): Settled {
  let elapsed = Math.min(elapsedAt(clock, now), timeline.total);
  let next = clock;
  const finished: Segment[] = [];
  for (const segment of timeline.segments) {
    if (segment.end <= clock.seen) continue;
    if (segment.end > elapsed) break;
    finished.push(segment);
    if (segment.kind === 'rest' && !autoResume) {
      elapsed = segment.end;
      next = { ...next, banked: segment.end, since: null };
      break;
    }
  }
  return { clock: { ...next, seen: Math.max(clock.seen, elapsed) }, finished };
}
