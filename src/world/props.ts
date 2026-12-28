/** Lo que crece y rueda junto al camino. Un metro es una unidad. */
import { sheep } from './fauna.ts';
import * as THREE from 'three';
import type { Blaze } from '../../shared/routes.ts';
import { blend, Sculpt } from './geo.ts';
import type { Vec3 } from './geo.ts';
import type { LeafKind } from './leaves.ts';
import { clamp, lerp, noise, rng, smooth, TAU } from './math.ts';

export type PropName =
  | 'roble'
  | 'oveja'
  | 'haya'
  | 'pino'
  | 'pinoNevado'
  | 'pinoPiñonero'
  | 'pita'
  | 'chumbera'
  | 'arbusto'
  | 'arbustoSeco'
  | 'roca'
  | 'rocaRoja'
  | 'rocaNevada'
  | 'hierba'
  | 'flor'
  | 'lavanda'
  | 'helecho'
  | 'trebol'
  | 'hojarasca'
  | 'guijarros'
  | 'seta'
  | 'tronco'
  | 'hito'
  | 'poste';

export const BLAZE_COLOR: Record<Blaze, string> = {
  verde: '#4f8f5b',
  amarilla: '#dfa935',
  roja: '#c8472f',
};

const PHI = Math.PI * (3 - Math.sqrt(5));

interface Crown {
  at: Vec3;
  /** Radios de la copa. */
  r: Vec3;
  puffs: number;
  size: number;
}

/**
 * Copa de hojas: matas repartidas por la piel de varios elipsoides. Dentro va
 * un corazón oscuro para que no se vea el cielo a través del tronco.
 */
const crown = (s: Sculpt, parts: Crown[], { low, high, deep, kind = 'broad', seed, lift = 0.28, tall = 1 }: { low: string; high: string; deep: string; kind?: LeafKind; seed: number; lift?: number; tall?: number }) => {
  const random = rng(seed);
  const floor = Math.min(...parts.map((p) => p.at[1] - p.r[1]));
  const roof = Math.max(...parts.map((p) => p.at[1] + p.r[1]));
  for (const { at, r, puffs, size } of parts) {
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * TAU + seed;
      s.leaf({ at: [at[0] + Math.cos(a) * r[0] * 0.34, at[1] - r[1] * 0.14, at[2] + Math.sin(a) * r[2] * 0.34], normal: [Math.cos(a), -0.35, Math.sin(a)], size: size * 1.12, turn: random() * TAU, color: deep, kind });
    }
    for (let i = 0; i < puffs; i++) {
      const y = 1 - ((i + 0.5) / puffs) * 1.74;
      const flat = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * PHI + random() * 0.5;
      const k = 0.74 + random() * 0.24;
      const n: Vec3 = [Math.cos(a) * flat, y + lift, Math.sin(a) * flat];
      const py = at[1] + y * r[1] * k;
      const high01 = (py - floor) / (roof - floor);
      s.leaf({
        at: [at[0] + n[0] * r[0] * k, py, at[2] + n[2] * r[2] * k],
        normal: n,
        size: size * (0.72 + random() * 0.46),
        turn: tall < 1 ? (random() - 0.5) * 0.5 : random() * TAU,
        color: blend(blend(deep, low, clamp(high01 * 3.2 + 0.15, 0, 1)), high, (high01 - 0.12) * 1.05 + (random() - 0.5) * 0.3),
        kind,
        tall,
      });
    }
  }
};

/** Raíces que asoman alrededor del pie. */
const roots = (s: Sculpt, count: number, r: number, reach: number, paint: string, turn = 0, x = 0) => {
  for (let i = 0; i < count; i++) {
    const a = turn + (i / count) * TAU + (s.random() - 0.5) * 0.7;
    const far = reach * (0.75 + s.random() * 0.5);
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    s.limb([[x + cx * r * 0.3, r * 1.5, cz * r * 0.3], [x + cx * (r + far * 0.3), r * 0.42, cz * (r + far * 0.3)], [x + cx * (r + far), -0.09, cz * (r + far)]], [r * 0.62, r * 0.42, r * 0.12], paint, { sides: 5, steps: 2 });
  }
};

