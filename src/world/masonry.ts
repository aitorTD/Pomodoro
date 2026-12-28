/** Carpintería y albañilería: las piezas con las que se levantan las paradas. */
import * as THREE from 'three';
import { blend, Sculpt } from './geo.ts';
import type { Vec3 } from './geo.ts';
import type { Stuff } from './brush.ts';
import { lerp, noise, TAU } from './math.ts';
import { cutEnd } from './props.ts';

type Paint = THREE.ColorRepresentation;

export const WOOD = '#a07d60';
export const WOOD_LIGHT = '#c9a47d';
export const WOOD_DARK = '#7a5c47';
export const STONE = '#9b9fa4';
export const STONE_LIGHT = '#cfcfc8';
export const CREAM = '#f7f0df';
export const IRON = '#4a5160';
export const MOSS = '#95a25f';
const GLOW = '#f6d98c';

/** Paño de pared mirando a +z, con su hastial si `rise` es mayor que cero; `lean` lo sube hacia un lado. */
export function wall(s: Sculpt, w: number, h: number, paint: Paint, high: Paint, stuff: Stuff, place: { at: Vec3; yaw?: number; rise?: number; lean?: number }): void {
  const { at, yaw = 0, rise = 0, lean = 0 } = place;
  s.sheet(Math.max(2, Math.round(w / 0.9) * 2), Math.max(3, Math.round(h / 0.4)), (u, v) => {
    const x = (u - 0.5) * w;
    return [x, v * (h + rise * (1 - Math.abs(u - 0.5) * 2) + (lean > 0 ? lean * u : -lean * (1 - u))), 0];
  }, (_u, v) => blend(paint, high, v), { at, rot: [0, yaw, 0], single: true, stuff });
}

/**
 * Faldón de tejado, teja a teja. `curva` son tejas árabes; `laja`, losas de
 * pizarra o tablillas. Baja hacia +z desde el caballete, con +y hacia fuera.
 */
