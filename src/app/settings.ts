import { effect, signal } from '@preact/signals';
import { load, save } from './storage.ts';

export interface Settings {
  sound: boolean;
  notify: boolean;
  autoResume: boolean;
  saver: boolean;
}

const defaults: Settings = { sound: true, notify: false, autoResume: true, saver: false };

export const settings = signal<Settings>({ ...defaults, ...load<Partial<Settings>>('settings', {}) });

export function change(patch: Partial<Settings>): void {
  settings.value = { ...settings.value, ...patch };
}

effect(() => save('settings', settings.value));