const oak = () => {
  const s = new Sculpt(5).of('corteza');
  const bark = '#7a6654';
  const thin = '#6a5849';
  s.limb([[0, -0.25, 0], [0.03, 0.35, 0.02], [-0.08, 0.95, -0.03], [0.08, 1.62, 0.04], [0.02, 2.4, 0.08], [0.1, 3.3, 0]], [0.44, 0.27, 0.215, 0.23, 0.13, 0.05], bark, { sides: 9, steps: 2, rough: 0.22 });
  roots(s, 5, 0.24, 0.36, bark, 0.4);
  s.limb([[0.02, 1.32, 0], [0.42, 1.78, 0.12], [0.72, 2.2, 0.1], [1.2, 2.72, 0.3]], [0.15, 0.115, 0.08, 0.03], thin, { sides: 6, steps: 2, rough: 0.15 });
  s.limb([[0.55, 1.95, 0.12], [0.62, 2.35, 0.42], [0.95, 2.7, 0.7]], [0.07, 0.05, 0.02], thin, { sides: 5, steps: 2 });
  s.limb([[-0.04, 1.2, 0], [-0.4, 1.7, -0.16], [-0.66, 2.1, -0.18], [-1.12, 2.6, -0.4]], [0.15, 0.11, 0.08, 0.03], thin, { sides: 6, steps: 2, rough: 0.15 });
  // Rama seca y hueco del tronco.
  s.limb([[-0.1, 0.98, 0.1], [-0.34, 1.16, 0.34], [-0.42, 1.38, 0.46]], [0.06, 0.04, 0.02], '#9a8a78', { sides: 5, steps: 2 });
  s.wash('#8d9a5e', (x, y, _z, up) => smooth(1.1, 0, y) * (0.35 + noise(x * 5, y * 3) * 0.5) + up * 0.25 * smooth(1.4, 0.2, y));
  s.wash('#3f4638', (_x, y) => smooth(1.75, 2.5, y) * 0.62);
  crown(s, [
    { at: [0.02, 3.2, 0], r: [1.42, 1.08, 1.36], puffs: 27, size: 0.66 },
    { at: [1.05, 2.68, 0.36], r: [0.98, 0.72, 0.96], puffs: 15, size: 0.54 },
    { at: [-1.0, 2.6, -0.32], r: [0.98, 0.76, 0.98], puffs: 15, size: 0.54 },
    { at: [0.25, 2.5, -0.85], r: [0.8, 0.6, 0.7], puffs: 9, size: 0.5 },
  ], { low: '#6d8a57', high: '#cfd488', deep: '#47614a', seed: 3 });
  return s.build({ cells: 40 });
};

const beech = () => {
  const s = new Sculpt(9).of('corteza');
  const bark = '#b9aea4';
  s.limb([[0, -0.25, 0], [0.02, 0.4, 0], [-0.07, 1.4, 0.03], [-0.02, 2.5, 0], [-0.08, 3.4, 0.05], [0, 4.6, 0]], [0.38, 0.215, 0.175, 0.15, 0.09, 0.035], bark, { sides: 8, steps: 1, rough: 0.12 });
  roots(s, 4, 0.19, 0.32, bark, 0.9);
  s.limb([[-0.04, 1.95, 0], [0.32, 2.55, 0.08], [0.66, 3.4, 0.2]], [0.1, 0.07, 0.03], bark, { sides: 5, steps: 2 });
  s.limb([[-0.03, 2.2, 0], [-0.38, 2.85, -0.1], [-0.74, 3.6, -0.2]], [0.1, 0.07, 0.03], bark, { sides: 5, steps: 2 });
  s.limb([[-0.04, 2.6, 0], [-0.1, 3.1, -0.32], [0.1, 3.8, -0.55]], [0.08, 0.05, 0.03], bark, { sides: 4, steps: 2 });
  s.wash('#7f8a5a', (x, y, z) => smooth(0.95, 0, y) * (0.5 + noise(x * 6 + 2, y * 4 + z * 3) * 0.6));
  s.wash('#5a4642', (_x, y) => smooth(2.5, 3.6, y) * 0.6);
  crown(s, [
    { at: [0, 4.4, 0], r: [1.16, 1.3, 1.16], puffs: 25, size: 0.62 },
    { at: [0.8, 3.5, 0.28], r: [0.9, 0.84, 0.88], puffs: 13, size: 0.53 },
    { at: [-0.8, 3.6, -0.22], r: [0.92, 0.9, 0.9], puffs: 13, size: 0.53 },
    { at: [0.12, 3.35, -0.75], r: [0.72, 0.64, 0.66], puffs: 8, size: 0.48 },
  ], { low: '#d0c4ba', high: '#ffffff', deep: '#b0a09c', kind: 'beech', seed: 8 });
  return s.build({ cells: 40 });
};

/** Abeto: pisos de ramas que cuelgan y se estrechan hacia la guía. */
const fir = (low: string, high: string, deep: string, snow = false) => {
  const s = new Sculpt(17).of('corteza');
  const random = rng(17);
  s.limb([[0, -0.2, 0], [0.02, 0.5, 0], [0, 2.6, 0], [0, 5.2, 0]], [0.24, 0.15, 0.1, 0.03], '#7a6658', { sides: 6, steps: 2, rough: 0.14 });
  roots(s, 4, 0.13, 0.24, '#6f5d50', 0.2);
  // Ramas secas bajas.
  for (const [a, y, l] of [[0.6, 0.72, 0.42], [2.9, 0.9, 0.36], [4.6, 0.62, 0.3]] as const) s.limb([[0, y, 0], [Math.cos(a) * l, y - 0.05, Math.sin(a) * l]], [0.028, 0.009], '#8d7b6b', { sides: 3, steps: 1 });
  s.wash('#33403c', (_x, y) => smooth(0.8, 1.5, y) * 0.75);
  const floors = 10;
  for (let f = 0; f < floors; f++) {
    const k = f / (floors - 1);
    const y = 1.02 + k ** 0.94 * 4.1;
    const r = 1.26 * (1 - k) ** 0.88 + 0.1;
    const size = 0.17 + r * 0.5;
    if (k < 0.85) s.leaf({ at: [0, y - size * 0.05, 0], normal: [0, -0.2, 0.2], size: size * 1.02, turn: (random() - 0.5) * 0.4, color: deep, kind: 'needle' });
    const n = Math.max(2, Math.round(7.4 - k * 5.2));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + f * 1.37 + random() * 0.45;
      const reach = r * (0.52 + random() * 0.18);
      const at: Vec3 = [Math.cos(a) * reach, y - 0.12 * random(), Math.sin(a) * reach];
      const grow = size * (0.86 + random() * 0.26);
      const normal: Vec3 = [Math.cos(a), 0.5, Math.sin(a)];
      s.leaf({ at, normal, size: grow, turn: (random() - 0.5) * 0.34, color: blend(low, high, k * 0.55 + random() * 0.42), kind: 'needle', tall: 0.92 });
      if (snow && random() < 0.86) s.leaf({ at: [at[0] * 1.05, at[1] + grow * 0.05, at[2] * 1.05], normal: [normal[0] * 0.7, 1.3, normal[2] * 0.7], size: grow * 0.9, turn: (random() - 0.5) * 0.2, color: '#f4f8fb', kind: 'snow', tall: 0.9 });
    }
  }
  s.leaf({ at: [0, 5.28, 0], normal: [0, 1, 0.4], size: 0.36, color: high, kind: 'sprig', tall: 1.25 });
  return s.build({ cells: 36 });
};

