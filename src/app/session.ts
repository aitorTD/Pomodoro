/**
 * Cuenta y rutas completadas. Todo se guarda primero en el dispositivo; si hay
 * sesión se envía al servidor, y lo que no salga a la primera queda en cola.
 */
import { computed, signal } from '@preact/signals';
import type { ErrorResponse, Field, Hike, LookResponse, SessionResponse, SyncResponse, User } from '../../shared/api.ts';
import { ROUTES } from '../../shared/routes.ts';
import type { RouteId } from '../../shared/routes.ts';
import { timelineOf } from '../../shared/timeline.ts';
import { adopt, dress, hasUnsentLook, look, setUnsent } from './look.ts';
import { load, save } from './storage.ts';

/** Con `VITE_SIN_CUENTAS=1` se compila una versión sin servidor: las medallas viven en el dispositivo. */
export const accounts = import.meta.env.VITE_SIN_CUENTAS !== '1';

export class ApiError extends Error {
  readonly field: Field | undefined;
  readonly status: number;

  constructor(message: string, status: number, field?: Field) {
    super(message);
    this.status = status;
    this.field = field;
  }
}

async function call<T>(path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
  } catch {
    throw new ApiError('No hay conexión con el servidor. Revisa tu red y prueba otra vez.', 0);
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok || !data) {
    const { error, field } = (data ?? {}) as Partial<ErrorResponse>;
    throw new ApiError(error ?? 'Al servidor le ha dado una pájara. Prueba otra vez en un momento.', response.ok ? 0 : response.status, field);
  }
  return data as T;
}

export const user = signal<User | null>(load<User | null>('user', null));
/** Rutas que ya están en el servidor. */
const synced = signal<Hike[]>(load<Hike[]>('synced', []));
/** Rutas que solo están en este dispositivo. */
const pending = signal<Hike[]>(load<Hike[]>('pending', []));

export const hikes = computed<Hike[]>(() => {
  const seen = new Set(synced.value.map((h) => h.id));
  return [...synced.value, ...pending.value.filter((h) => !seen.has(h.id))];
});

export interface MedalRecord {
  count: number;
  first: number;
}

export const medals = computed(() => {
  const map = new Map<RouteId, MedalRecord>();
  for (const hike of hikes.value) {
    const record = map.get(hike.routeId);
    if (record) {
      record.count++;
      record.first = Math.min(record.first, hike.finishedAt);
    } else map.set(hike.routeId, { count: 1, first: hike.finishedAt });
  }
  return map;
});

function store(): void {
  save('user', user.value);
  save('synced', synced.value);
  save('pending', pending.value);
}

function open(session: SessionResponse): void {
  user.value = session.user;
  synced.value = session.hikes;
  store();
  // Manda lo último que haya tocado la persona; si no ha tocado nada, lo que tenga su cuenta.
  if (session.look && !hasUnsentLook()) adopt(session.look);
}

export async function register(name: string, email: string, password: string): Promise<void> {
  open(await call<SessionResponse>('/api/register', { name, email, password }));
  await sync();
}

export async function login(email: string, password: string): Promise<void> {
  open(await call<SessionResponse>('/api/login', { email, password }));
  await sync();
}

export async function logout(): Promise<void> {
  await sync();
  await call('/api/logout', {});
  user.value = null;
  synced.value = [];
  store();
}

/** Comprueba la sesión al arrancar. Sin conexión se sigue con lo guardado. */
export async function restore(): Promise<void> {
  if (!accounts) return;
  try {
    const session = await call<SessionResponse>('/api/session');
    if (session.user) open(session);
    else if (user.value) expire();
    await sync();
  } catch {
    // Ya se volverá a intentar al recuperar la conexión.
  }
}

export function record(hike: Hike): void {
  if (hikes.value.some((h) => h.id === hike.id)) return;
  pending.value = [...pending.value, hike];
  store();
  void sync();
}

let wearing = 0;

/** Cambia el aspecto y lo manda a la cuenta cuando la persona deja de probarse cosas. */
export function wear(change: Partial<typeof look.value>): void {
  dress(change);
  clearTimeout(wearing);
  wearing = window.setTimeout(() => void sync(), 1500);
}

/** Solo en la versión de pruebas: una medalla de cada, o ninguna. */
export function fakeMedals(all: boolean): void {
  if (!__PRUEBAS__) return;
  const now = Date.now();
  synced.value = [];
  pending.value = all ? ROUTES.map((route) => ({ id: crypto.randomUUID(), routeId: route.id, startedAt: now - timelineOf(route).total, finishedAt: now })) : [];
  store();
}

let syncing: Promise<void> | null = null;

export function sync(): Promise<void> {
  syncing ??= push().finally(() => (syncing = null));
  return syncing;
}

function expire(): void {
  // La sesión caducó: lo que se ve en pantalla pasa a ser local para no perderlo.
  pending.value = hikes.value;
  user.value = null;
  synced.value = [];
  store();
}

async function push(): Promise<void> {
  if (user.value && hasUnsentLook()) await pushLook();
  if (user.value && pending.value.length) await pushHikes();
}

async function pushLook(): Promise<void> {
  const sent = look.value;
  try {
    await call<LookResponse>('/api/look', { look: sent });
    // Si ha cambiado algo mientras tanto, queda pendiente el siguiente envío.
    if (look.value === sent) setUnsent(false);
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) expire();
  }
}

async function pushHikes(): Promise<void> {
  const sent = pending.value;
  try {
    const { hikes: saved } = await call<SyncResponse>('/api/hikes', { hikes: sent });
    const ids = new Set(sent.map((h) => h.id));
    synced.value = saved;
    pending.value = pending.value.filter((h) => !ids.has(h.id));
    store();
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) expire();
  }
}

window.addEventListener('online', () => void sync());