function scales(w: number, len: number, kind: 'curva' | 'laja', tones: readonly string[], s: Sculpt): THREE.BufferGeometry {
  const { random } = s;
  const position: number[] = [];
  const tint: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  const curved = kind === 'curva';
  const [pitch, step] = curved ? [0.25, 0.4] : [0.4, 0.3];
  const rows = Math.round(len / step);
  const cols = Math.max(2, Math.round(w / pitch));
  const [dx, dz] = [w / cols, len / rows];
  const vertex = (x: number, y: number, z: number, shade: number) => {
    position.push(x, y, z);
    tint.push(c.r * shade, c.g * shade, c.b * shade);
    return position.length / 3 - 1;
  };
  for (let r = 0; r < rows; r++) {
    const odd = !curved && r % 2 ? 0.5 : 0;
    for (let i = 0; i < cols + (odd ? 1 : 0); i++) {
      c.set(tones[Math.floor(random() * tones.length)]!).multiplyScalar(0.92 + random() * 0.16);
      const x0 = Math.max(-w / 2, -w / 2 + (i - odd) * dx);
      const x1 = Math.min(w / 2, -w / 2 + (i + 1 - odd) * dx);
      const z0 = r * dz - dz * 0.12;
      const z1 = (r + 1) * dz + dz * 0.14 + (random() - 0.5) * (curved ? 0.03 : 0.07);
      const lift = 0.055 + random() * 0.018;
      if (curved) {
        const m = (x0 + x1) / 2;
        const k = 5;
        const up: number[] = [];
        const low: number[] = [];
        for (let j = 0; j < k; j++) {
          const a = (j / (k - 1)) * Math.PI;
          const [px, py] = [m - Math.cos(a) * dx * 0.44, Math.sin(a) * dx * 0.42];
          up.push(vertex(px, py * 0.86, z0, 0.86));
          low.push(vertex(px, py + lift, z1, 1.06));
        }
        for (let j = 0; j < k - 1; j++) index.push(up[j]!, low[j]!, low[j + 1]!, up[j]!, low[j + 1]!, up[j + 1]!);
        const lip = low.map((_, j) => vertex(position[low[j]! * 3]!, position[low[j]! * 3 + 1]! - 0.001, z1, 0.62));
        const mid = vertex(m, 0.01, z1 - 0.03, 0.4);
        for (let j = 0; j < k - 1; j++) index.push(lip[j]!, mid, lip[j + 1]!);
      } else {
        const g = 0.012;
        const [a, b] = [x0 + g, x1 - g];
        const tilt = (random() - 0.5) * 0.02;
        const q = [vertex(a, 0.008, z0, 0.86), vertex(b, 0.008, z0, 0.86), vertex(a, lift + tilt, z1, 1.05), vertex(b, lift - tilt, z1, 1.05)];
        index.push(q[0]!, q[2]!, q[1]!, q[1]!, q[2]!, q[3]!);
        const e = [vertex(a, lift + tilt, z1, 0.7), vertex(b, lift - tilt, z1, 0.7), vertex(a, -0.01, z1, 0.55), vertex(b, -0.01, z1, 0.55)];
        index.push(e[0]!, e[2]!, e[1]!, e[1]!, e[2]!, e[3]!);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  return geo;
}

export interface RoofOptions {
  /** Ancho de la casa y fondo a lo largo del caballete. */
  w: number;
  d: number;
  /** Altura del alero. */
  h: number;
  pitch: number;
  kind: 'curva' | 'laja';
  tones: readonly string[];
  wood?: Paint;
  over?: number;
  /** Vuelo por delante y por detrás. */
  eave?: number;
  /** Solo un faldón: 1 cae hacia +x, -1 hacia -x. */
  only?: 1 | -1;
}

const euler = new THREE.Euler();
const basis = new THREE.Matrix4();
const slopeRot = (side: number, pitch: number): Vec3 => {
  const [c, n] = [Math.cos(pitch), Math.sin(pitch)];
  basis.makeBasis(new THREE.Vector3(0, 0, -side), new THREE.Vector3(side * n, c, 0), new THREE.Vector3(side * c, -n, 0));
  euler.setFromRotationMatrix(basis);
  return [euler.x, euler.y, euler.z];
};

/** Tejado a dos aguas con tablero, cabios, tapajuntas y caballete. */
export function roof(s: Sculpt, { w, d, h, pitch, kind, tones, wood = WOOD_DARK, over = 0.42, eave = 0.36, only }: RoofOptions): void {
  const span = only ? w : w / 2;
  const top = h + span * Math.tan(pitch);
  const len = span / Math.cos(pitch) + over;
  const ridge = only ? -only * (w / 2) : 0;
  const long = d + eave * 2;
  for (const side of only ? [only] : [1, -1]) {
    const rot = slopeRot(side, pitch);
    const along = (t: number, out: number): Vec3 => [ridge + side * (t * Math.cos(pitch) + out * Math.sin(pitch)), top - t * Math.sin(pitch) + out * Math.cos(pitch), 0];
    s.slab([long - 0.06, 0.07, len], wood, { at: along(len / 2, 0.05), rot, stuff: 'madera' }, 0.012);
    s.add(scales(long, len + 0.05, kind, tones, s), '#ffffff', { at: along(0, 0.1), rot, stuff: 'teja' });
    // Cabios que asoman bajo el alero y tablas de remate en los hastiales.
    const n = Math.round(d / 0.62);
    for (let i = 0; i <= n; i++) s.slab([0.08, 0.1, over + 0.25], wood, { at: [along(len - over * 0.55, -0.035)[0], along(len - over * 0.55, -0.035)[1], lerp(-d / 2 + 0.06, d / 2 - 0.06, i / n)], rot, stuff: 'madera' }, 0.01);
    for (const z of [-1, 1]) {
      const at = along(len / 2 - 0.01, 0.045);
      s.slab([0.05, 0.17, len + 0.03], blend(wood, '#ffffff', 0.12), { at: [at[0], at[1], z * (long / 2)], rot, stuff: 'madera' }, 0.012);
    }
  }
  const caps = Math.round(long / 0.44);
  for (let i = 0; i < caps; i++) {
    const z = lerp(-long / 2 + 0.2, long / 2 - 0.2, i / (caps - 1));
    const tone = tones[Math.floor(s.random() * tones.length)]!;
    if (kind === 'curva') s.add(new THREE.CylinderGeometry(0.15, 0.165, 0.5, 8, 1, true, 0, Math.PI), tone, { at: [ridge, top + 0.12, z], rot: [Math.PI / 2, 0, -Math.PI / 2 + (only ? only * 0.2 : 0)], scale: [1, 1, 0.8], stuff: 'teja' });
    else for (const k of [-1, 1]) s.slab([0.26, 0.045, 0.47], tone, { at: [ridge + k * 0.105, top + 0.2 - 0.105 * Math.tan(pitch), z], rot: [0, 0, -k * pitch], stuff: 'teja' }, 0.014, 0.006);
  }
}

export interface OpeningStyle {
  trim: Paint;
  /** Contraventanas; `cruz` les pinta el aspa blanca de los refugios. */
  shutters?: Paint;
  cruz?: Paint;
  flowers?: Paint;
  stone?: boolean;
}

/** Ventana con marco, cruceta, alféizar y, si se piden, contraventanas y geranios. */
export function windowAt(s: Sculpt, x: number, y: number, z: number, w: number, h: number, { trim, shutters, cruz, flowers, stone }: OpeningStyle, yaw = 0): void {
  const o = new Sculpt(Math.round(x * 31 + y * 17 + 90)).of('madera');
  o.sheet(3, 4, (u, v) => [(u - 0.5) * w, (v - 0.5) * h, 0.012], (u, v) => blend('#e7a95a', GLOW, 0.25 + v * 0.5 + (0.5 - Math.abs(u - 0.5)) * 0.6), { single: true, stuff: 'luz' });
  const t = 0.075;
  for (const k of [-1, 1]) {
    o.slab([t, h + t * 2, 0.09], trim, { at: [k * (w / 2 + t / 2), 0, 0.03] }, 0.012);
    o.slab([w, t, 0.09], trim, { at: [0, k * (h / 2 + t / 2), 0.03] }, 0.012);
  }
  o.slab([0.036, h, 0.04], trim, { at: [0, 0, 0.025] }, 0.008);
  o.slab([w, 0.032, 0.038], trim, { at: [0, h * 0.12, 0.024] }, 0.008);
  o.slab([w + 0.34, 0.075, 0.2], stone ? STONE_LIGHT : trim, { at: [0, -h / 2 - t - 0.02, 0.07], ...(stone && { stuff: 'piedra' as const }) }, 0.016);
  if (stone) o.slab([w + 0.4, 0.17, 0.13], STONE_LIGHT, { at: [0, h / 2 + t + 0.07, 0.02], stuff: 'piedra' }, 0.02, 0.01);
  if (shutters) {
    const sw = w * 0.52;
    for (const k of [-1, 1]) {
      const cx = k * (w / 2 + t + sw / 2 + 0.03);
      const turn = -k * 0.2;
      for (let i = 0; i < 3; i++) o.slab([sw / 3 - 0.008, h + 0.08, 0.035], blend(shutters, i % 2 ? '#ffffff' : '#000000', 0.06), { at: [cx + ((i - 1) * sw) / 3, 0, 0.05 + Math.abs(i - 1) * 0.004], rot: [0, turn, 0] }, 0.008);
      if (cruz) {
        const long = Math.hypot(sw, h) * 0.86;
        for (const q of [-1, 1]) o.slab([0.055, long, 0.012], cruz, { at: [cx, 0, 0.078], rot: [0, turn, q * Math.atan2(sw, h)], stuff: 'cal' }, 0.004);
      } else for (const q of [-1, 1]) o.slab([sw - 0.03, 0.05, 0.018], blend(shutters, '#000000', 0.12), { at: [cx, q * h * 0.32, 0.077], rot: [0, turn, 0] }, 0.006);
    }
  }
  if (flowers) {
    o.slab([w + 0.12, 0.14, 0.16], '#b9745a', { at: [0, -h / 2 - 0.02, 0.2], top: '#d79572', stuff: 'teja' }, 0.02);
    for (let i = 0; i < 4; i++) {
      const fx = ((i - 1.5) / 4) * (w + 0.1);
      o.leaf({ at: [fx, -h / 2 + 0.1, 0.22], normal: [0, 0.6, 1], size: 0.13, turn: i, color: '#7fa262', kind: 'heath' });
      o.leaf({ at: [fx + 0.03, -h / 2 + 0.16, 0.26], normal: [0, 0.8, 1], size: 0.1, turn: i * 2, color: flowers, kind: 'blossom' });
    }
  }
  s.include(o.build({ cells: 26, ground: false }), { at: [x, y, z], rot: [0, yaw, 0] });
}

/** Puerta de tablas con herrajes, marco, escalón y farol. */
export function doorAt(s: Sculpt, x: number, z: number, w: number, h: number, paint: Paint, { trim, stone, lamp = true }: { trim: Paint; stone?: boolean; lamp?: boolean }, yaw = 0, y = 0): void {
  const o = new Sculpt(Math.round(x * 13 + z * 7 + 50)).of('madera');
  const n = 5;
  for (let i = 0; i < n; i++) o.slab([w / n - 0.008, h, 0.05], blend(paint, i % 2 ? '#ffffff' : '#000000', 0.05 + (i % 3) * 0.02), { at: [((i + 0.5) / n - 0.5) * w, h / 2, 0.03] }, 0.01);
  for (const q of [0.2, 0.78]) {
    o.slab([w * 0.72, 0.055, 0.02], IRON, { at: [-w * 0.12, h * q, 0.066], stuff: 'metal' }, 0.008);
    o.ball(0.03, IRON, { at: [w * 0.24, h * q, 0.075], stuff: 'metal' }, 6);
  }
  o.ring(0.05, 0.013, '#d9b25c', { at: [w * 0.34, h * 0.48, 0.08], stuff: 'metal' });
  if (stone) {
    for (const k of [-1, 1]) for (let i = 0; i < 5; i++) o.slab([i % 2 ? 0.2 : 0.28, h / 5 - 0.012, 0.13], blend(STONE_LIGHT, STONE, (i % 3) * 0.28), { at: [k * (w / 2 + (i % 2 ? 0.1 : 0.14)), ((i + 0.5) * h) / 5, 0.03], stuff: 'piedra' }, 0.02, 0.012);
    o.slab([w + 0.62, 0.24, 0.16], STONE_LIGHT, { at: [0, h + 0.12, 0.03], stuff: 'piedra' }, 0.03, 0.014);
  } else {
    for (const k of [-1, 1]) o.slab([0.1, h + 0.1, 0.11], trim, { at: [k * (w / 2 + 0.05), h / 2 + 0.02, 0.03] }, 0.014);
    o.slab([w + 0.26, 0.12, 0.13], trim, { at: [0, h + 0.06, 0.035] }, 0.014);
  }
  o.slab([w + 0.5, 0.13, 0.42], STONE_LIGHT, { at: [0, 0.05, 0.26], stuff: 'piedra' }, 0.025, 0.012);
  if (lamp) {
    const lx = w / 2 + 0.36;
    o.limb([[lx, h + 0.02, 0.02], [lx, h + 0.1, 0.12], [lx, h + 0.04, 0.2]], [0.014, 0.012, 0.01], IRON, { sides: 5, steps: 2, stuff: 'metal' });
    o.tube(0.055, 0.045, 0.15, '#ffe39a', { at: [lx, h - 0.1, 0.2], stuff: 'luz' }, 8);
    o.cone(0.085, 0.08, IRON, { at: [lx, h + 0.01, 0.2], stuff: 'metal' }, 8);
    o.tube(0.06, 0.05, 0.025, IRON, { at: [lx, h - 0.19, 0.2], stuff: 'metal' }, 8);
  }
  s.include(o.build({ cells: 30, ground: false }), { at: [x, y, z], rot: [0, yaw, 0] });
}

/** Chimenea de piedra con su sombrerete. Devuelve por dónde sale el humo. */
export function chimney(s: Sculpt, at: Vec3, w: number, h: number, paint: Paint = STONE, high: Paint = STONE_LIGHT, stuff: Stuff = 'muro'): Vec3 {
  s.box([w, h, w], paint, { at: [at[0], at[1] + h / 2, at[2]], top: high, stuff });
  s.slab([w + 0.14, 0.09, w + 0.14], high, { at: [at[0], at[1] + h, at[2]], stuff: 'piedra' }, 0.02, 0.008);
  for (const [i, k] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) s.slab([0.1, 0.17, 0.1], paint, { at: [at[0] + i * w * 0.4, at[1] + h + 0.12, at[2] + k * w * 0.4], stuff: 'piedra' }, 0.012);
  s.slab([w + 0.2, 0.06, w + 0.2], paint, { at: [at[0], at[1] + h + 0.23, at[2]], rot: [0.02, 0.06, 0.03], stuff: 'piedra' }, 0.018, 0.01);
  return [at[0], at[1] + h + 0.32, at[2]];
}

export interface HouseOptions {
  w: number;
  d: number;
  h: number;
  pitch: number;
  wall: Paint;
  wallTop: Paint;
  stuff: Stuff;
  roof: 'curva' | 'laja';
  tones: readonly string[];
  door: Paint;
  style: OpeningStyle;
  /** Zócalo de piedra. */
  base?: number;
  quoins?: boolean;
  attic?: boolean;
}

/** Casa a dos aguas con la puerta hacia +z. */
export function house({ w, d, h, pitch, wall: low, wallTop, stuff, roof: kind, tones, door, style, base = 0.5, quoins, attic }: HouseOptions): { geo: THREE.BufferGeometry; smoke: Vec3 } {
  const s = new Sculpt(Math.round(w * 10 + d));
  const rise = (w / 2) * Math.tan(pitch);
  for (const z of [1, -1]) wall(s, w, h, low, wallTop, stuff, { at: [0, 0, (z * d) / 2], yaw: z > 0 ? 0 : Math.PI, rise });
  for (const x of [1, -1]) wall(s, d, h, low, wallTop, stuff, { at: [(x * w) / 2, 0, 0], yaw: (x * Math.PI) / 2 });
  if (base) {
    // Zócalo de mampuestos colocados uno a uno.
    const run = (length: number, place: (t: number) => [Vec3, number]) => {
      let t = 0;
      while (t < length - 0.05) {
        const k = Math.min(length - t, 0.34 + s.random() * 0.3);
        for (let r = 0; r < 2; r++) {
          const [at, yaw] = place(t + k / 2);
          s.slab([k - 0.02, base / 2 - 0.012, 0.16], blend(STONE, STONE_LIGHT, s.random()), { at: [at[0], (r + 0.5) * (base / 2) - 0.02, at[2]], rot: [0, yaw, 0], stuff: 'piedra' }, 0.028, 0.012);
        }
        t += k;
      }
    };
    run(w + 0.1, (t) => [[t - (w + 0.1) / 2, 0, d / 2 + 0.03], 0]);
    run(d + 0.1, (t) => [[w / 2 + 0.03, 0, (d + 0.1) / 2 - t], Math.PI / 2]);
    run(d + 0.1, (t) => [[-w / 2 - 0.03, 0, t - (d + 0.1) / 2], -Math.PI / 2]);
  }
  if (quoins) {
    for (const x of [-1, 1]) {
      const n = Math.floor((h - base) / 0.34);
      for (let i = 0; i < n; i++) s.slab([i % 2 ? 0.52 : 0.36, 0.32, i % 2 ? 0.36 : 0.52], blend(STONE_LIGHT, '#ffffff', s.random() * 0.3), { at: [x * (w / 2 - (i % 2 ? 0.2 : 0.12)), base + 0.17 + i * 0.34, d / 2 - (i % 2 ? 0.12 : 0.2)], stuff: 'piedra' }, 0.03, 0.012);
    }
  }
  doorAt(s, 0, d / 2, w > 5 ? 0.9 : 0.78, 1.56, door, { trim: style.trim, ...(style.stone && { stone: true }) });
  for (const x of [-1, 1]) if (w * 0.32 > 0.9) windowAt(s, x * w * 0.325, h * 0.58, d / 2, 0.62, 0.72, style);
  windowAt(s, w / 2, h * 0.58, 0, 0.62, 0.72, style, Math.PI / 2);
  windowAt(s, -w / 2, h * 0.58, 0, 0.62, 0.72, style, -Math.PI / 2);
  if (attic) {
    const y = h + rise * 0.38;
    s.turned([[0.001, 0.03], [0.3, 0.03]], GLOW, { at: [0, y, d / 2], rot: [Math.PI / 2, 0, 0], stuff: 'luz' }, 20);
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * TAU;
      s.slab([0.17, 0.15, 0.13], blend(STONE_LIGHT, STONE, (i % 3) * 0.3), { at: [Math.cos(a) * 0.38, y + Math.sin(a) * 0.38, d / 2 + 0.03], rot: [0, 0, a - Math.PI / 2], stuff: 'piedra' }, 0.02, 0.008);
    }
    s.slab([0.035, 0.6, 0.05], style.trim, { at: [0, y, d / 2 + 0.05], stuff: 'madera' }, 0.008).slab([0.6, 0.035, 0.05], style.trim, { at: [0, y, d / 2 + 0.05], stuff: 'madera' }, 0.008);
  }
  roof(s, { w, d, h, pitch, kind, tones });
  const smoke = chimney(s, [-w * 0.27, h + rise * 0.34, -d * 0.18], 0.44, rise * 0.72 + 0.35);
  // Verdín en lo bajo y a la sombra del alero.
  s.wash(MOSS, (x, y, z, up) => Math.max(0, 0.5 - y) * 0.7 * (0.5 + noise(x * 3, z * 3)) + (up > 0.5 && y > h ? Math.max(0, noise(x * 1.7, z * 1.7) - 0.25) * 0.5 : 0));
  return { geo: s.build({ cells: 58 }), smoke };
}

/** Pasa un punto del espacio de una pieza girada al espacio de la parada. */
export const turned = (p: Vec3, x: number, z: number, yaw: number): Vec3 => [
  x + p[0] * Math.cos(yaw) + p[2] * Math.sin(yaw),
  p[1],
  z - p[0] * Math.sin(yaw) + p[2] * Math.cos(yaw),
];

/** Tronco para sentarse, con la corteza, los cortes y dos cuñas de piedra. */
export function logSeat(s: Sculpt, x: number, z: number, yaw: number, length = 1.7, bare = false): void {
  const o = new Sculpt(Math.round(x * 100 + z * 10)).of('corteza');
  const l = length / 2;
  o.limb([[-l, 0.25, 0], [-l * 0.3, 0.255, 0.015], [l * 0.4, 0.245, -0.01], [l, 0.25, 0]], [0.265, 0.245, 0.25, 0.24], '#8f7560', { sides: 16, steps: 4, rough: 0.1 });
  cutEnd(o, 0.262, [-l - 0.068, 0.25, 0], [0, -Math.PI / 2, 0]);
  cutEnd(o, 0.238, [l + 0.063, 0.25, 0], [0, Math.PI / 2, 0]);
  // La parte de arriba está alisada de tanto sentarse.
  o.sheet(8, 3, (u, v) => {
    const a = (v - 0.5) * 1.1;
    return [(u - 0.5) * length * 0.74, 0.25 + Math.cos(a) * 0.258, Math.sin(a) * 0.262];
  }, (u, v) => blend('#a98566', '#d8b48c', 1 - Math.abs(v - 0.5) * 2 + noise(u * 9, v * 3) * 0.3), { single: true, stuff: 'madera' });
  o.limb([[l * 0.6, 0.36, 0.16], [l * 0.66, 0.46, 0.3], [l * 0.7, 0.5, 0.34]], [0.05, 0.04, 0.025], '#8f7560', { sides: 6, steps: 1 });
  for (const k of [-0.6, 0.6]) for (const q of [-1, 1]) o.rock(0.13, STONE, { at: [l * k, 0.05, q * 0.25], rot: [0, k * q * 3, 0], scale: [1.2, 0.8, 1], top: STONE_LIGHT }, 0);
  o.wash(bare ? '#f3f7fa' : MOSS, (px, y, pz) => Math.max(0, 0.32 - y) * 1.6 * (0.6 + noise(px * 4, pz * 6) * 0.8));
  if (!bare) {
    o.leaf({ at: [-l * 0.8, 0.12, 0.34], normal: [0, 1, 0.2], size: 0.16, color: '#a9b466', kind: 'grass' });
    o.leaf({ at: [l * 0.85, 0.11, -0.32], normal: [0, 1, 0], size: 0.15, color: '#9dab60', kind: 'grass' });
  }
  s.include(o.build({ cells: 36 }), { at: [x, 0, z], rot: [0, yaw, 0] });
}

/** Banco de tablas con patas de hierro. */
export function bench(s: Sculpt, x: number, z: number, yaw: number, paint: Paint = WOOD_LIGHT): void {
  const b = new Sculpt(Math.round(x * 50 + z)).of('madera');
  for (let i = 0; i < 4; i++) b.slab([1.75, 0.055, 0.115], blend(paint, i % 2 ? '#ffffff' : WOOD, 0.14 + b.random() * 0.12), { at: [0, 0.47 + Math.abs(i - 1.5) * 0.006, -0.19 + i * 0.13], rot: [0, (b.random() - 0.5) * 0.008, 0] }, 0.012, 0.004);
  for (let i = 0; i < 3; i++) b.slab([1.75, 0.115, 0.045], blend(paint, i % 2 ? '#ffffff' : WOOD, 0.12 + b.random() * 0.12), { at: [0, 0.68 + i * 0.145, -0.275 - i * 0.026], rot: [-0.17, 0, (b.random() - 0.5) * 0.008] }, 0.012, 0.004);
  for (const dx of [-0.7, 0.7]) {
    b.of('metal');
    b.limb([[dx, 0.0, 0.3], [dx, 0.3, 0.24], [dx, 0.43, 0.2], [dx, 0.435, -0.24], [dx, 0.62, -0.31], [dx, 1.05, -0.385]], [0.03, 0.028, 0.026, 0.026, 0.026, 0.02], IRON, { sides: 6, steps: 3 });
    b.limb([[dx, 0.0, -0.34], [dx, 0.24, -0.25], [dx, 0.42, -0.16]], [0.03, 0.028, 0.026], IRON, { sides: 6, steps: 2 });
    b.limb([[dx, 0.66, -0.31], [dx, 0.72, -0.06], [dx, 0.68, 0.22], [dx, 0.45, 0.24]], [0.02, 0.024, 0.024, 0.02], IRON, { sides: 6, steps: 3 });
    for (const q of [0.3, -0.34]) b.slab([0.1, 0.03, 0.12], IRON, { at: [dx, 0.012, q] }, 0.01);
    for (let i = 0; i < 4; i++) b.ball(0.012, '#6d7480', { at: [dx, 0.503, -0.19 + i * 0.13] }, 5);
  }
  b.leaf({ at: [-0.66, 0.1, 0.36], normal: [0, 1, 0], size: 0.13, color: '#a9b466', kind: 'grass' });
  b.leaf({ at: [0.74, 0.1, -0.36], normal: [0, 1, 0], size: 0.14, color: '#9dab60', kind: 'grass' });
  s.include(b.build({ cells: 40 }), { at: [x, 0, z], rot: [0, yaw, 0] });
}

/** Corro de piedras con leña a medio quemar y ceniza. */
export function campfire(s: Sculpt, x: number, z: number): void {
  const o = new Sculpt(33);
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * TAU;
    const r = 0.13 + o.random() * 0.06;
    o.rock(r, STONE, { at: [Math.cos(a) * 0.54, r * 0.5, Math.sin(a) * 0.54], rot: [0, a, 0], scale: [1, 0.86, 1.15], top: STONE_LIGHT }, 0);
  }
  o.of('musgo').ball(0.44, '#5d5450', { at: [0, -0.02, 0], scale: [1, 0.16, 1], top: '#8a7f78' }, 12);
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.3;
    o.limb([[Math.cos(a) * 0.42, 0.04, Math.sin(a) * 0.42], [Math.cos(a) * 0.16, 0.24, Math.sin(a) * 0.16], [-Math.cos(a) * 0.06, 0.42, -Math.sin(a) * 0.06]], [0.062, 0.055, 0.035], '#8a6c55', { sides: 7, steps: 2, rough: 0.12, stuff: 'corteza' });
  }
  for (let i = 0; i < 7; i++) o.rock(0.045, '#e2703a', { at: [Math.cos(i * 2.4) * 0.18, 0.07, Math.sin(i * 2.4) * 0.18], top: '#ffbf5e', stuff: 'luz' }, -1);
  // Hollín en la cara de dentro.
  o.wash('#3a3336', (px, y, pz) => Math.max(0, 0.56 - Math.hypot(px, pz)) * 1.5 * (y > 0.03 ? 0.75 : 0.3));
  s.include(o.build({ cells: 40 }), { at: [x, 0, z] });
}

