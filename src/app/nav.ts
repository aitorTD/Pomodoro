/**
 * Navegación de app: pestañas, hojas que suben desde abajo y el botón «atrás»
 * del sistema, que cierra lo que haya encima en vez de salir de la página.
 */
import { batch, effect, signal } from '@preact/signals';
import type { RouteId } from '../../shared/routes.ts';

export type Tab = 'rutas' | 'pinta' | 'medallas' | 'cuenta';
export type Sheet =
  | { kind: 'auth'; mode: 'register' | 'login' }
  | { kind: 'exit' }
  | { kind: 'medal'; routeId: RouteId }
  | { kind: 'arrival'; routeId: RouteId; first: boolean };

export const tab = signal<Tab>('rutas');
export const sheet = signal<Sheet | null>(null);
/** Hay una ruta en pantalla. Lo actualiza quien cambia de escena. */
export const hiking = signal(false);
export const toast = signal<{ id: number; text: string } | null>(null);

let toastTimer = 0;
export function say(text: string): void {
  clearTimeout(toastTimer);
  toast.value = { id: Date.now(), text };
  toastTimer = window.setTimeout(() => (toast.value = null), 3600);
}

/** Lo que hace «atrás» cuando no hay hoja abierta y se está en ruta. */
let onHikeBack: () => void = () => {};
export function setHikeBack(handler: () => void): void {
  onHikeBack = handler;
}

/** Permite que la hoja abierta se cierre con su animación. */
let closeSheet: (() => void) | null = null;
export function setSheetCloser(handler: (() => void) | null): void {
  closeSheet = handler;
}

export function goBack(): void {
  if (sheet.value) {
    if (closeSheet) closeSheet();
    else sheet.value = null;
  } else if (hiking.value) onHikeBack();
  else if (tab.value !== 'rutas') tab.value = 'rutas';
}

let guarded = false;
let ignoring = false;

export function startNavigation(): void {
  window.addEventListener('popstate', () => {
    guarded = false;
    if (ignoring) {
      ignoring = false;
      return;
    }
    batch(goBack);
    guard();
  });
  effect(guard);
}

/** Mantiene una entrada de más en el historial mientras haya algo que cerrar. */
function guard(): void {
  const needed = sheet.value !== null || hiking.value || tab.value !== 'rutas';
  if (ignoring) return;
  if (needed && !guarded) {
    guarded = true;
    history.pushState({ pomontana: true }, '');
  } else if (!needed && guarded) {
    guarded = false;
    ignoring = true;
    history.back();
  }
}
