/** Paletas, relieve y vegetación de cada ruta. */
import type { RouteId } from '../../shared/routes.ts';
import { noise, smooth } from './math.ts';
import type { Fowl } from './fauna.ts';
import type { PropName } from './props.ts';

/** La luz en un momento de la ruta. Se mezcla de una clave a la siguiente. */
export interface Light {
  at: number;
  skyTop: string;
  skyLow: string;
  sun: string;
  sunPower: number;
  shade: string;
  shadePower: number;
  /** Altura del sol, en radianes. */
  sunHeight: number;
  stars: number;
  /** Las dos tintas del cartel: a dónde tiran las sombras y a dónde las luces. */
  deep: string;
  pale: string;
}

export interface Scatter {
  prop: PropName;
  /** Copias por cada trozo de camino (24 m). */
  count: number;
  /** Distancia al camino, mínima y máxima. */
  from: number;
  to: number;
  size: [number, number];
  tints?: string[];
  /** Tapa la vista: se aparta del lado por el que mira la cámara. */
  tall?: boolean;
  side?: 1 | -1;
  /** Densidad al empezar y al acabar la ruta, para que el bosque se aclare con la altura. */
  density?: [number, number];
}

export interface Ridge {
  shape: 'peaks' | 'hills' | 'mesas';
  color: string;
  /** Color de la cara al sol. */
  lit: string;
  height: number;
  /** Cuánto se la come el aire, de 0 a 1. */
  haze: number;
  /** Nieve por encima de esta fracción de la altura. */
  snow?: number;
  /** Deja libre el lado del mar. */
  gap?: boolean;
}

export interface Biome {
  ground: [string, string];
  patch: [string, string];
  path: string;
  edge: string;
  rock: string;
  rock2: string;
  strata: boolean;
  /** Nieve en el suelo al empezar y al acabar. */
  snow?: [number, number];
  /** Cuánto oscurecen el campo las nubes que pasan. */
  clouds?: number;
  lights: Light[];
  /** Lado desde el que mira la cámara: -1 izquierda, 1 derecha. */
  camSide: 1 | -1;
  /** Inclinación de más de la cámara, para asomarse a lo que hay abajo. */
  overlook?: number;
  /** Altura extra del terreno a una distancia u del camino. */
  relief: (s: number, u: number) => number;
  scatter: Scatter[];
  far: Ridge[];
  drift: { kind: 'leaves' | 'snow' | 'pollen' | 'dust'; colors: string[]; count: number } | null;
  /** Aves que sobrevuelan la ruta, con el color de su pluma. */
  birds: readonly [Fowl, string] | null;
  /** Hasta qué parte de la ruta, de 0 a 1, hay ovejas. */
  sheep?: number;
  butterflies?: readonly string[];
  sea?: { level: number; color: string; light: string };
  /** Curvatura del horizonte. En la costa es menor, para ver más mar. */
  bend?: number;
  water: { color: string; light: string };
}

const bumps = (s: number, u: number) => {
  const a = Math.abs(u);
  const near = smooth(1.5, 9, a);
  return near * (noise(s / 7, u / 7) * 0.45 + noise(s / 19 + 50, u / 17) * 1.5 + 0.5);
};

const slope = (u: number, left: number, right: number, start = 9) =>
  u < 0 ? left * smooth(start, 72, -u) : right * smooth(start, 72, u);

const day = {
  sun: '#ffe9c4', sunPower: 2.7, shade: '#a9bfd0', shadePower: 1.95, sunHeight: 0.62, stars: 0, deep: '#22404c', pale: '#fbf3dc',
} as const;

