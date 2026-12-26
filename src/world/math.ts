export const TAU = Math.PI * 2;

export const clamp = (x: number, lo: number, hi: number) => Math.min(Math.max(x, lo), hi);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Escalón suave entre a y b. Admite a > b para invertir la rampa. */
export function smooth(a: number, b: number, x: number): number {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Acercamiento exponencial, independiente de los fotogramas por segundo. */
export const damp = (from: number, to: number, rate: number, dt: number) =>
  lerp(from, to, 1 - Math.exp(-rate * dt));

/** Diferencia más corta entre dos ángulos. */
export function angleDelta(from: number, to: number): number {
  const d = (to - from) % TAU;
  return d > Math.PI ? d - TAU : d < -Math.PI ? d + TAU : d;
}

export const dampAngle = (from: number, to: number, rate: number, dt: number) =>
  from + angleDelta(from, to) * (1 - Math.exp(-rate * dt));

export type Rng = () => number;

export function rng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash(x: number, y: number): number {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Ruido de valor en dos dimensiones, de -1 a 1. */
export function noise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const top = lerp(hash(ix, iy), hash(ix + 1, iy), ux);
  const bottom = lerp(hash(ix, iy + 1), hash(ix + 1, iy + 1), ux);
  return lerp(top, bottom, uy) * 2 - 1;
}
