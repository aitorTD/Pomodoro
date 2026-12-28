/**
 * Las paradas del camino. Cada una se modela en su propio espacio: el camino
 * pasa por x = 0 a lo largo de z, y la zona de descanso queda hacia +x.
 */
import * as THREE from 'three';
import type { StopKind } from '../../shared/routes.ts';
import { blend, Sculpt } from './geo.ts';
import type { Vec3 } from './geo.ts';
import {
  bench, bucket, campfire, chimney, CREAM, doorAt, drystone, house, IRON, logSeat, MOSS, paving, pot, railing, roof, sprout,
  STONE, STONE_LIGHT, tent, turned, wall, windowAt, WOOD, WOOD_DARK, WOOD_LIGHT, woodpile,
} from './masonry.ts';
import { lerp, noise, smooth, TAU } from './math.ts';
import { cutEnd } from './props.ts';

export interface Seat {
  x: number;
  z: number;
  /** Hacia dónde mira: 0 es +z, π/2 es +x. */
  yaw: number;
  height: number;
  /** Con los pies colgando sobre el agua. */
  dangle?: boolean;
}

/** Tela tendida que ondea: cuelga de su borde de arriba. */
export interface Cloth {
  at: Vec3;
  yaw: number;
  w: number;
  h: number;
  color: string;
}

export interface Landmark {
  body: THREE.BufferGeometry;
  seat: Seat;
  /** Rodeo para llegar al asiento sin atravesar nada. */
  via?: { x: number; z: number };
  dog: { x: number; z: number; yaw: number; y?: number };
  pack: { x: number; z: number; yaw: number; y?: number };
  /** Suelo de tablas por encima de la hierba. */
  deck?: { x: [number, number]; z: number; y: number };
  fire?: Vec3;
  smoke?: Vec3;
  /** Agua en calma: centro, radio y altura. */
  pool?: { x: number; z: number; r: number; y: number };
  /** Agua en una pila rectangular. */
  basinWater?: { x: number; z: number; w: number; d: number; y: number };
  /** Chorro que cae de un punto a otro. */
  spout?: { from: Vec3; to: Vec3 };
  /** Lámpara giratoria del faro. */
  beam?: Vec3;
  cloths?: Cloth[];
  /** Barca que se mece en el agua. */
  boat?: { geo: THREE.BufferGeometry; at: Vec3; yaw: number };
  /** Hueco excavado en el terreno para un lago. */
  basin?: { x: number; r: number };
  flag?: { at: Vec3; color: string; size: number };
  /** Desde dónde mira la cámara durante el descanso, en el espacio de la parada. */
  view: { yaw: number; pitch: number; dist: number; lift?: number };
}

const FACE_PATH = -Math.PI / 2;
const FACE_AWAY = Math.PI / 2;
const front = { yaw: 0, pitch: 0.2, dist: 7.6 };
const TILES = ['#c9775a', '#d98a68', '#bd6b52', '#dd9a76', '#cf8062'];
const SLATES = ['#5f6779', '#6f7889', '#565e70', '#7d8798', '#677084'];
const SHAKES = ['#8a5c50', '#9d6e5e', '#7c5049', '#a67a68', '#8f6355'];

const peña = (s: Sculpt, x: number, z: number, r: number, low = STONE, high = STONE_LIGHT, detail = 2, sink = 0.3) =>
  s.rock(r, low, { at: [x, r * sink, z], rot: [0, x * 3 + z, 0], scale: [1.2, 0.85, 1], top: high }, detail);

/** Seta grande, con laminillas, anillo y sombrero ondulado. */
const toadstool = (s: Sculpt, x: number, z: number, k: number, low: string, high: string) => {
  const lean = (s.random() - 0.5) * 0.16 * k;
  s.of('liso');
  s.limb([[x, -0.05, z], [x - lean * 0.4, 0.4 * k, z], [x + lean, 0.86 * k, z]], [0.22 * k, 0.13 * k, 0.12 * k], '#f8ecd6', { sides: 12, steps: 4, rough: 0.08 });
  s.sheet(18, 2, (u, v) => {
    const a = u * TAU;
    const r = lerp(0.13, 0.2 + Math.sin(a * 5) * 0.018, v) * k;
    return [x + lean * 0.7 + Math.cos(a) * r, (0.66 - v * 0.11) * k, z + Math.sin(a) * r];
  }, (_u, v) => blend('#fffaf0', '#ecd6b4', v));
  s.sheet(36, 3, (u, v) => {
    const a = u * TAU;
    const r = lerp(0.12, 0.6, v) * k;
    return [x + lean + Math.sin(a) * r, (0.8 - 0.05 * v + (Math.round(u * 36) % 2 ? 0.018 : 0)) * k, z + Math.cos(a) * r];
  }, (u, v) => (Math.round(u * 36) % 2 ? blend('#f0dcbc', '#d9bb92', v) : '#c7a47c'), { single: true });
  s.sheet(24, 8, (u, v) => {
    const a = u * TAU;
    const e = (1 - v) * 1.52;
    const wave = 1 + Math.sin(a * 3 + x * 9) * 0.045 * v;
    return [x + lean + Math.cos(a) * Math.cos(e) * 0.64 * k * wave, (0.76 + Math.sin(e) * 0.42 - (v > 0.95 ? 0.03 : 0)) * k, z + Math.sin(a) * Math.cos(e) * 0.64 * k * wave];
  }, (u, v) => blend(high, low, v * 0.85 + noise(Math.cos(u * TAU) * 3 + x, v * 4 + Math.sin(u * TAU) * 3) * 0.35), { single: true });
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4 + x;
    const e = 0.35 + ((i * 0.37) % 1) * 0.95;
    s.ball((0.045 + (i % 3) * 0.018) * k, '#fff6e6', { at: [x + lean + Math.sin(a) * Math.cos(e) * 0.64 * k, (0.76 + Math.sin(e) * 0.42) * k, z + Math.cos(a) * Math.cos(e) * 0.64 * k], scale: [1, 0.5, 1], rot: [Math.cos(a) * Math.cos(e), 0, -Math.sin(a) * Math.cos(e)] }, 7);
  }
};

/** Barca de remos, con sus cuadernas, bancos y remos dentro. */
const rowboat = () => {
  const s = new Sculpt(61).of('madera');
  const beam = (u: number) => 0.62 * Math.sin(Math.min(1, u * 1.18) * Math.PI * 0.5 + (u > 0.85 ? (u - 0.85) * 1.4 : 0)) ** 0.8;
  const hull = (u: number, v: number, off = 0): Vec3 => {
    const w = beam(u) - off;
    const a = (v - 0.5) * Math.PI;
    return [Math.sin(a) * Math.max(0.01, w) * (0.72 + 0.28 * Math.abs(Math.sin(a))), 0.42 - Math.cos(a) ** 0.7 * (0.46 - off) + (1 - u) ** 3 * 0.24 + u ** 6 * 0.08, lerp(1.75, -1.35, u)];
  };
  s.sheet(16, 14, (u, v) => hull(u, v), (_u, v) => (Math.abs(v - 0.5) > 0.4 ? '#c8583f' : Math.floor(Math.abs(v - 0.5) * 22) % 2 ? '#f4ead6' : '#e8dcc4'), { single: true });
  s.sheet(16, 14, (u, v) => hull(u, 1 - v, 0.04), (_u, v) => (Math.floor(v * 11) % 2 ? '#a9805e' : '#ba9170'), { single: true });
  for (const v of [0, 1]) s.limb([0, 0.15, 0.4, 0.7, 1].map((u) => hull(u, v)), [0.035, 0.04, 0.04, 0.04, 0.035], '#8a6248', { sides: 6, steps: 4 });
  for (const u of [0.3, 0.55, 0.8]) {
    const w = beam(u) * 1.9;
    s.slab([w, 0.04, 0.24], '#b58b68', { at: [0, 0.26, lerp(1.75, -1.35, u)] }, 0.01);
  }
  s.slab([beam(0.97) * 1.5, 0.42, 0.05], '#c8583f', { at: [0, 0.26, -1.36] }, 0.02);
  for (const k of [-1, 1]) {
    s.limb([[k * 0.2, 0.33, 1.1], [k * 0.26, 0.31, -0.8]], [0.018, 0.02], '#d6b48c', { sides: 6, steps: 1 });
    s.slab([0.11, 0.02, 0.42], '#e9d3ae', { at: [k * 0.27, 0.31, -1.0] }, 0.008);
  }
  s.ring(0.1, 0.022, '#e5d6b0', { at: [0, 0.31, 1.3], rot: [Math.PI / 2, 0, 0], stuff: 'paja' }).ring(0.065, 0.02, '#e5d6b0', { at: [0, 0.335, 1.3], rot: [Math.PI / 2, 0, 0], stuff: 'paja' });
  return s.build({ cells: 40, ground: false });
};

/** Arco de roca: una barra que nace del suelo, pasa por encima del camino y vuelve a bajar. */
const rockArch = (s: Sculpt, path: readonly (readonly [x: number, y: number, z: number, r: number])[], low: string, high: string) => {
  const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(x, y, z)));
  const p = new THREE.Vector3();
  const d = new THREE.Vector3();
  const side = new THREE.Vector3();
  const up = new THREE.Vector3();
  const place = (u: number, v: number): Vec3 => {
    curve.getPointAt(u, p);
    curve.getTangentAt(u, d);
    side.set(0, 0, 1);
    up.crossVectors(side, d).normalize();
    const f = u * (path.length - 1);
    const i = Math.min(path.length - 2, Math.floor(f));
    const r = lerp(path[i]![3], path[i + 1]![3], f - i);
    const a = v * TAU;
    // Sección de bloque gastado, con repisas y panzas.
    const [c, n] = [Math.cos(a), Math.sin(a)];
    const block = (Math.abs(c) ** 5 + Math.abs(n) ** 5) ** (-1 / 5);
    const q = [p.x + up.x * n * r, p.y + up.y * n * r, p.z + c * r] as const;
    const shelf = Math.abs(((q[1] * 0.85 + noise(q[0] * 0.3, q[2] * 0.4) * 0.8) % 1) - 0.5) * 0.22;
    const k = r * (0.86 * lerp(1, block, 0.62) + shelf + noise(q[0] * 0.5 + 3, q[1] * 0.55 + q[2] * 0.5) * 0.2 + noise(q[0] * 1.4, q[1] * 1.6 + q[2]) * 0.07);
    return [p.x + up.x * n * k, p.y + up.y * n * k, p.z + c * k * 0.92];
  };
  s.sheet(64, 26, place, (u, v) => {
    const q = place(u, v);
    return blend(low, high, 0.2 + q[1] * 0.065 + noise(q[0] * 0.3, q[1] * 0.4 + q[2] * 0.3) * 0.35);
  }, { single: true, stuff: 'estrato' });
};