const stonePine = () => {
  const s = new Sculpt(12).of('corteza');
  const bark = '#9a6c52';
  s.limb([[0, -0.25, 0], [-0.04, 0.4, 0], [0.1, 1.3, 0.03], [0.26, 2.2, 0], [0.24, 3, 0]], [0.36, 0.23, 0.19, 0.17, 0.11], bark, { sides: 8, steps: 2, rough: 0.2 });
  roots(s, 5, 0.2, 0.34, bark);
  s.limb([[0.24, 2.35, 0], [0.62, 2.95, 0.1], [1.2, 3.72, 0.35]], [0.11, 0.075, 0.03], bark, { sides: 6, steps: 2 });
  s.limb([[0.22, 2.25, 0], [-0.2, 2.95, -0.1], [-0.82, 3.7, -0.26]], [0.11, 0.075, 0.03], bark, { sides: 6, steps: 2 });
  s.limb([[0.24, 2.7, 0], [0.3, 3.2, -0.3], [0.2, 3.85, -0.7]], [0.09, 0.06, 0.03], bark, { sides: 5, steps: 2 });
  s.limb([[0.24, 2.8, 0], [0.12, 3.3, 0.3], [0.1, 3.85, 0.7]], [0.08, 0.05, 0.03], bark, { sides: 5, steps: 2 });
  s.limb([[0.2, 1.75, 0.04], [0.52, 1.95, 0.28], [0.62, 2.12, 0.36]], [0.045, 0.03, 0.015], '#a89a8a', { sides: 4, steps: 1 });
  s.wash('#3d3a34', (_x, y) => smooth(2.8, 3.8, y) * 0.6);
  crown(s, [
    { at: [0.2, 4.05, 0], r: [1.7, 0.66, 1.55], puffs: 34, size: 0.6 },
    { at: [1.3, 3.8, 0.42], r: [0.95, 0.46, 0.95], puffs: 14, size: 0.52 },
    { at: [-0.95, 3.8, -0.3], r: [1.02, 0.48, 1], puffs: 14, size: 0.52 },
    { at: [0.2, 3.75, -0.95], r: [0.9, 0.4, 0.62], puffs: 8, size: 0.42 },
  ], { low: '#547a5e', high: '#b6c67e', deep: '#3a564c', kind: 'pine', seed: 12, lift: 0.4, tall: 0.66 });
  return s.build({ cells: 40 });
};

const bush = () => {
  const s = new Sculpt(4).of('corteza');
  for (let i = 0; i < 5; i++) {
    const a = i * 1.35 + 0.3;
    s.limb([[Math.cos(a) * 0.04, -0.06, Math.sin(a) * 0.04], [Math.cos(a) * 0.16, 0.16, Math.sin(a) * 0.16], [Math.cos(a) * 0.34, 0.36, Math.sin(a) * 0.34]], [0.028, 0.02, 0.008], '#77614f', { sides: 4, steps: 1 });
  }
  crown(s, [
    { at: [0, 0.34, 0], r: [0.52, 0.42, 0.5], puffs: 13, size: 0.29 },
    { at: [0.5, 0.24, 0.12], r: [0.36, 0.3, 0.36], puffs: 8, size: 0.22 },
    { at: [-0.4, 0.2, -0.16], r: [0.32, 0.25, 0.32], puffs: 6, size: 0.21 },
  ], { low: '#90a96c', high: '#d8de94', deep: '#6c8560', kind: 'heath', seed: 5 });
  return s.build({ cells: 24 });
};

/** Mata seca: ramillas quebradas que el viento zarandea. */
const dryTuft = () => {
  const s = new Sculpt(6);
  for (const [x, z, size, turn, kind] of [[0, 0, 0.34, 0.05, 'dry'], [0.12, 0.09, 0.27, -0.16, 'spike'], [-0.13, 0.05, 0.25, 0.14, 'dry'], [0.02, -0.12, 0.29, 0.1, 'grass']] as const) {
    s.leaf({ at: [x, size * 0.92, z], normal: [0, 1, 0], size, turn, color: kind === 'dry' ? '#ffffff' : '#fff6df', kind });
  }
  return s.build();
};

