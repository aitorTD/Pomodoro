import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import type { ScryptOptions } from 'node:crypto';
import type { Db } from './db.ts';

const PARAMS: ScryptOptions = { N: 2 ** 15, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
const KEY_LENGTH = 32;

function derive(password: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, KEY_LENGTH, PARAMS, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `${salt.toString('base64url')}.${key.toString('base64url')}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [salt, key] = stored.split('.');
  if (!salt || !key) return false;
  const expected = Buffer.from(key, 'base64url');
  const actual = await derive(password, Buffer.from(salt, 'base64url'));
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

/** El token viaja en la cookie; en la base de datos solo queda su huella. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('base64url');
}

/**
 * Límite de intentos. Se guarda en la base de datos porque puede haber varios
 * servidores a la vez; de cada clave solo queda su huella, no el correo ni la IP.
 */
export class RateLimiter {
  private readonly db: Db;
  private readonly name: string;
  private readonly max: number;
  private readonly windowMs: number;

  constructor(db: Db, name: string, max: number, windowMs: number) {
    this.db = db;
    this.name = name;
    this.max = max;
    this.windowMs = windowMs;
  }

  private key(who: string): string {
    return hashToken(`${this.name}|${who}`);
  }

  async blocked(who: string, now = Date.now()): Promise<boolean> {
    const hit = await this.db.get<{ count: number }>('SELECT count FROM attempts WHERE key = ? AND reset_at > ?', this.key(who), now);
    return !!hit && hit.count >= this.max;
  }

  async add(who: string, now = Date.now()): Promise<void> {
    await this.db.batch([
      { sql: 'DELETE FROM attempts WHERE reset_at <= ?', args: [now] },
      {
        sql: 'INSERT INTO attempts (key, count, reset_at) VALUES (?, 1, ?) ON CONFLICT (key) DO UPDATE SET count = count + 1',
        args: [this.key(who), now + this.windowMs],
      },
    ]);
  }

  async clear(who: string): Promise<void> {
    await this.db.run('DELETE FROM attempts WHERE key = ?', this.key(who));
  }
}
