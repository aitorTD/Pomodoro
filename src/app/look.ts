/** Cómo va vestido el senderista. Se guarda aquí y, con cuenta, también en el servidor. */
import { signal } from '@preact/signals';
import { DEFAULT_LOOK, toLook } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import { load, save } from './storage.ts';

export const look = signal<Look>(toLook(load('look', DEFAULT_LOOK)));

/** Hay cambios que el servidor todavía no conoce. */
let unsent = load('look-pendiente', false);

export const hasUnsentLook = (): boolean => unsent;

export function setUnsent(value: boolean): void {
  unsent = value;
  save('look-pendiente', value || null);
}

/** Cambia algo del aspecto por decisión de la persona. */
export function dress(change: Partial<Look>): void {
  look.value = { ...look.value, ...change };
  save('look', look.value);
  setUnsent(true);
}

/** Toma el aspecto que tenía la cuenta. */
export function adopt(value: Look): void {
  look.value = toLook(value);
  save('look', look.value);
  setUnsent(false);
}