const grass = () => {
  const s = new Sculpt(3);
  const random = rng(31);
  for (let i = 0; i < 5; i++) {
    const a = i * PHI;
    const d = 0.1 + i * 0.075;
    const size = 0.19 - i * 0.012 + random() * 0.04;
    s.leaf({ at: [Math.cos(a) * d, size * 0.9, Math.sin(a) * d], normal: [0, 1, 0], size, turn: (random() - 0.5) * 0.24, color: ['#ffffff', '#f3f1cf', '#ffffff', '#eef3d6', '#fff6d8'][i]!, kind: i === 1 ? 'spike' : 'grass', tall: i === 1 ? 1.25 : 1 });
  }
  return s.build();
};

/** Flores de prado: los tallos verdes y, encima, las cabezuelas con el color de la copia. */
const flower = () => {
  const s = new Sculpt(4);
  s.leaf({ at: [0, 0.14, 0], normal: [0, 1, 0], size: 0.16, color: '#a3ad66', kind: 'grass', fixed: true });
  s.leaf({ at: [0.24, 0.12, 0.12], normal: [0, 1, 0], size: 0.13, turn: 0.1, color: '#939f5e', kind: 'grass', fixed: true });
  s.leaf({ at: [0.02, 0.27, 0.03], normal: [0, 1, 0], size: 0.2, color: '#ffffff', kind: 'daisy' });
  s.leaf({ at: [0.27, 0.22, 0.16], normal: [0, 1, 0], size: 0.15, turn: 0.2, color: '#ffffff', kind: 'daisy' });
  return s.build();
};

const lavender = () => {
  const s = new Sculpt(8);
  for (const [x, z, size, turn] of [[0, 0, 0.3, 0], [0.2, 0.1, 0.25, 0.14], [-0.17, 0.08, 0.24, -0.14]] as const) {
    s.leaf({ at: [x, size * 0.72, z], normal: [0, 1, 0], size: size * 0.82, turn, color: '#a9b38a', kind: 'grass', fixed: true });
    s.leaf({ at: [x, size * 1.02, z + 0.02], normal: [0.1, 1, 0.1], size, turn, color: '#ffffff', kind: 'thistle' });
  }
  return s.build();
};

const fern = () => {
  const s = new Sculpt(2);
  for (const [x, z, size, turn, tint] of [[0, 0, 0.42, 0, '#ffffff'], [0.26, 0.12, 0.34, 0.2, '#f3f4d8'], [-0.25, 0.1, 0.33, -0.22, '#eef2dc'], [0.05, -0.2, 0.36, 0.08, '#dfe6cf']] as const) {
    s.leaf({ at: [x, size * 0.8, z], normal: [x, 1, z], size, turn, color: tint, kind: 'fern' });
  }
  return s.build();
};

const clover = () => {
  const s = new Sculpt(2);
  const random = rng(5);
  for (let i = 0; i < 5; i++) {
    const a = i * PHI;
    const d = i * 0.12;
    const size = 0.17 + random() * 0.05;
    s.leaf({ at: [Math.cos(a) * d, size * 0.34, Math.sin(a) * d], normal: [0, 1, 0], size, turn: (random() - 0.5) * 0.12, color: i % 2 ? '#ffffff' : '#eef2d8', kind: 'clover', tall: 0.75 });
  }
  return s.build();
};

/** Hojas caídas: cada una, dos mitades dobladas por el nervio. */
const litter = () => {
  const s = new Sculpt(11);
  const { random } = s;
  for (let i = 0; i < 11; i++) {
    const a = random() * TAU;
    const d = Math.sqrt(random()) * 0.85;
    const [w, l] = [0.045 + random() * 0.03, 0.07 + random() * 0.045];
    const lift = 0.018 + random() * 0.03;
    const curl = random() * 0.035;
    s.sheet(2, 1, (u, v) => {
      const k = Math.abs(u - 0.5) < 0.1 ? 1 : lerp(0.95, 0.55, v);
      return [(u - 0.5) * 2 * w * k, Math.abs(u - 0.5) * 2 * lift + curl * v, (0.5 - v) * 2 * l * (Math.abs(u - 0.5) < 0.1 ? 1 : 0.42)];
    }, ['#ffffff', '#f3dcc0', '#e8c8a8', '#fff0d0'][i % 4]!, { at: [Math.cos(a) * d, 0.014, Math.sin(a) * d], rot: [0, random() * TAU, (random() - 0.5) * 0.4], lit: true, single: true, stuff: 'liso' });
  }
  return s.build({ shade: false });
};

const pebbles = () => {
  const s = new Sculpt(23);
  const { random } = s;
  for (let i = 0; i < 7; i++) {
    const a = random() * TAU;
    const d = Math.sqrt(random()) * 0.42;
    const r = 0.03 + random() ** 2 * 0.075;
    s.rock(r, i % 2 ? '#a6a39a' : '#8e9090', { at: [Math.cos(a) * d, r * 0.36, Math.sin(a) * d], rot: [0, random() * TAU, 0], scale: [1.25, 0.72, 1], top: '#dcd8cc' }, -1);
  }
  return s.build({ cells: 30 });
};

