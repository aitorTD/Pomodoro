/** Contrato entre el cliente y el servidor. */
import type { RouteId } from './routes.ts';

export interface User {
  id: number;
  name: string;
  email: string;
}

/** Una ruta completada. El id lo genera el cliente para poder reenviar sin duplicar. */
export interface Hike {
  id: string;
  routeId: RouteId;
  startedAt: number;
  finishedAt: number;
}

export interface SessionResponse {
  user: User | null;
  hikes: Hike[];
}

export interface SyncResponse {
  hikes: Hike[];
  rejected: string[];
}

export type Field = 'name' | 'email' | 'password';

export interface ErrorResponse {
  error: string;
  field?: Field;
}