/** Cerca de rollizos atados con cuerda. */
export function railing(s: Sculpt, x: number, z0: number, z1: number): void {
  const n = Math.round((z1 - z0) / 1.6);
  s.of('madera');
  for (let i = 0; i <= n; i++) {
    const z = lerp(z0, z1, i / n);
    const lean = (s.random() - 0.5) * 0.05;
    s.limb([[x, -0.15, z], [x + lean, 0.5, z], [x + lean * 1.6, 1.12, z + lean]], [0.085, 0.075, 0.07], WOOD, { sides: 8, steps: 2, rough: 0.08, top: WOOD_LIGHT });
    s.ball(0.07, WOOD_LIGHT, { at: [x + lean * 1.6, 1.13, z + lean], scale: [1, 0.45, 1] }, 8);
    for (const y of [0.52, 0.94]) for (const k of [-1, 0, 1]) s.ring(0.083, 0.012, '#d8c79c', { at: [x + lean, y + k * 0.022, z], rot: [Math.PI / 2 + 0.12, 0, 0], stuff: 'paja' });
  }
  for (const [y, off] of [[0.52, 0.07], [0.94, 0.07]] as const) {
    for (let i = 0; i < n; i++) {
      const [a, b] = [lerp(z0, z1, i / n) - 0.12, lerp(z0, z1, (i + 1) / n) + 0.12];
      s.limb([[x - off, y, a], [x - off - 0.012, y - 0.02 - s.random() * 0.02, (a + b) / 2], [x - off, y + (s.random() - 0.5) * 0.03, b]], [0.05, 0.047, 0.043], blend(WOOD_LIGHT, WOOD, s.random() * 0.5), { sides: 7, steps: 3, rough: 0.07 });
    }
  }
}