const mushroom = () => {
  const s = new Sculpt(3).of('liso');
  const one = (x: number, z: number, k: number, lean: number, wide = 1) => {
    s.limb([[x, -0.03, z], [x + lean * 0.4, 0.13 * k, z], [x + lean, 0.27 * k, z]], [0.07 * k, 0.045 * k, 0.04 * k], '#f7ead2', { sides: 7, steps: 1 });
    // El anillo, como una faldilla.
    s.turned([[0.042 * k, 0.012 * k], [0.075 * k, -0.02 * k], [0.082 * k, -0.034 * k]], '#fff6e4', { at: [x + lean * 0.7, 0.19 * k, z] }, 8);
    const r = 0.19 * k * wide;
    const at: Vec3 = [x + lean, 0.25 * k, z];
    s.turned([[0.04 * k, 0.012 * k], [r * 0.62, 0.002], [r * 0.95, -0.02 * k]], '#e9d3b2', { at, rot: [0.1, 0, -0.08] }, 10);
    s.turned([[r * 0.95, -0.02 * k], [r, 0], [r * 0.93, 0.05 * k], [r * 0.7, 0.108 * k], [r * 0.36, 0.142 * k], [0.0001, 0.152 * k]], '#a8382a', { at, rot: [0.1, 0, -0.08], top: '#d9604a' }, k > 0.9 ? 14 : 10);
    for (const [a, e, q] of [[0.4, 0.55, 1], [1.5, 0.95, 0.8], [2.4, 0.5, 1.1], [3.5, 0.85, 0.9], [4.4, 0.5, 0.9], [5.4, 1.05, 1.1], [5.2, 0.4, 0.7]] as const) {
      const f = Math.cos(e);
      s.ball(0.027 * k * q, '#fff8ea', { at: [at[0] + Math.cos(a) * f * r * 0.96, at[1] + Math.sin(e) * 0.148 * k + 0.004, at[2] + Math.sin(a) * f * r * 0.96], scale: [1, 0.55, 1] }, 4);
    }
  };
  one(0, 0, 1, 0.03);
  one(0.27, 0.12, 0.62, -0.03, 0.85);
  one(-0.2, 0.17, 0.44, 0.02, 0.7);
  s.leaf({ at: [0.1, 0.07, -0.12], normal: [0, 1, 0], size: 0.14, color: '#8c9a58', kind: 'clover' });
  s.leaf({ at: [-0.14, 0.08, 0.05], normal: [0, 1, 0], size: 0.13, color: '#a3a85e', kind: 'grass' });
  return s.build({ cells: 34 });
};

/** Pita: pencas acanaladas con púa, y la vara florida que echa una vez en la vida. */
const agave = () => {
  const s = new Sculpt(7).of('liso');
  const { random } = s;
  const n = 18;
  for (let i = 0; i < n; i++) {
    const k = i / (n - 1);
    const a = i * PHI;
    const lean = lerp(1.22, 0.16, k);
    const long = lerp(0.98, 1.12, Math.sin(k * 2.4)) * (0.92 + random() * 0.14);
    const wide = lerp(0.19, 0.12, k);
    s.sheet(2, 5, (u, v) => {
      const side = (u - 0.5) * 2;
      const w = wide * (0.62 + Math.sin(Math.min(1, v * 1.35) * Math.PI) * 0.52) * (1 - v ** 3.2) ** 0.9;
      const bow = lean + (v - 0.35) * lerp(-0.5, 0.1, k) + v * v * 0.24;
      const r = 0.05 + Math.sin(bow) * v * long;
      const y = Math.cos(bow) * v * long + 0.03 + side * side * w * 0.75;
      return [Math.cos(a) * r - Math.sin(a) * side * w, y, Math.sin(a) * r + Math.cos(a) * side * w];
    }, (u, v) => (v > 0.95 ? '#5a3a30' : blend('#5c8578', '#b9cda6', v * 0.6 + Math.abs(u - 0.5) * 1.1)));
  }
  s.limb([[0, 0, 0], [0.03, 1.2, 0], [-0.02, 2.3, 0], [0.02, 3.7, 0]], [0.075, 0.06, 0.05, 0.025], '#8f9c5c', { sides: 7, steps: 2 });
  for (let i = 0; i < 9; i++) s.cone(0.03, 0.14, '#a9ad6c', { at: [Math.cos(i * 2.4) * 0.055, 0.6 + i * 0.15, Math.sin(i * 2.4) * 0.055], rot: [Math.sin(i * 2.4) * 0.3, 0, -Math.cos(i * 2.4) * 0.3] }, 4);
  for (let i = 0; i < 9; i++) {
    const y = 2.1 + i * 0.19;
    const a = i * PHI;
    const r = 0.56 - i * 0.052;
    const tip: Vec3 = [Math.cos(a) * r, y + 0.16, Math.sin(a) * r];
    s.limb([[0, y - 0.02, 0], [Math.cos(a) * r * 0.6, y + 0.02, Math.sin(a) * r * 0.6], tip], [0.024, 0.018, 0.012], '#8f9c5c', { sides: 4, steps: 2 });
    s.leaf({ at: [tip[0], tip[1] + 0.05, tip[2]], normal: [Math.cos(a), 1, Math.sin(a)], size: 0.3 - i * 0.013, turn: a, color: '#e2b552', kind: 'blossom', tall: 0.62 });
    s.leaf({ at: [tip[0] * 0.9, tip[1] - 0.01, tip[2] * 0.9], normal: [Math.cos(a), -0.2, Math.sin(a)], size: 0.25 - i * 0.012, color: '#b08a3c', kind: 'blossom', tall: 0.5 });
  }
  return s.build({ cells: 56 });
};

