/** Paletas, relieve y vegetación de cada ruta. */
import type { RouteId } from '../../shared/routes.ts';
import { noise, smooth } from './math.ts';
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

export interface Biome {
  ground: [string, string];
  patch: [string, string];
  path: string;
  edge: string;
  rock: string;
  rock2: string;
  strata: boolean;
  lights: Light[];
  /** Lado desde el que mira la cámara: -1 izquierda, 1 derecha. */
  camSide: 1 | -1;
  /** Altura extra del terreno a una distancia u del camino. */
  relief: (s: number, u: number) => number;
  scatter: Scatter[];
  far: { shape: 'peaks' | 'hills' | 'mesas'; colors: [string, string]; cap?: string; height: number; haze: number; gap?: number }[];
  drift: { kind: 'leaves' | 'snow' | 'pollen' | 'dust'; colors: string[]; count: number } | null;
  birds: string | null;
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
  sun: '#fff2cf', sunPower: 1.75, shade: '#cfdcff', shadePower: 2.45, sunHeight: 0.85, stars: 0,
} as const;

export const BIOMES: Record<RouteId, Biome> = {
  fuente: {
    ground: ['#93d654', '#93d654'],
    patch: ['#7cc648', '#7cc648'],
    path: '#f3d596',
    edge: '#c79a58',
    rock: '#a9afbd',
    rock2: '#c4c9d4',
    strata: false,
    lights: [
      { at: 0, skyTop: '#46b8f2', skyLow: '#d3f3ff', ...day },
      { at: 1, skyTop: '#3aa5ee', skyLow: '#fff0c4', ...day, sun: '#ffe9b0', sunHeight: 0.7 },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) + slope(u, 13, 7) * (0.7 + 0.5 * noise(s / 46, u / 60)),
    scatter: [
      { prop: 'roble', count: 5, from: 7, to: 44, size: [0.9, 1.5], tall: true, tints: ['#ffffff', '#e8ffd8', '#fff6c9'] },
      { prop: 'arbusto', count: 6, from: 3.2, to: 26, size: [0.6, 1.2] },
      { prop: 'hierba', count: 46, from: 1.5, to: 17, size: [0.7, 1.4] },
      { prop: 'flor', count: 36, from: 1.5, to: 13, size: [0.8, 1.4], tints: ['#ffffff', '#ff8fb1', '#ffd23f', '#b9a2ff', '#ff6b5e'] },
      { prop: 'roca', count: 2, from: 2.6, to: 20, size: [0.4, 1.1] },
      { prop: 'oveja', count: 2, from: 5, to: 19, size: [0.9, 1.1] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'hills', colors: ['#8fd0b0', '#79c3a4'], height: 58, haze: 0.42 },
      { shape: 'hills', colors: ['#7cc86c', '#6abb60'], height: 34, haze: 0.14 },
    ],
    drift: { kind: 'pollen', colors: ['#ffffff', '#fff3a8'], count: 90 },
    birds: '#3d4a6b',
    water: { color: '#3db7e4', light: '#b9f1ff' },
  },
  hayedo: {
    ground: ['#d9b64a', '#d2a544'],
    patch: ['#cf8b38', '#c97a35'],
    path: '#c48f63',
    edge: '#85553a',
    rock: '#8d8a94',
    rock2: '#a8a4ad',
    strata: false,
    lights: [
      { at: 0, skyTop: '#6fc6e6', skyLow: '#ffe9c2', ...day, sun: '#ffeab8', sunHeight: 0.62 },
      { at: 1, skyTop: '#74bbe8', skyLow: '#ffdc9c', ...day, sun: '#ffd795', shade: '#d9d3fb', sunHeight: 0.46 },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) * 1.15 + slope(u, 20, 9) * (0.75 + 0.4 * noise(s / 38, u / 50)),
    scatter: [
      { prop: 'haya', count: 15, from: 5.4, to: 42, size: [0.95, 1.6], tall: true, tints: ['#f0602c', '#f8902f', '#fbbf33', '#d8412d', '#f7a63a'] },
      { prop: 'arbustoSeco', count: 22, from: 1.7, to: 18, size: [0.6, 1.1] },
      { prop: 'seta', count: 6, from: 1.7, to: 9, size: [0.8, 1.7] },
      { prop: 'tronco', count: 1, from: 3.2, to: 13, size: [0.9, 1.3] },
      { prop: 'roca', count: 3, from: 2.6, to: 22, size: [0.5, 1.3] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'hills', colors: ['#d99a78', '#c98668'], height: 70, haze: 0.45 },
      { shape: 'hills', colors: ['#e0843f', '#cf7034'], height: 40, haze: 0.16 },
    ],
    drift: { kind: 'leaves', colors: ['#f0602c', '#fbbf33', '#d8412d'], count: 130 },
    birds: null,
    water: { color: '#4ba9c4', light: '#c8f0f2' },
  },
  faro: {
    ground: ['#a9da5e', '#a9da5e'],
    patch: ['#90c94e', '#90c94e'],
    path: '#fae7b8',
    edge: '#d3b071',
    rock: '#d9b48a',
    rock2: '#ecd0a5',
    strata: true,
    lights: [
      { at: 0, skyTop: '#2fb1ea', skyLow: '#dff9ff', ...day, sunHeight: 0.95 },
      { at: 0.7, skyTop: '#2ba3e8', skyLow: '#e6faff', ...day },
      { at: 1, skyTop: '#4b9de2', skyLow: '#ffd9a8', ...day, sun: '#ffe0a0', sunHeight: 0.5 },
    ],
    camSide: -1,
    relief: (s, u) => bumps(s, Math.min(u, 6)) + slope(u, 16, 0),
    scatter: [
      { prop: 'pinoPiñonero', count: 4, from: 8, to: 46, size: [0.9, 1.4], tall: true, side: -1 },
      { prop: 'arbusto', count: 7, from: 2.8, to: 24, size: [0.5, 1.1], tints: ['#ffffff', '#e9ffd0'] },
      { prop: 'hierba', count: 44, from: 1.5, to: 15, size: [0.7, 1.5] },
      { prop: 'flor', count: 16, from: 1.5, to: 11, size: [0.8, 1.3], tints: ['#ff9ecb', '#ffffff', '#ffd23f'] },
      { prop: 'roca', count: 3, from: 2.6, to: 7, size: [0.4, 1], tints: ['#ffe9cc'] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [{ shape: 'hills', colors: ['#93cfb0', '#7dc09d'], height: 46, haze: 0.35, gap: 1 }],
    drift: null,
    birds: '#ffffff',
    sea: { level: 2, color: '#1fa3d0', light: '#5fd6e6' },
    bend: 0.0009,
    water: { color: '#1fa3d0', light: '#5fd6e6' },
  },
  ibon: {
    ground: ['#84c968', '#9ccf7c'],
    patch: ['#6cb75a', '#84bd6c'],
    path: '#e2d1ac',
    edge: '#a18c69',
    rock: '#9aa3b5',
    rock2: '#b6bdcb',
    strata: false,
    lights: [
      { at: 0, skyTop: '#3f9fe8', skyLow: '#ffe6cf', ...day, sun: '#ffeec2', sunHeight: 0.5 },
      { at: 0.35, skyTop: '#2f8fe4', skyLow: '#cdecfb', ...day },
      { at: 1, skyTop: '#2a85de', skyLow: '#d6f2ff', ...day, sunHeight: 0.95 },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) * 1.3 + slope(u, 40, -20, 12) * (0.8 + 0.35 * noise(s / 33, u / 40)),
    scatter: [
      { prop: 'pino', count: 11, from: 6, to: 46, size: [0.85, 1.55], tall: true, density: [1, 0.5], tints: ['#ffffff', '#e4fff0', '#f6ffd9'] },
      { prop: 'roca', count: 8, from: 2.5, to: 30, size: [0.5, 2.1] },
      { prop: 'hierba', count: 34, from: 1.5, to: 15, size: [0.7, 1.2] },
      { prop: 'flor', count: 12, from: 1.5, to: 11, size: [0.7, 1.2], tints: ['#ffffff', '#8fa8ff', '#ffd23f'] },
      { prop: 'hito', count: 1, from: 2.2, to: 2.8, size: [0.9, 1.2] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'peaks', colors: ['#8fb2d8', '#6f94c1'], cap: '#ffffff', height: 128, haze: 0.4 },
      { shape: 'peaks', colors: ['#7391b8', '#5b799f'], cap: '#f3faff', height: 78, haze: 0.18 },
    ],
    drift: null,
    birds: '#2f3b5c',
    water: { color: '#1c93d2', light: '#8fe3f5' },
  },
  barrancos: {
    ground: ['#eeac68', '#ec9f5e'],
    patch: ['#e2954f', '#de8748'],
    path: '#fbdca2',
    edge: '#c1713c',
    rock: '#d5643a',
    rock2: '#f0a164',
    strata: true,
    lights: [
      { at: 0, skyTop: '#45b4e2', skyLow: '#ffeec6', ...day, sunHeight: 0.8 },
      { at: 0.55, skyTop: '#46a6da', skyLow: '#ffdf9f', ...day, sun: '#ffe6ab' },
      { at: 1, skyTop: '#7a6fc4', skyLow: '#ffb05e', ...day, sun: '#ffbe73', shade: '#dcc0f2', shadePower: 2.3, sunHeight: 0.32 },
    ],
    camSide: 1,
    relief: (s, u) => {
      const a = Math.abs(u) + noise(s / 13, u > 0 ? 3 : 9) * 3.2;
      const wall = smooth(15, 18.5, a) * 5.5 + smooth(24, 28, a) * 6.5 + smooth(37, 42, a) * 8;
      return bumps(s, u) * 0.7 + wall * (u < 0 ? 1 : 0.55);
    },
    scatter: [
      { prop: 'pita', count: 3, from: 4.2, to: 14, size: [0.8, 1.25], tall: true },
      { prop: 'chumbera', count: 3, from: 3.6, to: 14, size: [0.7, 1.3] },
      { prop: 'arbustoSeco', count: 24, from: 1.7, to: 14, size: [0.6, 1.2] },
      { prop: 'rocaRoja', count: 7, from: 2.6, to: 14, size: [0.35, 1.5] },
      { prop: 'hito', count: 1, from: 2.2, to: 2.8, size: [0.8, 1.1] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'mesas', colors: ['#e79a6c', '#d08056'], height: 74, haze: 0.42 },
      { shape: 'mesas', colors: ['#dd7a49', '#c2623a'], height: 46, haze: 0.16 },
    ],
    drift: { kind: 'dust', colors: ['#ffe3b0'], count: 60 },
    birds: '#5b3a36',
    water: { color: '#3aa7bd', light: '#b9ecec' },
  },
  cumbre: {
    ground: ['#7fae86', '#f4f9ff'],
    patch: ['#6b9c78', '#dfecfb'],
    path: '#d8cdbd',
    edge: '#9a93a0',
    rock: '#7f8aa3',
    rock2: '#98a3ba',
    strata: false,
    lights: [
      { at: 0, skyTop: '#1c2a63', skyLow: '#5a62a8', sun: '#a9b8ff', sunPower: 0.95, shade: '#8c9be6', shadePower: 2.2, sunHeight: 0.7, stars: 1 },
      { at: 0.14, skyTop: '#3a4f9c', skyLow: '#f5a58f', sun: '#ffc7a6', sunPower: 1.35, shade: '#b3b8f4', shadePower: 2.3, sunHeight: 0.24, stars: 0.35 },
      { at: 0.32, skyTop: '#4c9fe6', skyLow: '#ffe3cc', ...day, sun: '#ffe7bd', sunHeight: 0.5 },
      { at: 0.7, skyTop: '#2f8fe6', skyLow: '#dcf3ff', ...day, sunPower: 1.5, shadePower: 2.3 },
      { at: 1, skyTop: '#1f7fdf', skyLow: '#cdeeff', ...day, sunPower: 1.45, shadePower: 2.3, sunHeight: 1 },
    ],
    camSide: 1,
    relief: (s, u) => bumps(s, u) * 1.4 + slope(u, 42, -30, 11) * (0.8 + 0.4 * noise(s / 31, u / 37)),
    scatter: [
      { prop: 'pinoNevado', count: 11, from: 6, to: 46, size: [0.8, 1.5], tall: true, density: [1, 0.12] },
      { prop: 'rocaNevada', count: 9, from: 2.5, to: 30, size: [0.5, 2] },
      { prop: 'arbustoSeco', count: 12, from: 1.7, to: 14, size: [0.5, 0.9], density: [1, 0] },
      { prop: 'hito', count: 1, from: 2.2, to: 2.8, size: [1, 1.4] },
      { prop: 'poste', count: 1, from: 1.75, to: 1.8, size: [1, 1] },
    ],
    far: [
      { shape: 'peaks', colors: ['#9db9e4', '#7b99cc'], cap: '#ffffff', height: 140, haze: 0.4 },
      { shape: 'peaks', colors: ['#7f98c6', '#647eb0'], cap: '#ffffff', height: 88, haze: 0.18 },
    ],
    drift: { kind: 'snow', colors: ['#ffffff'], count: 260 },
    birds: null,
    water: { color: '#7cc4ea', light: '#e9f9ff' },
  },
};