/** Leña apilada, con los cortes a la vista. */
export function woodpile(s: Sculpt, x: number, z: number, yaw: number, rows = 4, wide = 6): void {
  const o = new Sculpt(71).of('corteza');
  for (let row = 0; row < rows; row++) {
    for (let i = 0; i < wide - row; i++) {
      const r = 0.125 + o.random() * 0.03;
      const at: Vec3 = [(i - (wide - row - 1) / 2) * 0.29, 0.14 + row * 0.25, (o.random() - 0.5) * 0.1];
      o.limb([[at[0], at[1], at[2] - 0.42], [at[0], at[1], at[2] + 0.42]], [r, r * 0.96], blend('#8c705b', '#a78a72', o.random()), { sides: 9, steps: 1, rough: 0.1 });
      cutEnd(o, r * 0.96, [at[0], at[1], at[2] + 0.42 + r * 0.26], [0, 0, 0]);
    }
  }
  for (const k of [-1, 1]) o.limb([[k * (wide * 0.15 + 0.04), 0, 0.2], [k * (wide * 0.15 + 0.1), 0.95, 0.2]], [0.045, 0.035], WOOD_DARK, { sides: 6, steps: 1, stuff: 'madera' });
  s.include(o.build({ cells: 40 }), { at: [x, 0, z], rot: [0, yaw, 0] });
}

