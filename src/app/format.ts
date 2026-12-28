import type { Route } from '../../shared/routes.ts';
import { climbOf, routeLength, timelineOf } from '../../shared/timeline.ts';

/** 3:05, 24:59, 1:02:00 */
export function countdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = String(total % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${s}` : `${m}:${s}`;
}

/** 25 min, 1 h, 1 h 25 min */
export function duration(ms: number): string {
  const total = Math.round(ms / 60_000);
  const h = Math.floor(total / 60);
  const m = total % 60;
  // Con espacios duros, para que la cifra no se separe de su unidad.
  if (!h) return `${m}\u00a0min`;
  return m ? `${h}\u00a0h\u00a0${m}\u00a0min` : `${h}\u00a0h`;
}

const decimals = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 1 });
const integers = new Intl.NumberFormat('es-ES', { maximumFractionDigits: 0 });
const clock = new Intl.DateTimeFormat('es-ES', { hour: 'numeric', minute: '2-digit' });
const day = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
const shortDay = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

export const km = (meters: number) => `${decimals.format(meters / 1000)}\u00a0km`;
export const hour = (at: number) => clock.format(at);
export const date = (at: number) => day.format(at);
/** 26 dic 2026, que es lo que cabe en una medalla */
export const shortDate = (at: number) => shortDay.format(at);

export const routeFacts = (route: Route) => ({
  time: duration(timelineOf(route).total),
  distance: km(routeLength(route)),
  climb: `${integers.format(climbOf(route))} m de subida`,
});

/** «4 tramos de 25 min y 3 descansos» */
export function rhythm(route: Route): string {
  const n = route.stops.length;
  if (n === 1) return `1 tramo de ${route.walk} min, sin descansos`;
  return `${n} tramos de ${route.walk} min y ${n === 2 ? '1 descanso' : `${n - 1} descansos`}`;
}