/** Chumbera: palas con sus pinchos en damero y los higos en el borde. */
const pricklyPear = () => {
  const s = new Sculpt(6).of('liso');
  const pad = (at: Vec3, r: number, tilt: number, turn: number, tone: number, fruit = 0) => {
    const geo = new THREE.SphereGeometry(1, 10, 6);
    const p = geo.attributes.position!;
    const tint = new Float32Array(p.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
      // Forma de raqueta: más estrecha por abajo, y de canto grueso.
      const w = lerp(0.6, 0.86, smooth(-1, 0.35, y));
      p.setXYZ(i, x * w, y * 1.12 + 1.02, z * 0.17 * (1 - 0.28 * (x * x + y * y)));
      c.set(blend('#5f8763', '#a6bb7e', (y + 1) * 0.42 + tone)).lerp(new THREE.Color('#d3c08a'), Math.max(0, x * x + y * y - 0.9) * 2.6).toArray(tint, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    geo.computeVertexNormals();
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, tilt)), new THREE.Vector3(r, r, r));
    s.add(geo, '#ffffff', { at, rot: [0, turn, tilt], scale: r });
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, turn, tilt));
    for (let j = 0; j < 4; j++) {
      for (let i = 0; i < 3; i++) {
        const [x, y] = [(i - 1) * 0.46 + (j % 2 ? 0.23 : 0) - 0.1, (j - 1.4) * 0.44];
        if (x * x * 1.5 + y * y > 0.78 || (i + j) % 2) continue;
        for (const f of [1, -1]) {
          const v = new THREE.Vector3(x * 0.86, y * 1.12 + 1.02, f * 0.15 * Math.sqrt(Math.max(0, 1 - x * x - y * y))).applyMatrix4(m);
          const e = new THREE.Euler().setFromQuaternion(q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(f * 1.2, 0, 0.4))));
          s.add(new THREE.ConeGeometry(0.009, 0.075, 3, 1, true), '#fff3d0', { at: [v.x, v.y, v.z], rot: [e.x, e.y, e.z] });
        }
      }
    }
    for (let i = 0; i < fruit; i++) {
      const a = 0.5 + (i / Math.max(1, fruit - 1)) * 2.1;
      const v = new THREE.Vector3(Math.cos(a) * 0.82, Math.sin(a) * 1.12 + 1.05, 0).applyMatrix4(m);
      s.turned([[0.0001, -0.075], [0.042, -0.05], [0.055, 0], [0.046, 0.05], [0.03, 0.062], [0.0001, 0.052]], '#a8384e', { at: [v.x, v.y, v.z], rot: [0, 0, a - Math.PI / 2 + tilt], top: i % 3 ? '#e0755e' : '#e2a552' }, 6);
    }
  };
  pad([0, -0.06, 0], 0.4, 0.04, 0.1, -0.1);
  pad([0.2, 0.68, 0.02], 0.33, -0.55, 0.35, 0);
  pad([-0.14, 0.72, -0.02], 0.34, 0.42, -0.25, 0.02);
  pad([0.05, 0.76, 0.04], 0.25, -0.06, 0.9, 0.1, 3);
  pad([0.5, 1.12, 0.05], 0.24, -0.3, 0.5, 0.14, 4);
  pad([-0.42, 1.28, -0.02], 0.27, 0.62, -0.1, 0.1, 5);
  pad([-0.32, 1.36, 0.02], 0.2, -0.12, 0.6, 0.18, 3);
  pad([0.3, 0.05, 0.3], 0.27, -0.5, -0.6, 0.06, 3);
  return s.build({ cells: 52 });
};

const rocks = (seed: number, low: string, high: string, moss?: string) => {
  const s = new Sculpt(seed);
  s.rock(0.62, low, { at: [0, 0.2, 0], rot: [0.05, 0.4, -0.08], scale: [1.25, 0.86, 1], top: high }, 2);
  s.rock(0.36, low, { at: [0.62, 0.08, 0.24], rot: [0, 1.4, 0.2], scale: [1.2, 0.8, 1], top: high }, 1);
  s.rock(0.2, low, { at: [-0.6, 0.03, 0.42], rot: [0, 2.2, 0], scale: [1.2, 0.72, 1], top: high }, 0);
  s.rock(0.11, low, { at: [0.28, 0.02, 0.66], rot: [0, 0.4, 0], scale: [1.3, 0.72, 1], top: high }, -1);
  if (moss) {
    s.wash(moss, (x, y, z, up) => smooth(0.55, 0.95, up + noise(x * 4 + seed, z * 4) * 0.5) * 0.75 + smooth(0.16, 0, y) * 0.3);
    s.leaf({ at: [0.32, 0.12, 0.42], normal: [0, 1, 0], size: 0.15, color: '#97a45e', kind: 'grass' });
    s.leaf({ at: [-0.42, 0.13, 0.36], normal: [0, 1, 0], size: 0.16, turn: 0.1, color: '#8a9a58', kind: 'grass' });
  }
  return s;
};