/** Tienda de lona de dos aguas, con vientos, clavijas y la puerta recogida. */
export function tent(s: Sculpt, x: number, z: number, yaw: number, main: string, light: string): void {
  const t = new Sculpt(44).of('tela');
  const [w, h, d] = [1.3, 1.62, 1.35];
  const sag = (u: number, v: number) => Math.sin(u * Math.PI) * 0.07 * Math.sin(v * Math.PI) + Math.sin(u * 19) * 0.012 * v;
  for (const side of [-1, 1]) {
    t.sheet(12, 9, (u, v) => {
      const k = v * 1.05;
      const drop = Math.sin(u * Math.PI) * 0.06 * (1 - v);
      return [side * (k * w - sag(u, v)), h * (1 - k) - drop + 0.03, lerp(d, -d, u)];
    }, (u, v) => blend(v > 0.93 ? '#ffffff' : light, main, v * 0.9 + noise(u * 5, v * 4) * 0.2));
    // Solapa delantera recogida y atada.
    t.sheet(7, 8, (u, v) => {
      const open = lerp(0.12, 0.5, Math.sin(v * 2.6)) + 0.1 * (1 - v);
      const px = lerp(w * v, w * v * (1 - open), u);
      return [side * px, h * (1 - v) + 0.02, d + 0.012 + Math.sin(u * 9) * 0.03 * v];
    }, (u) => blend(main, light, 0.3 + Math.sin(u * 9) * 0.3));
    t.limb([[side * w * 0.52, 0.72, d + 0.03], [side * w * 0.6, 0.66, d + 0.09], [side * w * 0.66, 0.74, d + 0.03]], [0.014, 0.018, 0.014], CREAM, { sides: 5, steps: 3 });
    for (const [px, py, pz, ex, ez] of [[w * 0.55, 0.72, d * 0.72, w * 1.62, d * 1.2], [w * 0.55, 0.72, -d * 0.72, w * 1.62, -d * 1.2]] as const) {
      t.limb([[side * px, py, pz], [side * ex, 0.04, ez]], [0.009, 0.009], '#efe3c4', { sides: 4, steps: 1 });
      t.limb([[side * (ex - 0.03), 0.14, ez], [side * (ex + 0.05), -0.06, ez]], [0.02, 0.012], WOOD_LIGHT, { sides: 5, steps: 1, stuff: 'madera' });
    }
  }
  // Fondo, suelo, palos y el viento de delante.
  t.sheet(6, 6, (u, v) => [(u - 0.5) * 2 * w * v, h * (1 - v) + 0.01, -d + 0.02], (_u, v) => blend(main, '#5a4650', 0.35 + v * 0.2));
  t.slab([w * 1.9, 0.03, d * 1.96], '#5d6a62', { at: [0, 0.015, 0] }, 0.01);
  for (const pz of [d, -d]) t.limb([[0, 0, pz + 0.03], [0, h + 0.16, pz + 0.03]], [0.03, 0.026], WOOD_LIGHT, { sides: 7, steps: 1, stuff: 'madera' });
  t.limb([[0, h + 0.1, d + 0.03], [0, 0.03, d + 1.5]], [0.009, 0.009], '#efe3c4', { sides: 4, steps: 1 });
  t.limb([[0, 0.14, d + 1.47], [0, -0.06, d + 1.54]], [0.02, 0.012], WOOD_LIGHT, { sides: 5, steps: 1, stuff: 'madera' });
  // Saco, almohada y un farolillo encendido dentro.
  t.limb([[-0.42, 0.13, d * 0.55], [-0.44, 0.15, 0], [-0.4, 0.12, -d * 0.7]], [0.2, 0.24, 0.17], '#4f7f8c', { sides: 10, steps: 3, scale: [1, 0.7, 1], top: '#7fb0b2' });
  t.soft([0.4, 0.14, 0.26], 0.06, CREAM, { at: [-0.42, 0.24, -d * 0.62] });
  t.tube(0.06, 0.06, 0.14, '#ffe39a', { at: [0.4, 0.13, d * 0.5], stuff: 'luz' }, 8);
  t.cone(0.085, 0.07, IRON, { at: [0.4, 0.235, d * 0.5], stuff: 'metal' }, 8);
  t.ring(0.05, 0.008, IRON, { at: [0.4, 0.28, d * 0.5], stuff: 'metal' });
  s.include(t.build({ cells: 46 }), { at: [x, 0, z], rot: [0, yaw, 0] });
}

