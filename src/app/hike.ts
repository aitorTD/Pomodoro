/** La ruta en curso: arrancar, pausar, llegar y sobrevivir a un cierre de la app. */
import { computed, signal } from '@preact/signals';
import type { Hike } from '../../shared/api.ts';
import { isRouteId, ROUTE_BY_ID } from '../../shared/routes.ts';
import type { Route, RouteId } from '../../shared/routes.ts';
import { elapsedAt, locate, pause, resume, settle, timelineOf } from '../../shared/timeline.ts';
import type { Clock, Segment } from '../../shared/timeline.ts';
import type { HikeView } from '../world/engine.ts';
import { settings } from './settings.ts';
import { load, save } from './storage.ts';

export interface ActiveHike extends Clock {
  id: string;
  routeId: RouteId;
  startedAt: number;
}

/**
 * El reloj de la ruta. En la versión de pruebas se puede acelerar y mover;
 * en la publicada es la hora de siempre y nada más.
 */
const warp = { pace: 1, from: Date.now(), at: Date.now() };
const now = (): number => (__PRUEBAS__ ? warp.at + (Date.now() - warp.from) * warp.pace : Date.now());
/** Cuántas veces más deprisa corre el tiempo. */
export const pace = signal(1);

export function setPace(times: number): void {
  if (!__PRUEBAS__) return;
  Object.assign(warp, { at: now(), from: Date.now(), pace: times });
  pace.value = times;
}

function restoreHike(): ActiveHike | null {
  const saved = load<Partial<ActiveHike> | null>('hike', null);
  if (!saved || !isRouteId(saved.routeId) || !Number.isFinite(saved.banked) || !Number.isFinite(saved.startedAt)) return null;
  return {
    id: saved.id ?? crypto.randomUUID(),
    routeId: saved.routeId,
    startedAt: saved.startedAt!,
    banked: saved.banked!,
    since: typeof saved.since === 'number' ? saved.since : null,
    seen: saved.seen ?? 0,
  };
}

export const active = signal<ActiveHike | null>(restoreHike());
/** Momento de la llegada. Mientras tenga valor se ve la celebración. */
export const arrivedAt = signal<number | null>(null);
/** Cambia una vez por segundo como mucho: lo que se ve en pantalla depende de esto. */
const second = signal(0);

export const route = computed<Route | null>(() => (active.value ? ROUTE_BY_ID[active.value.routeId] : null));
export const place = computed(() => {
  void second.value;
  const hike = active.value;
  return hike ? locate(timelineOf(ROUTE_BY_ID[hike.routeId]), elapsedAt(hike, now())) : null;
});
export const paused = computed(() => active.value !== null && active.value.since === null && arrivedAt.value === null);
/** El descanso ha terminado y se espera a que la persona quiera seguir. */
export const waiting = computed(() => {
  const at = place.value;
  return paused.value && at?.segment.kind === 'walk' && at.into === 0 && at.segment.index > 0;
});
/** Hora prevista de llegada si no hay más pausas. */
export const eta = computed(() => {
  const hike = active.value;
  void second.value;
  if (!hike) return 0;
  return Date.now() + (timelineOf(ROUTE_BY_ID[hike.routeId]).total - elapsedAt(hike, now())) / pace.value;
});

function set(hike: ActiveHike | null): void {
  active.value = hike;
  save('hike', arrivedAt.value !== null || !hike ? null : __PRUEBAS__ ? { ...hike, banked: elapsedAt(hike, now()), since: hike.since === null ? null : Date.now() } : hike);
}

/** Milisegundos de ruta hasta ahora mismo. */
export const elapsedNow = (): number => (active.value ? elapsedAt(active.value, now()) : 0);

/** Solo en la versión de pruebas: lleva la ruta a otro momento, sin avisar de lo que se salta. */
export function travel(elapsed: number): void {
  const hike = active.value;
  if (!__PRUEBAS__ || !hike) return;
  const { total } = timelineOf(ROUTE_BY_ID[hike.routeId]);
  const at = Math.min(Math.max(elapsed, 0), total - 500);
  arrivedAt.value = null;
  set({ ...hike, banked: at, since: hike.since === null ? null : now(), seen: at });
}

export function begin(routeId: RouteId): void {
  arrivedAt.value = null;
  set({ id: crypto.randomUUID(), routeId, startedAt: Date.now(), banked: 0, since: null, seen: 0 });
}

export function toggle(): void {
  const hike = active.value;
  if (!hike || arrivedAt.value !== null) return;
  set({ ...hike, ...(hike.since === null ? resume(hike, now()) : pause(hike, now())) });
}

export function go(): void {
  const hike = active.value;
  if (hike && hike.since === null) toggle();
}

export function clear(): void {
  arrivedAt.value = null;
  set(null);
}

export interface HikeEvents {
  onSegment(segment: Segment, next: Segment | null): void;
  onArrival(hike: Hike): void;
}

/** Pone la ruta al día y avisa de lo que haya pasado desde la última vez. */
export function tick(events: HikeEvents): void {
  const hike = active.value;
  if (!hike || arrivedAt.value !== null) return;
  const timeline = timelineOf(ROUTE_BY_ID[hike.routeId]);
  const at = now();
  const { clock, finished } = settle(timeline, hike, at, settings.value.autoResume);
  if (finished.length) {
    const last = finished.at(-1)!;
    if (last === timeline.segments.at(-1)) {
      // Si la app estaba cerrada, la llegada fue antes de ahora.
      const finishedAt = Math.min(Date.now(), Math.round(at - (elapsedAt(hike, at) - timeline.total)));
      arrivedAt.value = Date.now();
      set({ ...hike, ...clock, banked: timeline.total, since: null });
      events.onArrival({
        id: hike.id,
        routeId: hike.routeId,
        startedAt: Math.min(hike.startedAt, finishedAt - timeline.total),
        finishedAt,
      });
      return;
    }
    set({ ...hike, ...clock });
    events.onSegment(last, timeline.segments[timeline.segments.indexOf(last) + 1] ?? null);
  }
  const shown = Math.ceil(locate(timeline, elapsedAt(active.value!, at)).left / 1000);
  if (shown !== second.value) second.value = shown;
}

/** Lo que necesita el mundo 3D en cada fotograma. */
export function view(): HikeView {
  const hike = active.value;
  if (!hike) return last;
  last = {
    place: locate(timelineOf(ROUTE_BY_ID[hike.routeId]), elapsedAt(hike, now())),
    paused: hike.since === null,
    arrivedAt: arrivedAt.value,
  };
  return last;
}
let last: HikeView = { place: locate(timelineOf(ROUTE_BY_ID.fuente), 0), paused: true, arrivedAt: null };