export const BIOMES: Record<RouteId, Biome> = {
  fuente: {
    ground: ['#a9b45c', '#a9b45c'],
    patch: ['#87a055', '#87a055'],
    path: '#dcc8a2',
    edge: '#a88f6a',
    rock: '#8b8f8c',
    rock2: '#b4b4aa',
    strata: false,
    lights: [
      { at: 0, skyTop: '#74b4cb', skyLow: '#f2f0e0', ...day },
      { at: 1, skyTop: '#6fa9c2', skyLow: '#fbe6bd', ...day, sun: '#ffdda8', sunHeight: 0.48 },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) * 0.8 + slope(u, 15, 8) * (0.7 + 0.5 * noise(s / 46, u / 60)),
    scatter: [
      { prop: 'roble', count: 13, from: 8, to: 72, size: [0.95, 1.75], tall: true, tints: ['#ffffff', '#f2ecc8', '#dfe8cf', '#fff0c8'] },
      { prop: 'arbusto', count: 14, from: 3.2, to: 44, size: [0.6, 1.5], tints: ['#ffffff', '#f4e6c0', '#dce8d0'] },
      { prop: 'hierba', count: 430, from: 1.0, to: 28, size: [0.8, 1.7], tints: ['#bcc472', '#a2b368', '#cdcb80', '#b1bd6e'] },
      { prop: 'flor', count: 70, from: 1.3, to: 20, size: [0.9, 1.5], tints: ['#fffaf0', '#fffaf0', '#f2c868', '#ee9f7c', '#cdb8dc'] },
      { prop: 'lavanda', count: 16, from: 1.7, to: 20, size: [0.8, 1.3], tints: ['#c3aede', '#d9a3c4', '#b6b4e4'] },
      { prop: 'trebol', count: 90, from: 0.95, to: 12, size: [0.8, 1.5], tints: ['#a4b566', '#8fa65a', '#b5bd6c'] },
      { prop: 'helecho', count: 12, from: 3, to: 30, size: [0.8, 1.4], tints: ['#98ad62', '#a9b56a'] },
      { prop: 'guijarros', count: 7, from: 0.75, to: 5, size: [0.8, 1.5] },
      { prop: 'roca', count: 3, from: 2.4, to: 24, size: [0.35, 1] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'peaks', color: '#8fb0b8', lit: '#b9c8c0', height: 82, haze: 0.62 },
      { shape: 'hills', color: '#7ea39c', lit: '#a5bba2', height: 52, haze: 0.42 },
      { shape: 'hills', color: '#6f9276', lit: '#a0ae78', height: 27, haze: 0.2 },
    ],
    drift: { kind: 'pollen', colors: ['#fffbe8', '#fff1c0'], count: 80 },
    birds: ['buitre', '#4d4038'],
    sheep: 1,
    butterflies: ['#fdf6e0', '#f2b54a', '#8fb6dd', '#fdf6e0', '#e88f5f'],
    water: { color: '#5e9fae', light: '#d3ebe6' },
  },
  hayedo: {
    ground: ['#bd8f52', '#b5814a'],
    patch: ['#a06a3e', '#97603a'],
    path: '#cfa57c',
    edge: '#8a6248',
    rock: '#84797a',
    rock2: '#a89d98',
    strata: false,
    lights: [
      { at: 0, skyTop: '#96bcc0', skyLow: '#fadca6', ...day, sun: '#ffdfab', sunHeight: 0.5, shade: '#b2b2c8', deep: '#3a2c40', pale: '#fdeac4' },
      { at: 1, skyTop: '#93acb8', skyLow: '#fac27c', ...day, sun: '#ffce8c', sunHeight: 0.34, shade: '#b3a7c6', deep: '#3d2842', pale: '#fde2b2' },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) + slope(u, 21, 10) * (0.75 + 0.4 * noise(s / 38, u / 50)),
    scatter: [
      { prop: 'haya', count: 32, from: 6, to: 74, size: [0.9, 1.6], tall: true, tints: ['#cf6a3c', '#e08a48', '#f0b85a', '#c95f44', '#e5a04c', '#d97746'] },
      { prop: 'arbustoSeco', count: 170, from: 1.0, to: 26, size: [0.6, 1.2], tints: ['#cb9c58', '#b8844c', '#d9b16a'] },
      { prop: 'arbusto', count: 10, from: 3, to: 34, size: [0.5, 1.1], tints: ['#ffcf8a', '#ffb978', '#f4d38c'] },
      { prop: 'seta', count: 5, from: 1.7, to: 9, size: [0.6, 1.1] },
      { prop: 'hojarasca', count: 150, from: 0.2, to: 15, size: [0.8, 1.5], tints: ['#c9663a', '#e0a04a', '#b5492f', '#d8823e', '#efc06a'] },
      { prop: 'helecho', count: 34, from: 1.8, to: 26, size: [0.8, 1.5], tints: ['#e2bd62', '#d5a24e', '#c4b860', '#ecca74'] },
      { prop: 'trebol', count: 50, from: 0.95, to: 10, size: [0.8, 1.4], tints: ['#a59a50', '#b58f4a'] },
      { prop: 'guijarros', count: 5, from: 0.75, to: 5, size: [0.8, 1.5] },
      { prop: 'tronco', count: 1, from: 3.2, to: 13, size: [0.9, 1.3] },
      { prop: 'roca', count: 3, from: 2.6, to: 26, size: [0.4, 1.2] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'peaks', color: '#a99aa2', lit: '#cbb3a4', height: 84, haze: 0.6 },
      { shape: 'hills', color: '#a37a72', lit: '#c99a78', height: 56, haze: 0.4 },
      { shape: 'hills', color: '#98604e', lit: '#c0804e', height: 30, haze: 0.18 },
    ],
    drift: { kind: 'leaves', colors: ['#c0613a', '#dba04a', '#a34a35'], count: 90 },
    birds: null,
    water: { color: '#6f98a0', light: '#e2e6d6' },
  },
  faro: {
    ground: ['#a9ac6c', '#a9ac6c'],
    patch: ['#8d9a60', '#8d9a60'],
    path: '#e6d3ac',
    edge: '#b89d74',
    rock: '#a68e78',
    rock2: '#cdb697',
    strata: true,
    lights: [
      { at: 0, skyTop: '#4d9fc4', skyLow: '#e2eff0', ...day, sunHeight: 0.7, deep: '#1f4356' },
      { at: 0.7, skyTop: '#4f9cc2', skyLow: '#f1ead8', ...day, deep: '#1f4356' },
      { at: 1, skyTop: '#8ba6bc', skyLow: '#f8cf9f', ...day, sun: '#ffd29a', sunHeight: 0.36, deep: '#28405a' },
    ],
    camSide: -1,
    overlook: 0.1,
    relief: (s, u) => bumps(s, Math.min(u, 6)) * 0.8 + slope(u, 16, 0),
    scatter: [
      { prop: 'pinoPiñonero', count: 9, from: 9, to: 66, size: [0.9, 1.5], tall: true, side: -1 },
      { prop: 'arbusto', count: 14, from: 2.6, to: 34, size: [0.5, 1.2], tints: ['#ffffff', '#f0e8c8', '#d8e4cc'] },
      { prop: 'hierba', count: 420, from: 1.0, to: 22, size: [0.8, 1.8], tints: ['#c8c784', '#aeb876', '#dad392', '#bac07c'] },
      { prop: 'flor', count: 46, from: 1.3, to: 14, size: [0.9, 1.4], tints: ['#eeb0be', '#fffaf0', '#f2c868'] },
      { prop: 'lavanda', count: 34, from: 1.5, to: 16, size: [0.8, 1.4], tints: ['#b9a6dc', '#cdb0e0', '#a9a4d8'] },
      { prop: 'trebol', count: 60, from: 0.95, to: 9, size: [0.8, 1.4], tints: ['#a8b26c', '#bdbf7c', '#96a866'] },
      { prop: 'guijarros', count: 9, from: 0.75, to: 6, size: [0.8, 1.6], tints: ['#ffeed6'] },
      { prop: 'roca', count: 4, from: 2.4, to: 8, size: [0.35, 0.95], tints: ['#f4e2c8'] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'hills', color: '#8fb0b4', lit: '#b6c6bc', height: 46, haze: 0.55, gap: true },
      { shape: 'hills', color: '#7d9f90', lit: '#a9b48c', height: 27, haze: 0.28, gap: true },
    ],
    drift: null,
    birds: ['gaviota', '#fbf7ea'],
    butterflies: ['#f2b54a', '#fdf6e0', '#c9a3dc'],
    sea: { level: 2, color: '#2c8299', light: '#86c8c4' },
    bend: 0.0009,
    water: { color: '#2c8299', light: '#86c8c4' },
  },
  ibon: {
    ground: ['#8b9a66', '#99a075'],
    patch: ['#6f8560', '#7f8c6a'],
    path: '#d5c7a8',
    edge: '#988a70',
    rock: '#78828b',
    rock2: '#a5abaa',
    strata: false,
    lights: [
      { at: 0, skyTop: '#86a9c0', skyLow: '#f6dcc0', ...day, sun: '#ffdcb0', sunHeight: 0.4, deep: '#1f3850' },
      { at: 0.35, skyTop: '#7aa5c0', skyLow: '#e8ebe2', ...day, deep: '#1f3a4e' },
      { at: 1, skyTop: '#719fbd', skyLow: '#e4ecea', ...day, sunHeight: 0.72, deep: '#1f3a4e' },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) * 1.1 + slope(u, 40, -20, 12) * (0.8 + 0.35 * noise(s / 33, u / 40)),
    scatter: [
      { prop: 'pino', count: 34, from: 6.5, to: 78, size: [0.8, 1.65], tall: true, density: [1, 0.45], tints: ['#ffffff', '#e6ead2', '#d4e2dc'] },
      { prop: 'roca', count: 9, from: 2.4, to: 34, size: [0.4, 1.9] },
      { prop: 'arbusto', count: 8, from: 3, to: 30, size: [0.4, 0.9], tints: ['#d8e0c8', '#f0e4c4'] },
      { prop: 'hierba', count: 380, from: 1.0, to: 22, size: [0.7, 1.4], tints: ['#abb97c', '#93a874', '#c0c28c'] },
      { prop: 'flor', count: 34, from: 1.3, to: 13, size: [0.8, 1.2], tints: ['#fffaf0', '#a9b4e0', '#f2c868'] },
      { prop: 'lavanda', count: 14, from: 1.6, to: 16, size: [0.6, 1.1], tints: ['#a7a4e0', '#c79ccc'] },
      { prop: 'trebol', count: 60, from: 0.95, to: 10, size: [0.7, 1.3], tints: ['#8fa468', '#a3ad72'] },
      { prop: 'helecho', count: 16, from: 3, to: 26, size: [0.7, 1.3], density: [1, 0.2], tints: ['#83a068', '#96a868'] },
      { prop: 'guijarros', count: 14, from: 0.7, to: 8, size: [0.9, 1.8] },
      { prop: 'hito', count: 1, from: 2.2, to: 2.8, size: [0.9, 1.2] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'peaks', color: '#86a2b6', lit: '#b9c7c8', height: 146, haze: 0.56, snow: 0.6 },
      { shape: 'peaks', color: '#64849c', lit: '#a3b2b4', height: 98, haze: 0.34, snow: 0.72 },
      { shape: 'hills', color: '#4f7076', lit: '#7f9582', height: 38, haze: 0.18 },
    ],
    drift: null,
    birds: ['buitre', '#463c3a'],
    sheep: 0.45,
    butterflies: ['#8fb6dd', '#fdf6e0', '#e88f5f'],
    water: { color: '#3b8196', light: '#a9d0cc' },
  },
  barrancos: {
    ground: ['#d19a68', '#cc8d5c'],
    patch: ['#b9754c', '#b26a46'],
    path: '#ecca9e',
    edge: '#a9694a',
    rock: '#a85a42',
    rock2: '#d8956a',
    strata: true,
    lights: [
      { at: 0, skyTop: '#93b4b4', skyLow: '#f6e2bd', ...day, sunHeight: 0.6, shade: '#b4aec6', deep: '#43293c', pale: '#fdebc6' },
      { at: 0.55, skyTop: '#98aab0', skyLow: '#f8d3a0', ...day, sun: '#ffd8a0', sunHeight: 0.46, shade: '#b4a6c4', deep: '#46283e', pale: '#fde5ba' },
      { at: 1, skyTop: '#8f88a4', skyLow: '#f5a878', ...day, sun: '#ffb47a', sunPower: 1.9, shade: '#a99ac8', sunHeight: 0.26, deep: '#3c2848', pale: '#fdd8ac' },
    ],
    camSide: 1,
    relief: (s, u) => {
      const a = Math.abs(u) + noise(s / 13, u > 0 ? 3 : 9) * 3.2;
      const wall = smooth(15, 18.5, a) * 5.5 + smooth(24, 28, a) * 6.5 + smooth(37, 42, a) * 8;
      return bumps(s, u) * 0.7 + wall * (u < 0 ? 1 : 0.55);
    },
    scatter: [
      { prop: 'pita', count: 3, from: 4.2, to: 14, size: [0.7, 1.1], tall: true },
      { prop: 'chumbera', count: 4, from: 3.6, to: 14, size: [0.6, 1.1] },
      { prop: 'arbusto', count: 16, from: 2.6, to: 40, size: [0.4, 1], tints: ['#f0d4a8', '#dcc79c', '#c9c8a2'] },
      { prop: 'arbustoSeco', count: 190, from: 1.0, to: 22, size: [0.6, 1.2], tints: ['#dcb278', '#c69466', '#e8c890'] },
      { prop: 'lavanda', count: 16, from: 1.6, to: 14, size: [0.6, 1.0], tints: ['#c493a8', '#d8a878'] },
      { prop: 'guijarros', count: 26, from: 0.7, to: 10, size: [0.8, 1.9], tints: ['#e8a884', '#d08e70', '#f0c49c'] },
      { prop: 'rocaRoja', count: 8, from: 2.5, to: 15, size: [0.3, 1.4] },
      { prop: 'hito', count: 1, from: 2.2, to: 2.8, size: [0.8, 1.1] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'mesas', color: '#b79aa4', lit: '#dcb9a4', height: 74, haze: 0.56 },
      { shape: 'mesas', color: '#a86f66', lit: '#d59a78', height: 54, haze: 0.34 },
      { shape: 'mesas', color: '#974f42', lit: '#c97c58', height: 32, haze: 0.16 },
    ],
    drift: { kind: 'dust', colors: ['#fbe6c4'], count: 50 },
    birds: ['buitre', '#54392f'],
    water: { color: '#5f96a0', light: '#dfe8d8' },
  },
  cumbre: {
    ground: ['#84977f', '#a3a99c'],
    patch: ['#6a8070', '#8b958e'],
    snow: [0.05, 1],
    clouds: 0.1,
    path: '#cfc4b4',
    edge: '#8d8a90',
    rock: '#66717f',
    rock2: '#8d97a2',
    strata: false,
    lights: [
      { at: 0, skyTop: '#223a66', skyLow: '#7084ab', sun: '#b9c8ee', sunPower: 1.5, shade: '#7f94c8', shadePower: 2.2, sunHeight: 0.6, stars: 1, deep: '#15233f', pale: '#cdd8ee' },
      { at: 0.14, skyTop: '#5f6f9a', skyLow: '#f0b59c', sun: '#ffbf98', sunPower: 1.8, shade: '#9aa2cc', shadePower: 1.9, sunHeight: 0.2, stars: 0.35, deep: '#26304f', pale: '#fde0c8' },
      { at: 0.32, skyTop: '#83abc8', skyLow: '#f6dcc6', ...day, sun: '#ffdcb4', sunHeight: 0.4, deep: '#22395a' },
      { at: 0.7, skyTop: '#74a3c4', skyLow: '#e6edec', ...day, sunPower: 1.75, shade: '#a8bcdc', deep: '#22395a' },
      { at: 1, skyTop: '#6699c0', skyLow: '#e2ecee', ...day, sunPower: 1.7, shade: '#a8bcdc', sunHeight: 0.78, deep: '#22395a' },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) * 1.2 + slope(u, 42, -30, 11) * (0.8 + 0.4 * noise(s / 31, u / 37)),
    scatter: [
      { prop: 'pinoNevado', count: 30, from: 6.5, to: 76, size: [0.75, 1.6], tall: true, density: [1, 0.1] },
      { prop: 'rocaNevada', count: 10, from: 2.4, to: 34, size: [0.4, 1.9] },
      { prop: 'arbustoSeco', count: 80, from: 1.0, to: 18, size: [0.5, 0.95], density: [1, 0.12], tints: ['#a3ad90', '#b9b99a', '#90a08c'] },
      { prop: 'guijarros', count: 14, from: 0.7, to: 8, size: [0.9, 1.8], density: [1, 0.3], tints: ['#d8e0ea'] },
      { prop: 'hito', count: 1, from: 2.2, to: 2.8, size: [1, 1.4] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'peaks', color: '#8ba3c0', lit: '#c6d0d8', height: 156, haze: 0.54, snow: 0.34 },
      { shape: 'peaks', color: '#6d88aa', lit: '#b3c0cc', height: 108, haze: 0.32, snow: 0.42 },
      { shape: 'peaks', color: '#546f90', lit: '#94a6b4', height: 56, haze: 0.16, snow: 0.55 },
    ],
    drift: { kind: 'snow', colors: ['#ffffff'], count: 240 },
    birds: null,
    water: { color: '#7ea9c0', light: '#e6f1f2' },
  },
};