/** Cubo de duelas con aros de hierro. */
export function bucket(s: Sculpt, at: Vec3, k = 1, tilt: Vec3 = [0, 0, 0]): void {
  const o = new Sculpt(12).of('madera');
  o.sheet(20, 3, (u, v) => {
    const a = u * TAU;
    const r = lerp(0.15, 0.2, v) + (Math.round(u * 20) % 2 ? 0.004 : 0);
    return [Math.sin(a) * r, v * 0.32, Math.cos(a) * r];
  }, (u) => (Math.floor(u * 20) % 2 ? '#b68f6b' : '#cfa980'));
  o.turned([[0.0001, 0.24], [0.17, 0.24]], '#8fb8bd', { stuff: 'liso' }, 16);
  for (const [y, r] of [[0.07, 0.166], [0.25, 0.194]] as const) o.ring(r, 0.012, IRON, { at: [0, y, 0], rot: [Math.PI / 2, 0, 0], stuff: 'metal' });
  o.limb([[0.2, 0.3, 0], [0.13, 0.48, 0.03], [-0.13, 0.48, 0.03], [-0.2, 0.3, 0]], [0.009, 0.01, 0.01, 0.009], IRON, { sides: 5, steps: 3, stuff: 'metal' });
  s.include(o.build({ cells: 26 }), { at, scale: k, rot: tilt });
}