const snowyRocks = () => {
  const s = new Sculpt(14);
  s.rock(0.64, '#66717f', { at: [0, 0.18, 0], rot: [0.05, 0.4, -0.08], scale: [1.25, 0.88, 1], top: '#9ba5ae' }, 2);
  s.rock(0.36, '#5f6a78', { at: [0.64, 0.06, 0.24], rot: [0, 1.4, 0.2], scale: [1.2, 0.8, 1], top: '#96a0aa' }, 2);
  // La nieve se queda donde la piedra mira arriba y se amontona al pie.
  s.wash('#f6fafc', (x, y, z, up) => smooth(0.5, 0.68, up + noise(x * 3, z * 3) * 0.26) + smooth(0.2, 0.04, y + noise(x * 4, z * 4) * 0.06));
  s.of('liso').ball(0.7, '#eef4f8', { at: [0.05, -0.02, 0.05], scale: [1.35, 0.15, 1.1], rough: 0.05 }, 11);
  return s.build({ cells: 34 });
};

/** Corte de un tronco: los anillos, uno a uno. */
export const cutEnd = (s: Sculpt, radius: number, at: Vec3, rot: Vec3, light = '#dcbc90', dark = '#a8835e') => {
  s.sheet(14, 6, (u, v) => [Math.cos(u * TAU) * v * radius, -Math.sin(u * TAU) * v * radius, (1 - v) * 0.004], (_u, v) => (v > 0.96 ? '#6d5848' : Math.round(v * 6) % 2 ? light : blend(light, dark, 0.45 + v * 0.2)), { at, rot, single: true, stuff: 'madera' });
};

/** Tronco caído, con musgo por arriba, muñones y setas de yesca. */
const fallen = () => {
  const s = new Sculpt(15).of('corteza');
  const bark = '#86705c';
  s.limb([[-1.02, 0.23, 0.05], [-0.4, 0.25, -0.02], [0.35, 0.24, 0.03], [1.0, 0.21, -0.03]], [0.27, 0.235, 0.225, 0.2], bark, { sides: 14, steps: 4, rough: 0.16 });
  cutEnd(s, 0.262, [-1.09, 0.23, 0.055], [0, -Math.PI / 2 - 0.08, 0]);
  for (let i = 0; i < 6; i++) {
    const a = i * 1.05;
    s.cone(0.085, 0.12 + (i % 3) * 0.05, '#c9a67c', { at: [1.05, 0.21 + Math.sin(a) * 0.12, -0.03 + Math.cos(a) * 0.12], rot: [0, 0, -Math.PI / 2 + Math.sin(a) * 0.2], stuff: 'madera' }, 4);
  }
  s.limb([[-0.3, 0.42, 0.05], [-0.36, 0.62, 0.14], [-0.33, 0.78, 0.2]], [0.07, 0.05, 0.035], bark, { sides: 6, steps: 2 });
  s.limb([[0.5, 0.3, -0.14], [0.58, 0.4, -0.34], [0.7, 0.42, -0.5]], [0.055, 0.04, 0.02], bark, { sides: 5, steps: 2 });
  for (const [x, y, k] of [[-0.62, 0.26, 1], [-0.45, 0.34, 0.75], [0.12, 0.28, 0.9]] as const) {
    s.turned([[0.0001, 0.02], [0.05, 0.016], [0.09, 0], [0.085, -0.012], [0.0001, -0.02]], '#a87c52', { at: [x, y, 0.23], scale: [k, k, k * 0.9], top: '#e6cfa6', stuff: 'liso' }, 12);
  }
  s.wash('#92a158', (x, y, z, up) => smooth(0.35, 0.85, up + noise(x * 3.4, z * 5) * 0.55) * smooth(1.05, 0.7, Math.abs(x)) * 0.92 * smooth(0.2, 0.36, y));
  for (const [x, z, k] of [[0.62, 0.34, 0.27], [-0.8, 0.36, 0.23], [0.3, -0.34, 0.3]] as const) s.leaf({ at: [x, k * 0.8, z], normal: [0, 1, 0], size: k, color: '#b9a05c', kind: 'fern' });
  return s.build({ cells: 44 });
};