const makers: Record<StopKind, () => Landmark> = {
  fuente: () => {
    const s = new Sculpt(101);
    // Frontal de sillares con frontón curvo; el caño sale de una roseta.
    const x = 6.6;
    const rows = [[-0.72, 0, 0.72], [-0.36, 0.36], [-0.72, 0, 0.72], [-0.36, 0.36]];
    rows.forEach((row, r) => row.forEach((z) => s.slab([0.52, 0.36, row.length > 2 ? 0.7 : z ? 1.06 : 0.7], blend(STONE, STONE_LIGHT, s.random()), { at: [x, 0.18 + r * 0.37, z * (row.length > 2 ? 1 : 1.48)], stuff: 'piedra' }, 0.035, 0.012)));
    s.slab([0.66, 0.13, 2.36], STONE_LIGHT, { at: [x - 0.02, 1.54, 0], stuff: 'piedra' }, 0.04, 0.01);
    s.sheet(16, 6, (u, v) => [x - 0.24, 1.6 + Math.sin(u * Math.PI) * 0.86 * v, -Math.cos(u * Math.PI) * 0.98 * (0.2 + v * 0.8)], (u, v) => blend(STONE, STONE_LIGHT, 0.5 + v * 0.4 + noise(u * 6, v * 3) * 0.3), { single: true, stuff: 'piedra' });
    for (let i = 0; i < 9; i++) {
      const a = ((i + 0.5) / 9) * Math.PI;
      s.slab([i === 4 ? 0.62 : 0.56, i === 4 ? 0.3 : 0.22, 0.43 - Math.abs(i - 4) * 0.008], blend(STONE_LIGHT, STONE, (i % 3) * 0.3), { at: [x, 1.62 + Math.sin(a) * 0.9, -Math.cos(a) * 1.0], rot: [a - Math.PI / 2, 0, 0], stuff: 'piedra' }, 0.03, 0.01);
    }
    s.turned([[0.0001, 0.05], [0.1, 0.055], [0.13, 0.02], [0.2, 0.03], [0.23, 0]], STONE_LIGHT, { at: [x - 0.27, 1.95, 0], rot: [0, 0, Math.PI / 2], stuff: 'piedra' }, 18);
    s.of('metal').turned([[0.0001, 0.07], [0.07, 0.07], [0.12, 0.02], [0.13, 0]], '#b98d56', { at: [x - 0.26, 1.13, 0], rot: [0, 0, Math.PI / 2] }, 14);
    s.limb([[x - 0.26, 1.13, 0], [x - 0.46, 1.14, 0], [x - 0.6, 1.09, 0]], [0.035, 0.032, 0.042], '#c79a5f', { sides: 9, steps: 3 });
    // Pila monolítica con el borde redondeado y el rebosadero.
    for (const [sx, sz, w, d] of [[5.3, 0, 0.17, 2.4], [6.26, 0, 0.17, 2.4], [5.78, 1.12, 0.94, 0.17], [5.78, -1.12, 0.94, 0.17]] as const) s.slab([w, 0.66, d], STONE, { at: [sx, 0.33, sz], top: STONE_LIGHT, stuff: 'piedra' }, 0.05, 0.012);
    s.slab([0.9, 0.1, 2.2], '#5d8d92', { at: [5.78, 0.2, 0], stuff: 'liso' });
    paving(s, [[4.75, 0.7, 0.8, 0.9], [4.72, -0.35, 0.86, 0.95], [4.8, 1.65, 0.7, 0.75], [3.85, 0.15, 0.7, 0.8], [3.05, -0.35, 0.66, 0.6], [2.2, 0.1, 0.6, 0.62], [4.75, -1.4, 0.75, 0.8]]);
    drystone(s, [6.75, 1.3], [7.3, 4.2], 0.62);
    drystone(s, [6.75, -1.3], [7.4, -3.6], 0.62);
    peña(s, 7.8, 2.4, 0.5);
    peña(s, 7.9, -2.3, 0.6);
    s.wash(MOSS, (px, y, pz, up) => (px > 4.6 ? Math.max(0, noise(px * 3, pz * 2.4 + y * 2) * 0.9 - 0.1) * (y < 0.75 ? 1 : 0.5) + (up > 0.6 ? 0.18 : 0) : 0));
    sprout(s, [[5.1, 1.5, 0.24, 'fern'], [6.9, 1.7, 0.42, 'fern'], [6.95, -1.6, 0.4, 'fern'], [5.0, -1.35, 0.2], [5.15, -0.9, 0.16, 'clover'], [5.12, 0.6, 0.17, 'clover'], [4.5, 2.1, 0.2, 'daisy'], [6.4, 2.4, 0.22, 'daisy'], [6.3, -2.5, 0.25, 'thistle'], [5.7, 2.2, 0.2], [5.9, -2.0, 0.22]]);
    logSeat(s, 4.1, 2.9, Math.PI / 2 + 0.5);
    return {
      body: s.build({ cells: 72 }),
      seat: { x: 3.95, z: 2.8, yaw: FACE_PATH + 0.5, height: 0.48 },
      dog: { x: 3.7, z: 0.9, yaw: FACE_PATH },
      pack: { x: 4.5, z: 4.2, yaw: 0.4 },
      spout: { from: [5.99, 1.07, 0], to: [5.82, 0.56, 0] },
      basinWater: { x: 5.78, z: 0, w: 0.82, d: 2.1, y: 0.56 },
      view: { ...front, yaw: 0.15 },
    };
  },

  claro: () => {
    const s = new Sculpt(102);
    logSeat(s, 4.3, 0, Math.PI / 2, 2.1);
    // Un tocón de mesa, una peña con musgo y las setas que dan nombre al claro.
    s.limb([[3.7, -0.1, 1.9], [3.7, 0.16, 1.9], [3.71, 0.48, 1.9]], [0.6, 0.44, 0.41], '#8f7560', { sides: 14, steps: 3, rough: 0.14, stuff: 'corteza' });
    cutEnd(s, 0.39, [3.71, 0.592, 1.9], [-Math.PI / 2, 0, 0]);
    for (let i = 0; i < 5; i++) {
      const a = i * 1.26 + 0.4;
      s.limb([[3.7 + Math.cos(a) * 0.32, 0.24, 1.9 + Math.sin(a) * 0.32], [3.7 + Math.cos(a) * 0.58, 0.08, 1.9 + Math.sin(a) * 0.58], [3.7 + Math.cos(a) * 0.86, -0.06, 1.9 + Math.sin(a) * 0.86]], [0.15, 0.1, 0.03], '#8f7560', { sides: 6, steps: 2, stuff: 'corteza' });
    }
    peña(s, 7.4, -1.3, 1.45, STONE, STONE_LIGHT, 4, 0.34);
    peña(s, 6.3, 0.95, 0.62, STONE, STONE_LIGHT, 3);
    peña(s, 8.4, 0.9, 0.8, STONE, STONE_LIGHT, 2);
    s.limb([[8.9, 0.3, 3.6], [7.5, 0.36, 3.3], [6.2, 0.3, 3.75]], [0.32, 0.29, 0.25], '#8a705c', { sides: 12, steps: 4, rough: 0.16, stuff: 'corteza' });
    cutEnd(s, 0.25, [6.13, 0.3, 3.78], [0, -Math.PI / 2 - 0.35, 0]);
    s.wash('#9aa850', (x, y, z, up) => (x > 5.4 || y < 0.2 ? smooth(0.4, 0.95, up + noise(x * 2.2, z * 2.2 + y) * 0.5) * 0.92 + smooth(0.3, 0, y) * 0.4 : 0));
    ([
      [5.5, -1.75, 0.5], [5.95, -1.3, 0.34], [5.3, -2.2, 0.27], [5.55, 1.75, 0.4], [5.2, 2.05, 0.25], [5.95, 2.05, 0.3], [5.75, -0.25, 0.23], [4.1, 2.95, 0.24],
    ] as const).forEach(([x, z, k], i) => (i % 3 === 1 ? toadstool(s, x, z, k, '#b8743f', '#e2ab6c') : toadstool(s, x, z, k, '#a33a2b', '#d9644a')));
    sprout(s, [[6.0, -2.4, 0.42, 'fern'], [6.5, 1.8, 0.38, 'fern'], [8.2, -2.6, 0.5, 'fern'], [8.4, 2.3, 0.46, 'fern'], [5.0, 3.0, 0.3, 'fern'], [4.6, -2.3, 0.28, 'fern'], [7.2, 3.9, 0.36, 'fern'], [5.7, 0.5, 0.18, 'clover'], [5.1, -1.2, 0.18, 'clover'], [4.4, 2.2, 0.17, 'clover'], [6.6, 2.9, 0.2, 'clover']], '#c6a955');
    return {
      body: s.build({ cells: 72 }),
      seat: { x: 4.2, z: 0, yaw: FACE_PATH, height: 0.48 },
      dog: { x: 3.4, z: -1.5, yaw: FACE_PATH + 0.4 },
      pack: { x: 4.4, z: -1.45, yaw: -0.4 },
      view: front,
    };
  },

  cabana: () => {
    const s = new Sculpt(103);
    const yaw = FACE_PATH + 0.25;
    const { geo, smoke } = house({
      w: 4, d: 3.4, h: 2.1, pitch: 0.7, wall: '#a4805f', wallTop: '#c79f79', stuff: 'tablas', roof: 'laja', tones: SHAKES,
      door: '#5b9a8b', style: { trim: '#f3ead9', shutters: '#5b9a8b', flowers: '#e8705c' },
    });
    s.include(geo, { at: [8.4, 0, -1.2], rot: [0, yaw, 0] });
    bench(s, 4.6, 1.4, FACE_PATH);
    woodpile(s, 6.75, 2.75, FACE_PATH + 0.12);
    // Tajo con el hacha clavada y astillas.
    s.limb([[5.7, -0.05, 4.1], [5.7, 0.42, 4.1]], [0.33, 0.27], '#8f7560', { sides: 12, steps: 2, rough: 0.1, stuff: 'corteza' });
    cutEnd(s, 0.27, [5.7, 0.49, 4.1], [-Math.PI / 2, 0, 0]);
    s.limb([[5.66, 0.55, 4.08], [5.5, 0.82, 4.0], [5.28, 1.02, 3.9]], [0.022, 0.024, 0.028], WOOD_LIGHT, { sides: 7, steps: 2, stuff: 'madera' });
    s.slab([0.06, 0.24, 0.14], '#a3abb5', { at: [5.68, 0.55, 4.09], rot: [0.1, 0.4, -0.5], stuff: 'metal' }, 0.024);
    for (let i = 0; i < 7; i++) s.slab([0.13, 0.03, 0.06], '#dcbc90', { at: [5.3 + s.random() * 0.8, 0.015, 3.6 + s.random() * 0.9], rot: [0, s.random() * 3, 0], stuff: 'madera' }, 0.01);
    paving(s, [[5.95, -0.55, 0.8, 0.8], [5.1, -0.35, 0.7, 0.72], [4.25, -0.1, 0.66, 0.7], [3.4, -0.35, 0.62, 0.6], [2.55, -0.1, 0.6, 0.6]]);
    bucket(s, [6.3, 0, 1.2]);
    sprout(s, [[6.2, -2.9, 0.26, 'daisy'], [6.5, -3.4, 0.3], [6.1, 0.4, 0.22, 'thistle'], [7.0, -3.9, 0.32, 'fern'], [5.0, 4.4, 0.2], [6.2, 4.5, 0.22], [5.3, 2.7, 0.18, 'daisy'], [6.6, 1.5, 0.22]]);
    return {
      body: s.build({ cells: 72 }),
      seat: { x: 4.6, z: 1.4, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 3.7, z: -0.1, yaw: FACE_PATH + 0.3 },
      pack: { x: 4.5, z: 2.75, yaw: 0.3 },
      smoke: turned(smoke, 8.4, -1.2, yaw),
      view: { yaw: -0.12, pitch: 0.17, dist: 8.6 },
    };
  },

  mirador: () => {
    const s = new Sculpt(104);
    railing(s, 7.4, -4, 4);
    drystone(s, [7.75, -4.2], [7.75, 4.2], 0.34);
    bench(s, 5, 0, FACE_AWAY);
    // Catalejo de moneda sobre su columna.
    s.of('metal').turned([[0.0001, 0.02], [0.24, 0.02], [0.24, 0.07], [0.13, 0.12], [0.075, 0.2], [0.065, 1.1], [0.11, 1.18], [0.0001, 1.2]], '#5b6579', { at: [6.7, 0, 2.2], top: '#7f8aa0' }, 16);
    s.soft([0.15, 0.24, 0.2], 0.05, '#c8553d', { at: [6.7, 1.3, 2.2] });
    for (const z of [2.09, 2.31]) {
      s.turned([[0.0001, -0.34], [0.05, -0.34], [0.06, -0.26], [0.075, -0.2], [0.075, 0.12], [0.1, 0.18], [0.105, 0.38], [0.085, 0.38], [0.08, 0.3], [0.0001, 0.3]], '#c8553d', { at: [6.74, 1.47, z], rot: [0, 0, -Math.PI / 2 + 0.1], top: '#e27a5c' }, 14);
      s.ring(0.1, 0.014, '#e9c97c', { at: [7.1, 1.43, z], rot: [0, Math.PI / 2, 0] });
    }
    // Mesa de orientación con las cumbres grabadas.
    s.limb([[6.5, -0.1, -2.4], [6.5, 0.4, -2.4], [6.5, 0.84, -2.4]], [0.5, 0.36, 0.46], STONE, { sides: 12, steps: 3, rough: 0.12, top: STONE_LIGHT, stuff: 'muro' });
    s.sheet(28, 5, (u, v) => {
      const a = u * TAU;
      return [6.5 + Math.cos(a) * v * 0.62, 0.94 - Math.cos(a) * v * 0.12, -2.4 - Math.sin(a) * v * 0.62];
    }, (u, v) => (v > 0.85 ? '#b98f5c' : v > 0.62 && Math.round(u * 28) % 2 ? '#c9b48a' : v < 0.25 ? '#c8553d' : '#f4ead2'), { single: true, stuff: 'cal' });
    s.turned([[0.66, -0.05], [0.68, 0], [0.62, 0.025]], '#a87f52', { at: [6.5, 0.925, -2.4], rot: [0, 0, -0.19], stuff: 'metal' }, 28);
    paving(s, [[5.6, 0.9, 0.9, 0.8], [6.4, 0.6, 0.8, 0.9], [6.5, 1.5, 0.75, 0.75], [5.7, -0.1, 0.8, 0.9], [6.5, -0.45, 0.85, 0.85], [5.6, -1.2, 0.9, 0.9], [6.5, -1.5, 0.8, 0.8], [4.7, -1.5, 0.8, 0.7], [3.9, -1.2, 0.7, 0.7], [3, -1.35, 0.66, 0.6], [2.2, -1.1, 0.6, 0.6], [6.5, 2.7, 0.8, 0.8], [5.6, 1.9, 0.8, 0.9]]);
    peña(s, 5.4, 4.6, 0.6, STONE, STONE_LIGHT, 3);
    peña(s, 4.6, 5.1, 0.34);
    sprout(s, [[5.0, 4.0, 0.24, 'thistle'], [6.1, 4.3, 0.26, 'thistle'], [4.2, -2.9, 0.22, 'daisy'], [7.2, -4.2, 0.3], [7.1, 3.2, 0.25], [4.4, 1.3, 0.18, 'clover'], [5.0, -2.6, 0.2], [7.1, -0.9, 0.22]]);
    return {
      body: s.build({ cells: 72 }),
      seat: { x: 5, z: 0, yaw: FACE_AWAY, height: 0.5 },
      via: { x: 5.6, z: -1.6 },
      dog: { x: 5.9, z: -1.1, yaw: FACE_AWAY },
      pack: { x: 5, z: 1.4, yaw: 2 },
      view: { yaw: 0.35, pitch: 0.3, dist: 7 },
    };
  },

  cala: () => {
    const s = new Sculpt(105);
    s.of('madera');
    // Mesa de merendero, tabla a tabla.
    for (let i = 0; i < 6; i++) s.slab([0.18, 0.055, 2.3], blend(WOOD_LIGHT, WOOD, s.random() * 0.6), { at: [4.92 + i * 0.192, 0.86, (s.random() - 0.5) * 0.03] }, 0.012, 0.004);
    for (const x of [4.4, 6.4]) {
      for (const k of [-0.1, 0.1]) s.slab([0.185, 0.055, 2.2], blend(WOOD_LIGHT, WOOD, s.random() * 0.6), { at: [x + k, 0.475, 0] }, 0.012, 0.004);
    }
    for (const z of [-0.8, 0.8]) {
      s.slab([2.25, 0.1, 0.07], WOOD, { at: [5.4, 0.4, z] }, 0.014);
      for (const k of [-1, 1]) s.slab([0.1, 1.02, 0.07], WOOD, { at: [5.4 + k * 0.42, 0.42, z + 0.06], rot: [0, 0, k * 0.42] }, 0.014);
      s.slab([1.0, 0.09, 0.07], WOOD, { at: [5.4, 0.79, z] }, 0.014);
    }
    // Mantel de cuadros, que cae por los dos lados con sus pliegues.
    s.sheet(18, 12, (u, v) => {
      const across = (u - 0.5) * 1.72;
      const over = Math.max(0, Math.abs(across) - 0.58);
      const px = Math.sign(across) * Math.min(0.58 + over * 0.12, Math.abs(across));
      const pz = -0.05 + (v - 0.5) * 1.45;
      return [5.4 + px + Math.sign(across) * Math.sin(v * 16) * 0.025 * Math.min(1, over * 6), 0.897 - over * 0.96, pz + Math.sin(u * 30) * 0.008];
    }, (u, v) => {
      const [a, b] = [Math.floor(u * 9) % 2, Math.floor(v * 8) % 2];
      return a && b ? '#c8472f' : a || b ? '#e79a86' : '#fffaf0';
    }, { stuff: 'tela' });
    // Cesta de mimbre, sandía abierta, botella, vasos y un libro.
    s.of('paja').turned([[0.0001, 0], [0.19, 0], [0.24, 0.08], [0.25, 0.24], [0.27, 0.27], [0.24, 0.28]], '#c89a62', { at: [5.5, 0.9, 0.82], scale: [1.15, 1, 0.85], top: '#e8c794' }, 20);
    s.ring(0.21, 0.02, '#b98a55', { at: [5.5, 1.16, 0.82], scale: [1.15, 1.1, 1] }, Math.PI);
    s.sheet(6, 6, (u, v) => [5.5 + (u - 0.5) * 0.5, 1.17 + Math.sin(u * 5) * Math.sin(v * 4) * 0.05, 0.82 + (v - 0.5) * 0.4], (u, v) => ((Math.floor(u * 6) + Math.floor(v * 6)) % 2 ? '#7fb0b2' : '#fffaf0'), { stuff: 'tela' });
    s.of('liso');
    s.sheet(16, 10, (u, v) => [5.3 + Math.cos(u * TAU) * Math.sin(v * 3.14) * 0.2, 1.07 + Math.cos(v * 3.14) * 0.18, -0.42 + Math.sin(u * TAU) * Math.sin(v * 3.14) * 0.24], (u) => (Math.floor(u * 16) % 2 ? '#3f7d4f' : '#8cbc74'), { single: true });
    for (const [px, pz, q] of [[5.05, 0.18, 0.3], [5.72, -0.25, 1.4]] as const) {
      s.sheet(10, 3, (u, v) => [px + Math.cos(u * Math.PI) * 0.17 * v * Math.cos(q), 0.915 + Math.sin(u * Math.PI) * 0.16 * v, pz + Math.cos(u * Math.PI) * 0.17 * v * Math.sin(q)], (_u, v) => (v > 0.9 ? '#4f8f5b' : v > 0.6 ? '#f6e8cf' : '#e0503f'));
    }
    s.turned([[0.0001, 0], [0.05, 0], [0.055, 0.03], [0.055, 0.2], [0.022, 0.29], [0.022, 0.36], [0.028, 0.37], [0.0001, 0.37]], '#5b8f7d', { at: [5.75, 0.9, 0.25], top: '#a4ccb4' }, 12);
    for (const [px, pz] of [[5.6, 0.05], [5.15, 0.45]] as const) s.turned([[0.034, 0], [0.042, 0.1], [0.036, 0.1], [0.03, 0.01]], '#dfeeea', { at: [px, 0.9, pz] }, 10);
    // Sombrilla de gajos, con el borde ondulado y las varillas a la vista.
    s.limb([[6.98, -0.1, -1.3], [6.88, 1.5, -1.3], [6.77, 3.36, -1.3]], [0.04, 0.034, 0.028], CREAM, { sides: 8, steps: 2, stuff: 'madera' });
    s.sheet(40, 7, (u, v) => {
      const a = u * TAU;
      const rib = Math.abs(Math.sin(a * 4));
      const r = 1.72 * v * (1 - 0.05 * rib);
      const drop = v > 0.9 ? 0.12 + 0.05 * rib : 0;
      return [6.79 + Math.cos(a) * Math.min(r, 1.6) + 0.02 * v, 3.3 - v * v * 0.55 - rib * 0.045 * v - drop, -1.3 + Math.sin(a) * Math.min(r, 1.6)];
    }, (u, v) => (v > 0.92 ? '#f3bd55' : Math.floor(u * 8) % 2 ? '#fffaf0' : '#f3bd55'), { stuff: 'tela' });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU;
      s.limb([[6.8, 3.22, -1.3], [6.79 + Math.cos(a) * 0.8, 3.12, -1.3 + Math.sin(a) * 0.8], [6.79 + Math.cos(a) * 1.55, 2.78, -1.3 + Math.sin(a) * 1.55]], [0.012, 0.012, 0.008], '#d9c9a4', { sides: 4, steps: 2, stuff: 'metal' });
    }
    s.ball(0.05, '#f3bd55', { at: [6.77, 3.38, -1.3] }, 8);
    railing(s, 8.6, -4, 4);
    // Salvavidas colgado de la valla.
    for (let i = 0; i < 8; i++) s.ring(0.27, 0.07, i % 2 ? '#fffaf0' : '#e06a4c', { at: [8.44, 0.72, 2.4], rot: [0, Math.PI / 2, 0].map((v, k) => (k === 0 ? (i / 8) * TAU : v)) as unknown as Vec3, stuff: 'liso' }, TAU / 8);
    peña(s, 7.6, 3.9, 0.42, '#a68e78', '#dcc8a8');
    sprout(s, [[7.8, 3.4, 0.24, 'thistle'], [7.6, -3.4, 0.28, 'thistle'], [4.2, 2.6, 0.18, 'daisy'], [6.8, 2.6, 0.2, 'daisy'], [8.2, -1.8, 0.24], [8.1, 0.6, 0.22], [4.0, -2.6, 0.2]], '#b7bd76');
    return {
      body: s.build({ cells: 76 }),
      seat: { x: 4.4, z: 0.1, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 3.4, z: 1.4, yaw: FACE_PATH - 0.4 },
      pack: { x: 3.9, z: -1.5, yaw: 0.6 },
      view: { yaw: -0.25, pitch: 0.2, dist: 7.6 },
    };
  },

  faro: () => {
    const s = new Sculpt(106);
    const x = 8.2;
    const z = -1.5;
    const at: Vec3 = [x, 0, z];
    // Basamento de sillares en dos hiladas.
    for (const [r, y, n] of [[2.35, 0.16, 18], [2.05, 0.46, 16]] as const) {
      for (let i = 0; i < n; i++) {
        const a = ((i + (y > 0.3 ? 0.5 : 0)) / n) * TAU;
        s.slab([0.62, 0.3, (TAU * r) / n - 0.015], blend(STONE, STONE_LIGHT, s.random()), { at: [x + Math.cos(a) * (r - 0.3), y, z + Math.sin(a) * (r - 0.3)], rot: [0, -a, 0], stuff: 'piedra' }, 0.035, 0.012);
      }
    }
    s.turned([[0.0001, 0.6], [1.8, 0.6]], STONE_LIGHT, { at, stuff: 'piedra' }, 24);
    // Torre encalada con franjas pintadas a mano.
    const radius = (h: number) => 0.92 + 0.62 * (1 - h) ** 1.35;
    for (let band = 0; band < 5; band++) {
      const edge = (u: number, k: number) => (k <= 0 ? 0 : k >= 5 ? 1 : k / 5 + Math.sin(u * TAU * 3 + k) * 0.0016);
      s.sheet(30, 6, (u, v) => {
        const h = lerp(edge(u, band), edge(u, band + 1), v);
        return [x + Math.sin(u * TAU) * radius(h), 0.55 + h * 7.55, z + Math.cos(u * TAU) * radius(h)];
      }, (_u, v) => (band % 2 ? blend('#bd4632', '#d9694c', (band + v) / 5) : blend('#f0e8da', '#fffdf6', (band + v) / 4)), { single: true, stuff: 'cal' });
    }
    // Balcón sobre ménsulas.
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      s.slab([0.3, 0.2, 0.11], '#e9e2d4', { at: [x + Math.cos(a) * 1.05, 8.02, z + Math.sin(a) * 1.05], rot: [0, -a, 0.3], stuff: 'piedra' }, 0.02);
      s.limb([[x + Math.cos(a) * 1.28, 8.28, z + Math.sin(a) * 1.28], [x + Math.cos(a) * 1.3, 8.95, z + Math.sin(a) * 1.3]], [0.024, 0.02], '#4d5770', { sides: 5, steps: 1, stuff: 'metal' });
    }
    s.of('metal').turned([[0.6, 8.1], [1.2, 8.1], [1.38, 8.16], [1.38, 8.28], [0.6, 8.3]], '#4d5770', { at, top: '#6c7892' }, 28);
    for (const y of [8.52, 8.74, 8.96]) s.ring(1.3, y > 8.9 ? 0.03 : 0.016, '#4d5770', { at: [x, y, z], rot: [Math.PI / 2, 0, 0] });
    // Linterna: cristales, montantes, lente y cúpula con su veleta.
    s.turned([[0.72, 8.28], [0.74, 8.6], [0.68, 8.62]], '#e9e2d4', { at }, 20);
    s.sheet(20, 3, (u, v) => [x + Math.sin(u * TAU) * 0.66, 8.6 + v * 0.86, z + Math.cos(u * TAU) * 0.66], (_u, v) => blend('#ffe6a0', '#cfe6e6', Math.abs(v - 0.45) * 1.7), { single: true, stuff: 'luz' });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      s.limb([[x + Math.cos(a) * 0.68, 8.6, z + Math.sin(a) * 0.68], [x + Math.cos(a) * 0.68, 9.48, z + Math.sin(a) * 0.68]], [0.022, 0.022], '#4d5770', { sides: 4, steps: 1 });
    }
    s.ring(0.68, 0.02, '#4d5770', { at: [x, 9.04, z], rot: [Math.PI / 2, 0, 0] });
    s.sheet(24, 8, (u, v) => {
      const e = (1 - v) * 1.45;
      const r = v > 0.95 ? 0.88 : Math.cos(e) * 0.82 * (1 + Math.abs(Math.sin(u * TAU * 6)) * 0.025);
      return [x + Math.cos(u * TAU) * r, 9.44 + Math.sin(e) * 0.72, z + Math.sin(u * TAU) * r];
    }, (_u, v) => blend('#dd7052', '#b9412e', v), { single: true });
    s.turned([[0.0001, 10.52], [0.05, 10.5], [0.12, 10.38], [0.13, 10.28], [0.09, 10.16], [0.12, 10.1]], '#d9b25c', { at }, 12);
    s.limb([[x, 10.45, z], [x, 11.1, z]], [0.018, 0.01], IRON, { sides: 5, steps: 1 });
    s.slab([0.52, 0.03, 0.02], IRON, { at: [x, 10.82, z], rot: [0, 0.6, 0] }, 0.006).cone(0.05, 0.14, IRON, { at: [x + 0.24, 10.82, z - 0.16], rot: [0, 0.6, -Math.PI / 2] }, 6);
    doorAt(s, x - 1.47, z, 0.8, 1.6, '#487595', { trim: CREAM, stone: true }, FACE_PATH, 0.6);
    for (let i = 0; i < 3; i++) s.slab([0.36, 0.2, 1.3 + i * 0.2], blend(STONE_LIGHT, STONE, i * 0.3), { at: [x - 1.95 - i * 0.3, 0.52 - i * 0.2, z], stuff: 'piedra' }, 0.03, 0.01);
    for (const [v, a] of [[0.4, FACE_PATH + 0.25], [0.7, FACE_PATH - 0.3], [0.52, 0.5]] as const) windowAt(s, x + Math.sin(a) * (radius(v) + 0.005), 0.55 + v * 7.55, z + Math.cos(a) * (radius(v) + 0.005), 0.34, 0.5, { trim: '#487595', stone: true }, a);
    const { geo } = house({ w: 3, d: 2.4, h: 1.75, pitch: 0.52, wall: '#f4ecdf', wallTop: '#fffdf6', stuff: 'cal', roof: 'curva', tones: TILES, door: '#487595', style: { trim: '#5f8fb0', shutters: '#5f8fb0' }, base: 0.34 });
    s.include(geo, { at: [8.2, 0, 3.4], rot: [0, FACE_PATH, 0] });
    bench(s, 4.8, 1.6, FACE_PATH);
    drystone(s, [9.9, -4.6], [6.2, -4.9], 0.5, '#a68e78', '#dcc8a8');
    paving(s, [[5.55, -1.5, 0.8, 0.9], [4.7, -1.3, 0.75, 0.8], [3.85, -1.45, 0.7, 0.75], [3, -1.25, 0.66, 0.6], [2.2, -1.45, 0.6, 0.6], [6.1, 3.3, 0.7, 0.8], [5.4, 3.0, 0.65, 0.6]], '#b3a28e', '#e6d8bf');
    // Ancla vieja apoyada en la grada y rollo de maroma.
    s.limb([[6.0, 0.06, -3.1], [6.5, 1.05, -3.35]], [0.05, 0.04], IRON, { sides: 7, steps: 1 });
    s.limb([[5.62, 0.42, -2.8], [5.78, 0.1, -2.95], [6.0, 0.06, -3.1], [6.25, 0.1, -3.42], [6.36, 0.42, -3.62]], [0.025, 0.05, 0.055, 0.05, 0.025], IRON, { sides: 7, steps: 3 });
    s.ring(0.09, 0.02, IRON, { at: [6.54, 1.14, -3.38], rot: [0, 0.6, 0] });
    for (let i = 0; i < 3; i++) s.ring(0.24 - i * 0.02, 0.05, '#d9c79a', { at: [5.6, 0.05 + i * 0.08, 0.1], rot: [Math.PI / 2, 0, 0], stuff: 'paja' });
    sprout(s, [[5.7, -2.6, 0.28], [6.0, 0.9, 0.24, 'thistle'], [6.4, 5.2, 0.28, 'thistle'], [5.9, 4.6, 0.24], [6.1, 1.9, 0.22, 'daisy'], [6.0, -4.3, 0.3, 'thistle'], [4.4, 2.8, 0.18, 'daisy'], [6.8, 0.6, 0.26]], '#b7bd76');
    return {
      body: s.build({ cells: 80 }),
      seat: { x: 4.8, z: 1.6, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 3.6, z: 0.6, yaw: FACE_PATH },
      pack: { x: 4.6, z: 3, yaw: 0.3 },
      beam: [x, 9.04, z],
      view: { yaw: 0, pitch: 0.03, dist: 14.5, lift: 3.5 },
    };
  },

  hoguera: () => {
    const s = new Sculpt(107);
    campfire(s, 3.9, 0.9);
    logSeat(s, 5.3, 0.3, Math.PI / 2 - 0.2);
    logSeat(s, 4.7, 2.7, 0.35, 1.4);
    tent(s, 7.9, -1.6, FACE_PATH + 0.35, '#d98850', '#f6c884');
    // Guitarra apoyada en el tronco, caja y taza.
    const guitar = new Sculpt(3).of('madera');
    guitar.turned([[0.0001, 0.05], [0.24, 0.05], [0.25, 0.03], [0.25, -0.03], [0.24, -0.05], [0.0001, -0.05]], '#b9743c', { at: [0, 0.25, 0], rot: [Math.PI / 2, 0, 0], top: '#d89a58' }, 20);
    guitar.turned([[0.0001, 0.05], [0.18, 0.05], [0.19, 0.03], [0.19, -0.03], [0.18, -0.05], [0.0001, -0.05]], '#b9743c', { at: [0, 0.56, 0], rot: [Math.PI / 2, 0, 0], top: '#d89a58' }, 18);
    guitar.turned([[0.0001, 0.004], [0.075, 0.004]], '#4a332a', { at: [0, 0.46, 0.05], rot: [Math.PI / 2, 0, 0] }, 14).slab([0.2, 0.03, 0.02], '#5c3f30', { at: [0, 0.2, 0.06] }, 0.006);
    guitar.slab([0.06, 0.66, 0.03], '#6a4835', { at: [0, 0.98, 0.045] }, 0.008).slab([0.1, 0.17, 0.03], '#5c3f30', { at: [0, 1.38, 0.035], rot: [-0.16, 0, 0] }, 0.014);
    s.include(guitar.build({ cells: 24, ground: false }), { at: [5.65, 0.02, 1.62], rot: [-0.32, FACE_PATH + 0.1, 0.12] });
    s.of('madera');
    for (let i = 0; i < 3; i++) for (const k of [-1, 1]) s.slab([0.62, 0.1, 0.02], blend(WOOD_LIGHT, WOOD, s.random() * 0.5), { at: [6.4, 0.08 + i * 0.125, 2.5 + k * 0.2] }, 0.008).slab([0.02, 0.1, 0.4], WOOD_LIGHT, { at: [6.4 + k * 0.3, 0.08 + i * 0.125, 2.5] }, 0.008);
    for (const [px, pz, c] of [[6.25, 2.5, '#d9694c'], [6.4, 2.58, '#e0a84c'], [6.53, 2.44, '#8fae5c'], [6.42, 2.4, '#d9694c']] as const) s.ball(0.1, c, { at: [px, 0.36, pz], stuff: 'liso' }, 9);
    peña(s, 6.7, 1.0, 0.36);
    peña(s, 9.3, 1.1, 0.7, STONE, STONE_LIGHT, 3);
    sprout(s, [[6.4, -0.6, 0.22], [9.6, 0.3, 0.36, 'fern'], [8.6, 1.5, 0.34, 'fern'], [5.9, 3.2, 0.2, 'daisy'], [6.9, 1.5, 0.22], [6.1, -3.4, 0.25], [9.2, -3.3, 0.36, 'fern'], [5.2, -2.6, 0.2, 'clover']]);
    return {
      body: s.build({ cells: 72 }),
      seat: { x: 5.2, z: 0.3, yaw: FACE_PATH + 0.2, height: 0.48 },
      dog: { x: 4.2, z: -0.7, yaw: FACE_PATH + 0.7 },
      pack: { x: 5.6, z: -1.05, yaw: -0.6 },
      fire: [3.9, 0.1, 0.9],
      view: { yaw: -0.3, pitch: 0.2, dist: 8 },
    };
  },

  refugio: () => {
    const s = new Sculpt(108);
    const yaw = FACE_PATH + 0.12;
    const { geo, smoke } = house({
      w: 6.4, d: 4.4, h: 2.7, pitch: 0.62, wall: '#8f959d', wallTop: '#c3c6c6', stuff: 'muro', roof: 'laja', tones: SLATES,
      door: '#9a5b45', style: { trim: '#c8553d', shutters: '#c8553d', cruz: '#fffaf0', stone: true }, base: 0.6, quoins: true, attic: true,
    });
    s.include(geo, { at: [9.4, 0, -0.8], rot: [0, yaw, 0] });
    bench(s, 5.4, 1.8, FACE_PATH);
    s.limb([[6, -0.1, -4], [6, 4.24, -4]], [0.065, 0.045], CREAM, { sides: 8, steps: 1, top: '#ffffff', stuff: 'madera' });
    s.ball(0.075, '#d9b25c', { at: [6, 4.26, -4], stuff: 'metal' }, 9);
    for (const [dx, dz, r] of [[0.16, 0.08, 0.16], [-0.14, 0.12, 0.15], [0.02, -0.18, 0.17]] as const) s.rock(r, STONE, { at: [6 + dx, 0.07, -4 + dz], top: STONE_LIGHT }, 0);
    woodpile(s, 6.75, 3.3, FACE_PATH + 0.12, 4, 6);
    // Esquís y bastones apoyados en la pared, y la pala de la nieve.
    for (const [q, c] of [[0, '#3f7d8c'], [0.17, '#3f7d8c']] as const) s.limb([[6.62, 0.03, -2.35 - q], [6.92, 1.2, -2.38 - q], [7.06, 1.72, -2.39 - q], [7.0, 1.86, -2.39 - q]], [0.045, 0.045, 0.04, 0.02], c, { sides: 4, steps: 2, stuff: 'liso' });
    s.limb([[6.55, 0.02, 0.55], [6.98, 1.5, 0.6]], [0.022, 0.022], WOOD_LIGHT, { sides: 6, steps: 1, stuff: 'madera' }).slab([0.05, 0.42, 0.36], '#c8553d', { at: [6.6, 0.22, 0.55], rot: [0, 0, -0.28], stuff: 'metal' }, 0.02);
    paving(s, [[6.0, -0.5, 0.9, 1], [5.1, -0.35, 0.8, 0.85], [4.2, -0.5, 0.75, 0.75], [3.35, -0.3, 0.7, 0.66], [2.5, -0.45, 0.62, 0.6]]);
    peña(s, 6.4, -5.2, 0.55, STONE, STONE_LIGHT, 3);
    peña(s, 7.3, 5.4, 0.7, STONE, STONE_LIGHT, 3);
    return {
      body: s.build({ cells: 76 }),
      seat: { x: 5.4, z: 1.8, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 4.2, z: 0.6, yaw: FACE_PATH + 0.3 },
      pack: { x: 5.2, z: 3.2, yaw: 0.3 },
      smoke: turned(smoke, 9.4, -0.8, yaw),
      flag: { at: [6, 4.1, -4], color: '#c8553d', size: 1 },
      view: { yaw: -0.05, pitch: 0.14, dist: 9.6 },
    };
  },

  lago: () => {
    const s = new Sculpt(109);
    s.of('madera');
    // Embarcadero de tablas desiguales sobre pilotes.
    for (let i = 0; i < 17; i++) s.slab([0.235, 0.06, 1.42 + s.random() * 0.16], blend(WOOD_LIGHT, WOOD, s.random() * 0.8), { at: [4.42 + i * 0.246, 0.16 + (s.random() - 0.5) * 0.012, (s.random() - 0.5) * 0.06], rot: [0, (s.random() - 0.5) * 0.05, 0] }, 0.012, 0.006);
    for (const z of [-0.5, 0.5]) s.limb([[4.3, 0.06, z], [8.5, 0.06, z]], [0.08, 0.08], WOOD_DARK, { sides: 7, steps: 2 });
    for (const x of [5.3, 6.9, 8.35]) {
      for (const z of [-0.78, 0.78]) {
        const tall = x > 8 ? 0.86 : 0.5;
        s.limb([[x, -1.4, z], [x + 0.02, tall, z * 1.02]], [0.1, 0.085], '#8a6c55', { sides: 9, steps: 2, rough: 0.1, stuff: 'corteza' });
        cutEnd(s, 0.086, [x + 0.02, tall + 0.022, z * 1.02], [-Math.PI / 2, 0, 0]);
      }
    }
    for (const z of [-0.8, 0.8]) s.limb([[6.92, 0.42, z], [7.6, 0.3, z * 1.05], [8.37, 0.72, z]], [0.022, 0.022, 0.022], '#e0cfa2', { sides: 6, steps: 5, stuff: 'paja' });
    for (let i = 0; i < 3; i++) s.ring(0.105, 0.02, '#e0cfa2', { at: [8.37, 0.62 + i * 0.04, 0.8], rot: [Math.PI / 2, 0, 0], stuff: 'paja' });
    s.ring(0.14, 0.028, '#e0cfa2', { at: [5.6, 0.22, -0.4], rot: [Math.PI / 2, 0, 0], stuff: 'paja' }).ring(0.1, 0.026, '#e0cfa2', { at: [5.6, 0.25, -0.4], rot: [Math.PI / 2, 0, 0], stuff: 'paja' });
    for (const [x, z, k] of [[5.8, 3.4, 0.6], [6.6, -3.8, 0.8], [5.2, -5, 0.42], [6.4, 5.2, 0.5], [7.1, 3.9, 0.34], [6.1, 2.6, 0.26], [6.4, -2.6, 0.3]] as const) peña(s, x, z, k, '#7a838a', '#c2c8c6', k > 0.5 ? 3 : 1, 0.1);
    // Juncos con sus espadañas y nenúfares.
    for (const [x, z, n] of [[6.3, 2.0, 5], [7.0, 4.9, 6], [6.0, -2.1, 4], [7.2, -4.9, 6], [6.6, 6.2, 5]] as const) {
      for (let i = 0; i < n; i++) {
        const [px, pz] = [x + (s.random() - 0.5) * 0.7, z + (s.random() - 0.5) * 0.7];
        const h = 0.9 + s.random() * 0.6;
        s.limb([[px, -0.6, pz], [px + 0.03, h * 0.5, pz], [px + 0.08, h, pz + 0.03]], [0.014, 0.012, 0.008], '#9aa562', { sides: 4, steps: 2, stuff: 'liso' });
        s.limb([[px + 0.062, h * 0.78, pz + 0.02], [px + 0.075, h * 0.95, pz + 0.028]], [0.034, 0.03], '#7a5038', { sides: 7, steps: 2, stuff: 'pelo' });
      }
      s.leaf({ at: [x, 0.35, z], normal: [0, 1, 0], size: 0.62, color: '#a3b06a', kind: 'spike', tall: 1.2 });
      s.leaf({ at: [x + 0.3, 0.2, z - 0.25], normal: [0, 1, 0], size: 0.5, turn: 0.1, color: '#8fa35f', kind: 'grass' });
    }
    for (const [x, z, r] of [[7.6, 2.6, 0.24], [8.1, 3.0, 0.18], [7.5, 3.3, 0.16], [7.6, -2.8, 0.22], [8.2, -3.3, 0.18], [8.6, 2.5, 0.14]] as const) {
      s.sheet(14, 1, (u, v) => {
        const a = 0.25 + u * (TAU - 0.5) + x;
        return [x + Math.cos(a) * r * v, -0.325 + (v ? 0.012 * Math.sin(a * 3) : 0), z - Math.sin(a) * r * v];
      }, (_u, v) => blend('#a9bf72', '#6d9560', v), { single: true, stuff: 'liso' });
      if (r > 0.2) s.leaf({ at: [x, -0.26, z], normal: [0, 1, 0], size: 0.1, color: '#fbe6ea', kind: 'daisy' });
    }
    logSeat(s, 4.2, 2.1, Math.PI / 2 + 0.15);
    sprout(s, [[4.4, -1.2, 0.22, 'daisy'], [5.2, 1.2, 0.2], [4.9, 3.6, 0.24, 'daisy'], [5.1, -2.6, 0.24, 'thistle'], [4.2, -3.2, 0.2], [5.4, 4.4, 0.26, 'thistle']]);
    return {
      body: s.build({ cells: 72 }),
      seat: { x: 8.2, z: 0.14, yaw: FACE_AWAY, height: 0, dangle: true },
      deck: { x: [4.3, 8.5], z: 0.76, y: 0.19 },
      dog: { x: 7.3, z: 0.3, yaw: FACE_AWAY - 0.3 },
      pack: { x: 6.9, z: -0.4, yaw: 1.2, y: 0.19 },
      pool: { x: 20, z: 0, r: 17, y: -0.35 },
      basin: { x: 20, r: 15.5 },
      boat: { geo: rowboat(), at: [7.6, -0.34, 2.0], yaw: 1.25 },
      view: { yaw: 0.3, pitch: 0.24, dist: 8.6 },
    };
  },

  pozo: () => {
    const s = new Sculpt(110);
    const [x, z] = [6.6, -0.6];
    // Brocal de tres hiladas y losa de remate.
    for (let r = 0; r < 4; r++) {
      const n = 13;
      const top = r === 3;
      for (let i = 0; i < n; i++) {
        const a = ((i + (r % 2) * 0.5) / n) * TAU;
        const q = 0.84 - r * 0.012;
        s.slab([top ? 0.36 : 0.28, top ? 0.12 : 0.25, (TAU * (q + 0.1)) / n - 0.012], blend('#c58d68', '#ecc7a2', s.random()), { at: [x + Math.cos(a) * q, top ? 0.82 : 0.12 + r * 0.255, z + Math.sin(a) * q], rot: [0, -a, 0], stuff: 'piedra' }, 0.03, 0.012);
      }
    }
    s.sheet(16, 3, (u, v) => [x + Math.sin(u * TAU) * 0.69, 0.85 - (1 - v) * 0.8, z - Math.cos(u * TAU) * 0.69].map((q, i) => (i === 2 ? 2 * z - q : q)) as unknown as Vec3, (_u, v) => blend('#2e2a38', '#7c5c50', v));
    s.turned([[0.0001, 0.3], [0.68, 0.3]], '#3f6f7c', { at: [x, 0, z], stuff: 'liso' }, 16);
    s.of('madera');
    for (const k of [-1, 1]) {
      s.slab([0.14, 2.35, 0.14], WOOD, { at: [x, 1.17, z + k * 1.05], top: WOOD_LIGHT }, 0.018, 0.006);
      s.slab([0.08, 0.7, 0.08], WOOD, { at: [x + 0.24, 1.98, z + k * 1.05], rot: [0, 0, 0.75] }, 0.012).slab([0.08, 0.7, 0.08], WOOD, { at: [x - 0.24, 1.98, z + k * 1.05], rot: [0, 0, -0.75] }, 0.012);
    }
    s.limb([[x, 1.5, z - 1.2], [x, 1.5, z + 1.25]], [0.085, 0.085], WOOD_LIGHT, { sides: 10, steps: 1 });
    s.limb([[x, 1.5, z + 1.2], [x, 1.5, z + 1.34], [x, 1.18, z + 1.36], [x, 1.17, z + 1.58]], [0.022, 0.022, 0.022, 0.028], IRON, { sides: 6, steps: 3, stuff: 'metal' });
    for (let i = 0; i < 7; i++) s.ring(0.1, 0.018, '#e4d2a4', { at: [x, 1.5, z - 0.14 + i * 0.036], stuff: 'paja' });
    s.limb([[x - 0.1, 1.5, z], [x - 0.1, 1.12, z]], [0.015, 0.015], '#e4d2a4', { sides: 5, steps: 1, stuff: 'paja' });
    bucket(s, [x - 0.1, 0.64, z], 0.95);
    const cover = new Sculpt(8);
    roof(cover, { w: 1.5, d: 2.3, h: 2.28, pitch: 0.6, kind: 'curva', tones: TILES, over: 0.26, eave: 0.18 });
    s.include(cover.build({ cells: 34, ground: false }), { at: [x, 0, z] });
    bucket(s, [5.25, 0, -1.3], 1.05, [0, 0.6, 0]);
    // Abrevadero de una pieza, cántaro y tiestos.
    for (const [px, pz, w, d] of [[7.7, 1.35, 1.7, 0.12], [7.7, 1.95, 1.7, 0.12], [6.9, 1.65, 0.12, 0.62], [8.5, 1.65, 0.12, 0.62]] as const) s.slab([w, 0.42, d], '#c58d68', { at: [px, 0.21, pz], top: '#ecc7a2', stuff: 'piedra' }, 0.03, 0.01);
    s.turned([[0.0001, 0], [0.11, 0], [0.2, 0.16], [0.21, 0.3], [0.12, 0.46], [0.08, 0.54], [0.115, 0.6], [0.08, 0.6], [0.0001, 0.5]], '#c47a55', { at: [5.5, 0, 0.55], top: '#eab88c', stuff: 'teja' }, 16);
    s.ring(0.09, 0.016, '#c47a55', { at: [5.64, 0.42, 0.55] }, Math.PI * 1.2);
    pot(s, 5.6, -2.3, 0.9, '#e8607a');
    paving(s, [[5.35, -0.3, 0.75, 0.8], [4.55, -0.55, 0.7, 0.72], [3.75, -0.35, 0.66, 0.66], [2.9, -0.5, 0.62, 0.6], [2.1, -0.3, 0.56, 0.56]], '#b97f60', '#edc9a4');
    peña(s, 8.2, -2.5, 0.62, '#a5604a', '#e2a57a', 3);
    sprout(s, [[7.6, -1.6, 0.26, 'dry' as 'grass'], [6.4, 0.9, 0.22], [8.6, 2.4, 0.26], [6.7, 2.2, 0.2], [5.2, 1.1, 0.18], [7.6, -2.9, 0.26]], '#d8b478');
    logSeat(s, 4.6, 1.5, Math.PI / 2);
    return {
      body: s.build({ cells: 72 }),
      seat: { x: 4.5, z: 1.5, yaw: FACE_PATH, height: 0.48 },
      dog: { x: 3.9, z: -0.1, yaw: FACE_PATH + 0.3 },
      pack: { x: 4.6, z: 2.8, yaw: 0.4 },
      basinWater: { x: 7.7, z: 1.65, w: 1.5, d: 0.5, y: 0.34 },
      view: front,
    };
  },

  cortijo: () => {
    const s = new Sculpt(111);
    const [low, high] = ['#f3e8d8', '#fffdf6'];
    const box = (x: number, z: number, w: number, d: number, h: number, pitch: number, shed = false) => {
      const rise = Math.tan(pitch) * w * (shed ? 1 : 0.5);
      const top = shed ? { lean: rise } : { rise };
      wall(s, d, h, low, high, 'cal', { at: [x - w / 2, 0, z], yaw: -Math.PI / 2 });
      wall(s, d, shed ? h + rise : h, low, high, 'cal', { at: [x + w / 2, 0, z], yaw: Math.PI / 2 });
      wall(s, w, h, low, high, 'cal', { at: [x, 0, z + d / 2], ...top });
      wall(s, w, h, low, high, 'cal', { at: [x, 0, z - d / 2], yaw: Math.PI, ...(shed ? { lean: -rise } : top) });
      // Zócalo de color, pintado a brocha.
      for (const [px, pz, l, yaw] of [[x - w / 2 - 0.008, z, d, -Math.PI / 2], [x, z + d / 2 + 0.008, w, 0], [x, z - d / 2 - 0.008, w, Math.PI]] as const) {
        s.sheet(12, 1, (u, v) => [(u - 0.5) * l, v * (0.36 + Math.sin(u * 40) * 0.012), 0], '#6f9fbe', { at: [px, 0, pz], rot: [0, yaw, 0], single: true, stuff: 'cal' });
      }
    };
    const lift = (geo: THREE.BufferGeometry, x: number, z: number) => s.include(geo, { at: [x, 0, z], rot: [0, 0, 0] });
    box(9.6, -0.6, 3.6, 6.4, 2.75, 0.34);
    box(9.6, 4.05, 3, 2.9, 2, 0.3, true);
    const main = new Sculpt(21);
    roof(main, { w: 3.6, d: 6.4, h: 2.75, pitch: 0.34, kind: 'curva', tones: TILES, over: 0.34, eave: 0.24 });
    lift(main.build({ cells: 44, ground: false }), 9.6, -0.6);
    const side = new Sculpt(22);
    roof(side, { w: 3, d: 2.7, h: 2, pitch: 0.3, kind: 'curva', tones: TILES, over: 0.3, eave: 0.2, only: -1 });
    lift(side.build({ cells: 34, ground: false }), 9.6, 4.05);
    const blue = { trim: '#4e86ad', shutters: '#5f97bb', flowers: '#e8506a' };
    doorAt(s, 7.8, -0.6, 0.95, 1.75, '#4e86ad', { trim: '#fffdf6' }, -Math.PI / 2);
    for (const z of [-2.75, 1.45]) windowAt(s, 7.8, 1.55, z, 0.6, 0.78, blue, -Math.PI / 2);
    windowAt(s, 8.1, 1.15, 4.1, 0.5, 0.56, { trim: '#4e86ad' }, -Math.PI / 2);
    windowAt(s, 9.6, 1.5, -3.8, 0.6, 0.78, blue, Math.PI);
    chimney(s, [10.3, 3.1, -2.4], 0.46, 0.75, low, high, 'cal');
    // Porche de cañas con una buganvilla que lo trepa.
    s.of('madera');
    for (const z of [-2.5, 1.5]) {
      s.limb([[5.7, -0.1, z], [5.74, 1.2, z], [5.68, 2.36, z]], [0.1, 0.085, 0.08], WOOD, { sides: 9, steps: 2, rough: 0.12, top: WOOD_LIGHT });
      s.limb([[5.35, 2.36, z], [7.95, 2.62, z]], [0.07, 0.065], WOOD, { sides: 7, steps: 1, rough: 0.08 });
    }
    s.limb([[5.7, 2.42, -2.95], [5.7, 2.4, 0], [5.7, 2.42, 1.95]], [0.075, 0.07, 0.075], WOOD, { sides: 8, steps: 2, rough: 0.1 });
    for (let i = 0; i < 40; i++) {
      const z = -2.95 + i * 0.125;
      s.limb([[5.3 + s.random() * 0.12, 2.46 + s.random() * 0.03, z], [6.7, 2.6 + s.random() * 0.03, z + (s.random() - 0.5) * 0.05], [7.85, 2.72, z]], [0.034, 0.036, 0.034], blend('#c9a86a', '#ecd6a0', s.random()), { sides: 5, steps: 1, stuff: 'paja' });
    }
    s.limb([[6.0, 0, 1.72], [5.86, 0.9, 1.62], [5.6, 1.7, 1.6], [5.75, 2.5, 1.3], [5.9, 2.62, 0.4]], [0.05, 0.042, 0.035, 0.03, 0.015], '#8a705c', { sides: 6, steps: 3, stuff: 'corteza' });
    for (let i = 0; i < 26; i++) {
      const k = i / 25;
      const a = i * 2.4;
      const [px, py, pz] = k < 0.4 ? [5.68 + Math.cos(a) * 0.16, 1.2 + k * 3.2, 1.62 + Math.sin(a) * 0.18] : [5.55 + s.random() * 0.9, 2.62 + s.random() * 0.14 - (s.random() < 0.3 ? 0.34 : 0), 1.8 - (k - 0.4) * 3.6];
      s.leaf({ at: [px, py, pz], normal: [Math.cos(a) - 0.4, 0.8, Math.sin(a)], size: 0.24 + s.random() * 0.1, turn: a, color: i % 4 ? blend('#cf3f86', '#f088b4', s.random()) : '#7f9f5e', kind: i % 4 ? 'blossom' : 'heath' });
    }
    bench(s, 5.2, 0.6, FACE_PATH, '#6fa0c0');
    // Ristras de pimientos y ajos junto a la puerta.
    for (const [z, c, d] of [[0.12, '#c8372f', '#e2603f'], [0.3, '#f7eeda', '#e9d9bb']] as const) {
      s.limb([[7.74, 1.95, z], [7.74, 1.15, z]], [0.008, 0.008], '#d8c79c', { sides: 4, steps: 1, stuff: 'paja' });
      for (let i = 0; i < 16; i++) s.ball(0.045, blend(c, d, s.random()), { at: [7.7 + Math.cos(i * 2.4) * 0.05, 1.86 - i * 0.045, z + Math.sin(i * 2.4) * 0.055], scale: [0.8, 1.25, 0.8], rot: [Math.sin(i) * 0.5, 0, Math.cos(i) * 0.5], stuff: 'liso' }, 7);
    }
    pot(s, 6.05, 2.35, 1.1, '#e8506a');
    pot(s, 6.55, 2.95, 0.8, '#f4c05a');
    pot(s, 7.35, -1.55, 0.75, '#fffaf0');
    pot(s, 7.4, 0.95, 0.62, '#e8506a');
    // Horno de pan encalado, en la esquina.
    s.of('cal').sheet(20, 8, (u, v) => {
      const e = v * Math.PI * 0.5;
      return [7.4 + Math.sin(u * TAU) * Math.cos(e) * 0.75, Math.sin(e) * 0.95, 6.5 + Math.cos(u * TAU) * Math.cos(e) * 0.75];
    }, (_u, v) => blend(low, high, v), { single: true });
    s.slab([0.12, 0.42, 0.46], '#3f3236', { at: [6.7, 0.3, 6.5], stuff: 'liso' }, 0.05);
    for (let i = 0; i < 7; i++) s.slab([0.16, 0.13, 0.12], i % 2 ? '#c9775a' : '#d98a68', { at: [6.68, 0.32 + Math.sin((i / 6) * Math.PI) * 0.28, 6.5 - Math.cos((i / 6) * Math.PI) * 0.31], rot: [(i / 6) * Math.PI - Math.PI / 2, 0, 0], stuff: 'teja' }, 0.016);
    // Palos del tendedero.
    for (const z of [-3.4, -6]) s.limb([[6.2, -0.1, z], [6.2, 1.9, z]], [0.055, 0.045], WOOD, { sides: 7, steps: 1, stuff: 'madera' });
    s.limb([[6.2, 1.82, -3.4], [6.2, 1.7, -4.7], [6.2, 1.82, -6]], [0.009, 0.009, 0.009], '#efe3c4', { sides: 4, steps: 4 });
    // Gato al sol.
    s.of('pelo').ball(0.17, '#d9914e', { at: [7.3, 0.15, -2.5], scale: [1.25, 0.72, 0.95], top: '#f0b87c' }, 14).ball(0.09, '#e3a262', { at: [7.12, 0.2, -2.39], scale: [1, 0.86, 1] }, 10);
    for (const k of [-1, 1]) s.cone(0.032, 0.06, '#d9914e', { at: [7.1 + k * 0.012, 0.285, -2.39 + k * 0.045], rot: [k * 0.2, 0, 0.1] }, 5);
    s.limb([[7.48, 0.08, -2.55], [7.42, 0.06, -2.3], [7.2, 0.06, -2.24], [7.06, 0.07, -2.27]], [0.035, 0.034, 0.03, 0.02], '#d9914e', { sides: 7, steps: 3 });
    paving(s, [[6.9, -0.6, 0.9, 0.95], [6.05, -0.75, 0.75, 0.8], [6.9, 0.45, 0.85, 0.9], [6.9, -1.65, 0.85, 0.9], [6.0, 0.2, 0.75, 0.85], [6.05, -1.75, 0.7, 0.8], [5.2, -0.8, 0.75, 0.75], [4.35, -0.6, 0.7, 0.7], [3.5, -0.8, 0.66, 0.62], [2.6, -0.6, 0.6, 0.6]], '#b97f60', '#edc9a4');
    s.wash('#d9b08c', (px, y, pz) => (px > 7.4 && y < 1.2 ? Math.max(0, 0.42 - y * 0.35 + noise(px * 2 + pz * 2, y * 3) * 0.3) * 0.5 : 0));
    sprout(s, [[7.5, -3.3, 0.26], [7.4, 3.4, 0.24], [6.7, 5.6, 0.26], [8.1, 5.8, 0.2]], '#cdb474');
    return {
      body: s.build({ cells: 84 }),
      seat: { x: 5.2, z: 0.6, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 4.2, z: -0.9, yaw: FACE_PATH + 0.4 },
      pack: { x: 5.1, z: 2, yaw: 0.4 },
      cloths: [
        { at: [6.2, 1.76, -3.75], yaw: -Math.PI / 2, w: 0.5, h: 0.62, color: '#fffaf0' },
        { at: [6.2, 1.71, -4.4], yaw: -Math.PI / 2, w: 0.8, h: 0.95, color: '#8db8c8' },
        { at: [6.2, 1.72, -5.35], yaw: -Math.PI / 2, w: 0.6, h: 0.7, color: '#e9a06c' },
      ],
      view: { yaw: -0.1, pitch: 0.16, dist: 9.2 },
    };
  },

  arco: () => {
    const s = new Sculpt(112);
    // El camino pasa por debajo del arco.
    rockArch(s, [
      [-6.6, -1.2, -7.3, 2.7], [-6.3, 1.6, -7, 2.3], [-5.3, 4.4, -7, 1.85], [-2.6, 6.9, -7, 1.5], [1.4, 7.5, -7, 1.35], [5.2, 6.4, -7, 1.6], [7.8, 3.8, -7, 2.05], [8.8, 1.2, -7, 2.5], [9.1, -1.2, -7.2, 2.9],
    ], '#b0614a', '#eab78c');
    for (const [x, z, r] of [[-4.0, -4.6, 0.7], [-3.6, -5.7, 0.4], [6.2, -4.6, 0.95], [5.4, -5.4, 0.45], [7.4, -4.0, 0.5], [9.6, -3.8, 1.1], [-8.6, -4.8, 0.9]] as const) peña(s, x, z, r, '#a5604a', '#e2a57a', r > 0.6 ? 3 : 2);
    for (const [x, y, z, k] of [[-3.4, 8.3, -6.6, 0.42], [2.2, 8.9, -7.1, 0.5], [3.0, 8.75, -6.6, 0.36], [6.6, 7.3, -6.8, 0.4]] as const) {
      s.leaf({ at: [x, y, z], normal: [0, 1, 0.3], size: k, color: '#b8b06c', kind: 'heath' });
      s.leaf({ at: [x + k * 0.8, y - 0.08, z + 0.1], normal: [0.4, 1, 0.3], size: k * 0.8, color: '#cfc27c', kind: 'dry' });
    }
    campfire(s, 3.9, 0.9);
    logSeat(s, 5.2, 0.4, Math.PI / 2 - 0.2);
    // Cazo al fuego, colgado de tres palos.
    s.of('madera');
    for (let i = 0; i < 3; i++) {
      const a = i * (TAU / 3) + 0.5;
      s.limb([[3.9 + Math.cos(a) * 0.86, -0.03, 0.9 + Math.sin(a) * 0.86], [3.9 - Math.cos(a) * 0.06, 1.62, 0.9 - Math.sin(a) * 0.06]], [0.034, 0.026], WOOD_LIGHT, { sides: 6, steps: 1 });
    }
    s.limb([[3.9, 1.5, 0.9], [3.9, 1.16, 0.9]], [0.009, 0.009], IRON, { sides: 4, steps: 1, stuff: 'metal' });
    s.turned([[0.0001, 0.88], [0.13, 0.89], [0.16, 0.95], [0.155, 1.08], [0.17, 1.09], [0.0001, 1.1]], '#4a5160', { at: [3.9, 0, 0.9], stuff: 'metal' }, 14);
    s.ring(0.15, 0.01, IRON, { at: [3.9, 1.06, 0.9], stuff: 'metal' }, Math.PI);
    peña(s, 6.6, 1.9, 0.5, '#a5604a', '#e2a57a');
    sprout(s, [[6.2, 2.5, 0.26, 'dry' as 'grass'], [6.4, -1.4, 0.3, 'dry' as 'grass'], [5.8, -3.6, 0.32, 'dry' as 'grass'], [-3.3, -4.2, 0.3, 'dry' as 'grass'], [4.6, 2.6, 0.2]], '#dcb67a');
    return {
      body: s.build({ cells: 84 }),
      seat: { x: 5.1, z: 0.4, yaw: FACE_PATH + 0.2, height: 0.48 },
      dog: { x: 4.4, z: -0.8, yaw: FACE_PATH + 0.6 },
      pack: { x: 5.4, z: 1.8, yaw: 0.4 },
      fire: [3.9, 0.1, 0.9],
      view: { yaw: 1.2, pitch: 0.05, dist: 11.5, lift: 2.6 },
    };
  },

  cumbre: () => {
    const s = new Sculpt(113);
    const [low, high] = ['#7b8494', '#dfe4ea'];
    // Hito de cima, piedra sobre piedra, con el mástil dentro.
    const [cx, cz] = [5.6, -0.4];
    for (let r = 0; r < 9; r++) {
      const k = r / 8;
      const q = lerp(1.05, 0.26, k ** 0.85);
      const n = Math.max(3, Math.round(q * 9));
      for (let i = 0; i < n; i++) {
        const a = ((i + (r % 2) * 0.5) / n) * TAU + r;
        const size = (q * 2.6) / n + 0.13;
        s.rock(size, blend(low, high, s.random() * 0.35), { at: [cx + Math.cos(a) * q * 0.72, 0.1 + r * 0.245, cz + Math.sin(a) * q * 0.72], rot: [(s.random() - 0.5) * 0.3, -a, (s.random() - 0.5) * 0.3], scale: [1.25, 0.52, 1.05], top: blend(high, '#ffffff', s.random() * 0.5) }, 0);
      }
    }
    s.limb([[cx, 1.6, cz], [cx + 0.02, 5.5, cz]], [0.07, 0.05], WOOD_LIGHT, { sides: 8, steps: 1, top: '#e9d3ae', stuff: 'madera' });
    s.ball(0.085, '#d9b25c', { at: [cx + 0.02, 5.52, cz], stuff: 'metal' }, 10);
    // Buzón de montañeros, con su tapa y la ranura.
    s.of('metal');
    s.limb([[4.52, 0, 0.32], [4.52, 0.86, 0.32]], [0.04, 0.036], IRON, { sides: 7, steps: 1 });
    s.soft([0.4, 0.5, 0.32], 0.05, '#c8472f', { at: [4.52, 1.08, 0.32], rot: [0, 0.2, 0], top: '#e06a4c' });
    s.slab([0.46, 0.05, 0.4], '#a83826', { at: [4.5, 1.355, 0.325], rot: [0, 0.2, 0.12] }, 0.014);
    s.slab([0.02, 0.035, 0.2], '#4a2420', { at: [4.318, 1.2, 0.365], rot: [0, 0.2, 0] }, 0.006).slab([0.018, 0.2, 0.22], '#e88468', { at: [4.32, 1.02, 0.365], rot: [0, 0.2, 0] }, 0.008).ball(0.02, '#f0d16e', { at: [4.305, 1.02, 0.28] }, 6);
    // Vértice geodésico: el cilindro blanco sobre su dado.
    s.of('cal').slab([1.1, 0.5, 1.1], '#e4e2da', { at: [7.5, 0.2, 1.9], rot: [0, 0.3, 0], top: '#fbf9f2' }, 0.04, 0.012);
    s.turned([[0.0001, 1.72], [0.3, 1.72], [0.32, 1.7], [0.32, 0.44]], '#f1efe7', { at: [7.5, 0, 1.9] }, 20);
    s.slab([0.02, 0.16, 0.24], '#8f97a3', { at: [7.18, 1.1, 1.99], rot: [0, 0.3, 0], stuff: 'metal' }, 0.006);
    for (const [x, z, r] of [[8.3, 3.4, 0.9], [7.6, -3.2, 1.15], [3.7, 3.7, 0.45], [8.9, -2.3, 0.7], [6.6, 3.9, 0.4], [6.7, -2.3, 0.4], [3.9, -2.6, 0.36]] as const) peña(s, x, z, r, low, high, r > 0.6 ? 4 : 2);
    s.wash('#f8fbfd', (x, y, z, up) => (Math.hypot(x - cx, z - cz) < 1.9 || x > 6 || z < -2 || z > 3.2 ? smooth(0.62, 0.8, up + noise(x * 2.4, z * 2.4 + y) * 0.35) * 0.95 : 0));
    logSeat(s, 4.4, 2, Math.PI / 2 + 0.3, 1.7, true);
    return {
      body: s.build({ cells: 76 }),
      seat: { x: 4.3, z: 2, yaw: FACE_PATH + 0.3, height: 0.48 },
      dog: { x: 3.4, z: 0.4, yaw: FACE_PATH },
      pack: { x: 4.6, z: 3.4, yaw: 0.4 },
      flag: { at: [5.62, 5.35, -0.4], color: '#e0a836', size: 1.5 },
      view: { yaw: 0.1, pitch: 0.02, dist: 10.5, lift: 2.6 },
    };
  },
};

