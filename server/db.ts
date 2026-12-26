import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { StatementSync } from 'node:sqlite';
import type { Client } from '@libsql/client';

export type Value = string | number | null;

/** Lo mínimo que necesita la app, igual para un archivo local que para Turso. */
export interface Db {
  all<T>(sql: string, ...args: Value[]): Promise<T[]>;
  get<T>(sql: string, ...args: Value[]): Promise<T | undefined>;
  /** Ejecuta una sentencia y devuelve el id de la fila insertada. */
  run(sql: string, ...args: Value[]): Promise<number>;
  /** O se guardan todas o no se guarda ninguna. */
  batch(steps: { sql: string; args: Value[] }[]): Promise<void>;
  close(): void;
}

const TABLES = [
  `CREATE TABLE IF NOT EXISTS users (
    id            INTEGER PRIMARY KEY,
    email         TEXT NOT NULL UNIQUE,
    name          TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at    INTEGER NOT NULL
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS hikes (
    user_id     INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id          TEXT NOT NULL,
    route_id    TEXT NOT NULL,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS looks (
    user_id    INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    data       TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  ) STRICT`,
  `CREATE TABLE IF NOT EXISTS attempts (
    key      TEXT PRIMARY KEY,
    count    INTEGER NOT NULL,
    reset_at INTEGER NOT NULL
  ) STRICT`,
];

/** SQLite en un archivo del propio servidor, o en `:memory:` para las pruebas. */
export async function openLocal(path: string): Promise<Db> {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const file = new DatabaseSync(path);
  file.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 4000;');
  for (const table of TABLES) file.exec(table);

  const ready = new Map<string, StatementSync>();
  const prepare = (sql: string): StatementSync => {
    let statement = ready.get(sql);
    if (!statement) ready.set(sql, (statement = file.prepare(sql)));
    return statement;
  };
  return {
    all: async <T>(sql: string, ...args: Value[]) => prepare(sql).all(...args).map((row) => ({ ...row })) as T[],
    get: async <T>(sql: string, ...args: Value[]) => prepare(sql).get(...args) as T | undefined,
    run: async (sql, ...args) => Number(prepare(sql).run(...args).lastInsertRowid),
    batch: async (steps) => {
      file.exec('BEGIN');
      try {
        for (const { sql, args } of steps) prepare(sql).run(...args);
        file.exec('COMMIT');
      } catch (error) {
        file.exec('ROLLBACK');
        throw error;
      }
    },
    close: () => file.close(),
  };
}

/** Turso, para alojamientos sin disco propio como Vercel. */
export async function openTurso(client: Client): Promise<Db> {
  await client.batch(TABLES, 'write');
  const rows = async <T>(sql: string, args: Value[]): Promise<T[]> => {
    const result = await client.execute({ sql, args });
    return result.rows.map((row) => Object.fromEntries(result.columns.map((name) => [name, row[name]])) as T);
  };
  return {
    all: (sql, ...args) => rows(sql, args),
    get: async <T>(sql: string, ...args: Value[]) => (await rows<T>(sql, args))[0],
    run: async (sql, ...args) => Number((await client.execute({ sql, args })).lastInsertRowid ?? 0),
    batch: async (steps) => {
      if (steps.length) await client.batch(steps, 'write');
    },
    close: () => client.close(),
  };
}