/** Tiesto con una planta. */
export function pot(s: Sculpt, x: number, z: number, k: number, flower: Paint, y = 0): void {
  s.turned([[0.0001, 0.02], [0.17, 0], [0.2, 0.12], [0.25, 0.38], [0.285, 0.4], [0.285, 0.47], [0.25, 0.47], [0.22, 0.42], [0.0001, 0.4]].map(([r, h]) => [r! * k, h! * k] as const), '#bd7055', { at: [x, y, z], top: '#e2a27a', stuff: 'teja' }, 14);
  for (let i = 0; i < 7; i++) {
    const a = i * 2.4;
    const d = i ? 0.17 * k : 0;
    s.leaf({ at: [x + Math.cos(a) * d, y + (0.62 + (i % 3) * 0.07) * k, z + Math.sin(a) * d], normal: [Math.cos(a), 0.7, Math.sin(a)], size: 0.23 * k, turn: a, color: blend('#6d9360', '#a8c07a', (i % 3) / 2), kind: 'heath' });
    if (i % 2) s.leaf({ at: [x + Math.cos(a) * d * 1.3, y + (0.76 + (i % 3) * 0.05) * k, z + Math.sin(a) * d * 1.3], normal: [Math.cos(a), 1, Math.sin(a)], size: 0.14 * k, turn: a, color: flower, kind: 'blossom' });
  }
}