const cache = new Map<StopKind, Landmark>();

export function landmark(kind: StopKind): Landmark {
  let hit = cache.get(kind);
  if (!hit) cache.set(kind, (hit = makers[kind]()));
  return hit;
}

/** Letrero de salida: tablones con el nombre de la ruta tallado a fresa, como en los parques. */
export function signboard(title: string, detail: string, blaze: string): { body: THREE.BufferGeometry; face: THREE.Mesh } {
  const s = new Sculpt(7).of('madera');
  for (const x of [-0.98, 0.98]) {
    s.limb([[x, -0.2, -0.07], [x, 0.9, -0.07], [x, 1.98, -0.07]], [0.105, 0.09, 0.085], '#8a6c55', { sides: 10, steps: 2, rough: 0.1, top: '#b0907a', stuff: 'corteza' });
    cutEnd(s, 0.086, [x, 2.005, -0.07], [-Math.PI / 2, 0, 0]);
    for (const [dx, dz, r] of [[0.13, 0.06, 0.1], [-0.1, 0.1, 0.09], [-0.06, -0.14, 0.1], [0.1, -0.12, 0.08]] as const) s.rock(r, STONE, { at: [x + dx, 0.03, -0.07 + dz], rot: [0, x * 3 + dx * 20, 0], top: STONE_LIGHT }, 0);
    for (const y of [1.08, 1.32, 1.56]) for (const dx of [-0.02]) s.ball(0.018, IRON, { at: [x + dx, y, 0.118], scale: [1, 1, 0.5], stuff: 'metal' }, 6);
  }
  for (let i = 0; i < 4; i++) s.slab([2.36 + (i % 2) * 0.05, 0.232, 0.075], ['#a0744f', '#aa7e58', '#99704e', '#a57954'][i]!, { at: [(i % 2 ? 0.012 : -0.01), 0.97 + i * 0.236, 0.05], top: '#bb8d66' }, 0.018, 0.004);
  // Tejadillo de dos tablas.
  for (const k of [-1, 1]) s.slab([2.6, 0.045, 0.32], k > 0 ? '#8a5f49' : '#7c5442', { at: [0, 2.08, -0.03 + k * 0.13], rot: [k * 0.5, 0, 0] }, 0.012, 0.005);
  sprout(s, [[-0.75, 0.18, 0.2], [0.6, 0.12, 0.22, 'daisy'], [1.2, 0.1, 0.2], [-1.25, 0.05, 0.22, 'fern'], [0.1, 0.1, 0.16, 'clover']]);
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 250;
  const c = canvas.getContext('2d')!;
  c.textAlign = 'left';
  c.fillStyle = '#fbf0d6';
  let size = 88;
  do c.font = `700 ${size--}px "National Park Variable", sans-serif`;
  while (c.measureText(title).width > 560);
  c.fillText(title, 40, 116);
  c.font = '500 42px "National Park Variable", sans-serif';
  c.fillText(detail, 40, 186);
  // La marca del sendero, pintada en la esquina.
  c.fillRect(506, 150, 94, 22);
  c.fillStyle = blaze;
  c.fillRect(506, 172, 94, 22);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 0.898), new THREE.MeshBasicMaterial({ map, transparent: true }));
  face.position.set(0, 1.32, 0.097);
  return { body: s.build({ cells: 48 }), face };
}