const cairn = () => {
  const s = new Sculpt(19);
  const { random } = s;
  let y = -0.04;
  for (let i = 0; i < 9; i++) {
    const r = lerp(0.42, 0.1, (i / 8) ** 0.8) * (0.92 + random() * 0.16);
    const h = r * (0.24 + random() * 0.09) + 0.03;
    s.rock(r, i % 2 ? '#7f868c' : '#8c8f90', { at: [(random() - 0.5) * 0.07, y + h * 0.8, (random() - 0.5) * 0.07], rot: [(random() - 0.5) * 0.12, random() * TAU, (random() - 0.5) * 0.12], scale: [1, h / r, 0.86], top: i % 3 ? '#c4c5be' : '#d3cdbc' }, i < 5 ? 1 : 0);
    y += h * 1.5;
  }
  for (const [x, z, r] of [[0.46, 0.18, 0.12], [-0.4, 0.3, 0.1], [0.1, 0.5, 0.08]] as const) s.rock(r, '#84888b', { at: [x, r * 0.3, z], scale: [1.2, 0.7, 1], top: '#bfc0ba' }, 0);
  s.wash('#97a06a', (x, yy, z, up) => smooth(0.7, 0.95, up + noise(x * 9, z * 9 + yy * 5) * 0.4) * 0.35);
  return s.build({ cells: 40 });
};

/** Poste con la marca de pintura del sendero: blanco arriba, color debajo. */
const waymark = (blaze: Blaze) => {
  const s = new Sculpt(6).of('madera');
  s.slab([0.17, 1.24, 0.15], '#8a705b', { at: [0, 0.54, 0], rot: [0.02, 0.05, -0.03], top: '#b09076' }, 0.016, 0.006);
  s.slab([0.215, 0.045, 0.195], '#7b6250', { at: [0.02, 1.175, 0], rot: [0.02, 0.05, 0.12], top: '#9a7c64' }, 0.012, 0.006);
  s.slab([0.182, 0.13, 0.162], '#fbf4e4', { at: [0.012, 0.95, 0.005], rot: [0.02, 0.05, -0.03], stuff: 'cal' }, 0.014, 0.002);
  s.slab([0.183, 0.13, 0.163], BLAZE_COLOR[blaze], { at: [0.008, 0.808, 0.003], rot: [0.02, 0.05, -0.03], stuff: 'cal' }, 0.014, 0.002);
  for (const [a, r, d] of [[0.3, 0.085, 0.15], [1.7, 0.07, 0.15], [2.9, 0.09, 0.16], [4.1, 0.065, 0.14], [5.2, 0.08, 0.16]] as const) s.rock(r, '#8b8c88', { at: [Math.cos(a) * d, r * 0.4, Math.sin(a) * d], rot: [0, a, 0], scale: [1.1, 0.8, 1], top: '#c6c4b8' }, 0);
  s.leaf({ at: [0.17, 0.12, 0.1], normal: [0, 1, 0], size: 0.14, color: '#a4ad62', kind: 'grass' });
  s.leaf({ at: [-0.16, 0.11, 0.06], normal: [0, 1, 0], size: 0.13, turn: 0.1, color: '#95a058', kind: 'grass' });
  return s.build({ cells: 40 });
};

const makers: Record<PropName, (blaze: Blaze) => THREE.BufferGeometry> = {
  roble: oak,
  oveja: () => sheep(),
  haya: beech,
  pino: () => fir('#46715f', '#a3bd85', '#2c4a45'),
  pinoNevado: () => fir('#466a66', '#86a493', '#2f4b50', true),
  pinoPiñonero: stonePine,
  pita: agave,
  chumbera: pricklyPear,
  arbusto: bush,
  arbustoSeco: dryTuft,
  roca: () => rocks(3, '#7a8187', '#c9c9c0', '#96a163').build({ cells: 34 }),
  rocaRoja: () => rocks(8, '#8f4a3a', '#dc9a6c').build({ cells: 34 }),
  rocaNevada: snowyRocks,
  hierba: grass,
  flor: flower,
  lavanda: lavender,
  helecho: fern,
  trebol: clover,
  hojarasca: litter,
  guijarros: pebbles,
  seta: mushroom,
  tronco: fallen,
  hito: cairn,
  poste: waymark,
};

/** Cuánto mueve el viento cada cosa. Las piedras no se menean. */
export const SWAY: Partial<Record<PropName, number>> = {
  roble: 0.009, haya: 0.01, pino: 0.007, pinoNevado: 0.005, pinoPiñonero: 0.007,
  arbusto: 0.02, arbustoSeco: 0.09, hierba: 0.13, flor: 0.12, lavanda: 0.12, helecho: 0.05, trebol: 0.02, pita: 0.006,
};

/** Lo que se pega al suelo: no da sombra, pero la recibe, y toma la luz del terreno. */
export const TURF = new Set<PropName>(['hierba', 'arbustoSeco', 'flor', 'lavanda', 'helecho', 'trebol', 'hojarasca', 'guijarros']);

const cache = new Map<string, THREE.BufferGeometry>();

export function propGeometry(name: PropName, blaze: Blaze): THREE.BufferGeometry {
  const key = name === 'poste' ? `${name}:${blaze}` : name;
  let geo = cache.get(key);
  if (!geo) cache.set(key, (geo = makers[name](blaze)));
  return geo;
}

/** Opciones de dibujo de cada planta, iguales en la ruta, el menú y el vestidor. */
export const stampOptions = (prop: PropName, sway = 1) => ({ sway: (SWAY[prop] ?? 0) * sway, tinted: true, shadow: !TURF.has(prop), turf: TURF.has(prop) });