/** Matas y flores al pie de un muro o una piedra. */
export function sprout(s: Sculpt, spots: readonly (readonly [x: number, z: number, size: number, kind?: 'grass' | 'fern' | 'clover' | 'daisy' | 'thistle' | 'spike' | 'heath'])[], tint: Paint = '#a4b264'): void {
  spots.forEach(([x, z, size, kind = 'grass'], i) => {
    if (kind === 'daisy' || kind === 'thistle') {
      s.leaf({ at: [x, size * 0.6, z], normal: [0, 1, 0], size: size * 0.7, color: tint, kind: 'grass' });
      s.leaf({ at: [x, size * 1.05, z], normal: [0, 1, 0], size, color: kind === 'daisy' ? '#fffaf0' : '#c3aede', kind });
    } else s.leaf({ at: [x, size * (kind === 'clover' ? 0.4 : 0.85), z], normal: [0, 1, 0], size, turn: Math.sin(i * 7) * 0.14, color: blend(tint, '#ffffff', (i % 3) * 0.1), kind });
  });
}

/** Losas de piedra a ras de suelo. */
export function paving(s: Sculpt, stones: readonly (readonly [x: number, z: number, w: number, d: number])[], paint: Paint = STONE, high: Paint = STONE_LIGHT): void {
  for (const [x, z, w, d] of stones) s.slab([w, 0.1, d], blend(paint, high, 0.35 + s.random() * 0.6), { at: [x, 0.005 + s.random() * 0.012, z], rot: [(s.random() - 0.5) * 0.02, (s.random() - 0.5) * 0.3, (s.random() - 0.5) * 0.02], stuff: 'piedra' }, 0.025, 0.05);
}

/** Murete de piedra seca, piedra a piedra. */
export function drystone(s: Sculpt, from: readonly [number, number], to: readonly [number, number], h: number, paint: Paint = STONE, high: Paint = STONE_LIGHT, thick = 0.34): void {
  const [dx, dz] = [to[0] - from[0], to[1] - from[1]];
  const long = Math.hypot(dx, dz);
  const yaw = -Math.atan2(dz, dx);
  const rows = Math.max(1, Math.round(h / 0.19));
  for (let r = 0; r < rows; r++) {
    let t = -s.random() * 0.2;
    while (t < long - 0.08) {
      const k = 0.24 + s.random() * 0.32;
      const m = Math.min(long, t + k / 2) / long;
      const last = r === rows - 1;
      s.slab([k - 0.012, (h / rows) * (last ? 0.8 : 1.02), thick * (last ? 1.12 : 1) * (0.94 + s.random() * 0.12)], blend(paint, high, s.random()), { at: [from[0] + dx * m, ((r + 0.5) * h) / rows, from[1] + dz * m], rot: [0, yaw + (s.random() - 0.5) * 0.06, (s.random() - 0.5) * 0.05], stuff: 'piedra' }, 0.035, 0.022);
      t += k;
    }
  }
}
