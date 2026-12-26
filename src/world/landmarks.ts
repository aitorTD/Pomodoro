/**
 * Las paradas del camino. Cada una se modela en su propio espacio: el camino
 * pasa por x = 0 a lo largo de z, y la zona de descanso queda hacia +x.
 */
import * as THREE from 'three';
import type { StopKind } from '../../shared/routes.ts';
import { Sculpt } from './geo.ts';
import type { Vec3 } from './geo.ts';
import { TAU } from './math.ts';

export interface Seat {
  x: number;
  z: number;
  /** Hacia dónde mira: 0 es +z, π/2 es +x. */
  yaw: number;
  height: number;
}

export interface Landmark {
  body: THREE.BufferGeometry;
  seat: Seat;
  /** Rodeo para llegar al asiento sin atravesar nada. */
  via?: { x: number; z: number };
  dog: { x: number; z: number; yaw: number; y?: number };
  pack: { x: number; z: number; yaw: number; y?: number };
  fire?: Vec3;
  smoke?: Vec3;
  /** Agua en calma: centro, radio y altura. */
  pool?: { x: number; z: number; r: number; y: number };
  /** Hueco excavado en el terreno para un lago. */
  basin?: { x: number; r: number };
  flag?: { at: Vec3; color: string; size: number };
  /** Desde dónde mira la cámara durante el descanso, en el espacio de la parada. */
  view: { yaw: number; pitch: number; dist: number; lift?: number };
}

const WOOD = '#916f53';
const WOOD_LIGHT = '#b4906d';
const WOOD_DARK = '#6e503c';
const STONE = '#9ea3ad';
const STONE_LIGHT = '#c4c8cf';
const CREAM = '#f0eadc';

const logSeat = (s: Sculpt, x: number, z: number, yaw: number, length = 1.7) => {
  s.tube(0.25, 0.25, length, WOOD, { at: [x, 0.25, z], rot: [0, yaw, Math.PI / 2] }, 10);
  s.tube(0.21, 0.21, length + 0.03, '#dec59f', { at: [x, 0.25, z], rot: [0, yaw, Math.PI / 2] }, 10);
};

const bench = (s: Sculpt, x: number, z: number, yaw: number) => {
  const b = new Sculpt();
  b.soft([1.7, 0.1, 0.5], 0.04, WOOD_LIGHT, { at: [0, 0.45, 0] });
  b.soft([1.7, 0.16, 0.08], 0.03, WOOD_LIGHT, { at: [0, 0.74, -0.27], rot: [-0.15, 0, 0] });
  b.soft([1.7, 0.16, 0.08], 0.03, WOOD_LIGHT, { at: [0, 0.96, -0.3], rot: [-0.15, 0, 0] });
  for (const dx of [-0.68, 0.68]) {
    b.box([0.1, 0.45, 0.42], WOOD_DARK, { at: [dx, 0.22, 0] });
    b.box([0.1, 0.68, 0.08], WOOD_DARK, { at: [dx, 0.75, -0.33], rot: [-0.15, 0, 0] });
  }
  s.include(b.build(), { at: [x, 0, z], rot: [0, yaw, 0] });
};

const campfire = (s: Sculpt, x: number, z: number) => {
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * TAU;
    s.rock(0.16, STONE, { at: [x + Math.cos(a) * 0.52, 0.08, z + Math.sin(a) * 0.52], rot: [0, a, 0], top: STONE_LIGHT });
  }
  for (let i = 0; i < 4; i++) {
    s.tube(0.06, 0.07, 0.75, WOOD_DARK, { at: [x, 0.15, z], rot: [1.25, (i / 4) * Math.PI, 0] }, 6);
  }
};

const railing = (s: Sculpt, x: number, z0: number, z1: number) => {
  const n = Math.round((z1 - z0) / 1.6);
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n;
    s.tube(0.07, 0.08, 1.05, WOOD, { at: [x, 0.5, z], top: WOOD_LIGHT }, 7);
  }
  for (const y of [0.5, 0.92]) {
    s.tube(0.05, 0.05, z1 - z0, WOOD_LIGHT, { at: [x, y, (z0 + z1) / 2], rot: [Math.PI / 2, 0, 0] }, 6);
  }
};

interface HouseOptions {
  w: number;
  d: number;
  h: number;
  wall: string;
  wallTop?: string;
  roof: string;
  roofTop?: string;
  trim: string;
  door: string;
  stoneBase?: boolean;
  pitch?: number;
}

/** Casa a dos aguas con la puerta hacia +z. */
const house = ({ w, d, h, wall, wallTop, roof, roofTop, trim, door, stoneBase, pitch = 0.55 }: HouseOptions) => {
  const s = new Sculpt();
  if (stoneBase) s.box([w + 0.12, 0.5, d + 0.12], STONE, { at: [0, 0.25, 0], top: STONE_LIGHT });
  const rise = (w / 2) * Math.tan(pitch);
  // Pared y hastial de una pieza, para que el contorno no marque una junta.
  const front = new THREE.Shape([
    new THREE.Vector2(-w / 2, 0),
    new THREE.Vector2(w / 2, 0),
    new THREE.Vector2(w / 2, h),
    new THREE.Vector2(0, h + rise),
    new THREE.Vector2(-w / 2, h),
  ]);
  s.add(new THREE.ExtrudeGeometry(front, { depth: d, bevelEnabled: false }), wall, { at: [0, 0, -d / 2], ...(wallTop && { top: wallTop }) });
  if (w > 5) {
    s.tube(0.42, 0.42, 0.16, trim, { at: [0, h + rise * 0.42, d / 2 + 0.05], rot: [Math.PI / 2, 0, 0] }, 18);
    s.tube(0.31, 0.31, 0.2, '#f0dba1', { at: [0, h + rise * 0.42, d / 2 + 0.05], rot: [Math.PI / 2, 0, 0] }, 18);
    // Sillares sueltos para que el muro no quede liso.
    for (const [x, y, k] of [[-2.7, 0.9, 1], [-1.2, 2.2, 0.8], [1.15, 0.8, 1], [2.75, 2.3, 0.9], [1.1, 2.35, 0.7], [-2.6, 2.4, 0.7], [2.7, 0.75, 0.8]] as const) {
      s.soft([0.62 * k, 0.3 * k, 0.08], 0.03, '#8b919c', { at: [x, y, d / 2 + 0.01] });
    }
  }
  const len = w / 2 / Math.cos(pitch) + 0.4;
  for (const side of [-1, 1]) {
    s.soft([len, 0.18, d + 0.7], 0.06, roof, {
      at: [side * (w / 4 + 0.08), h + rise / 2 - 0.02, 0],
      rot: [0, 0, -side * pitch],
      ...(roofTop && { top: roofTop }),
    });
  }
  s.soft([0.82, 1.45, 0.12], 0.05, trim, { at: [0, 0.72, d / 2 + 0.02] });
  s.soft([0.64, 1.32, 0.14], 0.05, door, { at: [0, 0.66, d / 2 + 0.05] });
  s.ball(0.05, '#f0d16e', { at: [0.2, 0.66, d / 2 + 0.14] }, 6);
  for (const x of [-1, 1]) {
    const wx = x * w * 0.32;
    if (Math.abs(wx) < 0.7) continue;
    s.soft([0.66, 0.66, 0.1], 0.04, trim, { at: [wx, h * 0.6, d / 2 + 0.03] });
    s.box([0.48, 0.48, 0.12], '#f0dba1', { at: [wx, h * 0.6, d / 2 + 0.05] });
    s.box([0.05, 0.48, 0.14], trim, { at: [wx, h * 0.6, d / 2 + 0.05] });
  }
  s.box([0.42, 1.2, 0.42], STONE, { at: [-w * 0.27, h + rise * 0.75, -d * 0.18], top: STONE_LIGHT });
  s.box([0.54, 0.14, 0.54], STONE, { at: [-w * 0.27, h + rise * 0.75 + 0.62, -d * 0.18] });
  return { geo: s.build(), chimney: [-w * 0.27, h + rise * 0.75 + 0.8, -d * 0.18] as Vec3 };
};

/** Pasa un punto del espacio de una pieza girada al espacio de la parada. */
const turned = (p: Vec3, x: number, z: number, yaw: number): Vec3 => [
  x + p[0] * Math.cos(yaw) + p[2] * Math.sin(yaw),
  p[1],
  z - p[0] * Math.sin(yaw) + p[2] * Math.cos(yaw),
];

const tent = (s: Sculpt, x: number, z: number, yaw: number, main: string, light: string) => {
  const t = new Sculpt();
  const shape = new THREE.Shape([new THREE.Vector2(-1.25, 0), new THREE.Vector2(1.25, 0), new THREE.Vector2(0, 1.65)]);
  t.add(new THREE.ExtrudeGeometry(shape, { depth: 2.6, bevelEnabled: false }), main, { at: [0, 0, -1.3], top: light });
  const door = new THREE.Shape([new THREE.Vector2(-0.6, 0), new THREE.Vector2(0.6, 0), new THREE.Vector2(0, 1.2)]);
  t.add(new THREE.ExtrudeGeometry(door, { depth: 0.04, bevelEnabled: false }), '#413b50', { at: [0, 0, 1.3] });
  s.include(t.build(), { at: [x, 0, z], rot: [0, yaw, 0] });
};

const FACE_PATH = -Math.PI / 2;
const FACE_AWAY = Math.PI / 2;
const front = { yaw: 0, pitch: 0.2, dist: 7.6 };

const makers: Record<StopKind, () => Landmark> = {
  fuente: () => {
    const s = new Sculpt();
    // Un frontal de sillares con remate en arco, un caño y una pila larga.
    s.soft([0.5, 1.5, 1.9], 0.05, STONE, { at: [6.6, 0.75, 0], top: STONE_LIGHT });
    s.tube(0.95, 0.95, 0.5, STONE_LIGHT, { at: [6.6, 1.48, 0], rot: [0, 0, Math.PI / 2] }, 26);
    s.soft([0.62, 0.12, 2.1], 0.03, STONE_LIGHT, { at: [6.6, 1.46, 0] });
    s.tube(0.34, 0.34, 0.06, STONE, { at: [6.33, 1.92, 0], rot: [0, 0, Math.PI / 2] }, 18);
    s.tube(0.035, 0.035, 0.34, '#8a6a4a', { at: [6.22, 1.12, 0], rot: [0, 0, Math.PI / 2] }, 8);
    s.tube(0.022, 0.034, 0.52, '#d9ece8', { at: [6.06, 0.86, 0] }, 8);
    s.soft([1.15, 0.62, 2.3], 0.06, STONE, { at: [5.8, 0.31, 0], top: STONE_LIGHT });
    s.box([0.86, 0.04, 2.0], '#6fa3ab', { at: [5.8, 0.61, 0] });
    s.tube(0.13, 0.13, 0.01, '#cfe4e2', { at: [6.06, 0.635, 0] }, 14);
    for (const [x, z, k] of [[4.9, 1.6, 0.26], [7.3, 1.7, 0.42], [7.1, -1.6, 0.5], [6.5, 1.75, 0.2]] as const) {
      s.rock(k, STONE, { at: [x, k * 0.3, z], scale: [1.2, 0.8, 1], top: STONE_LIGHT }, 2);
    }
    logSeat(s, 4.1, 2.9, Math.PI / 2 + 0.5);
    return {
      body: s.build(),
      seat: { x: 3.95, z: 2.8, yaw: FACE_PATH + 0.5, height: 0.48 },
      dog: { x: 3.7, z: 0.9, yaw: FACE_PATH },
      pack: { x: 4.5, z: 4.2, yaw: 0.4 },
      view: { ...front, yaw: 0.15 },
    };
  },

  claro: () => {
    const s = new Sculpt();
    logSeat(s, 4.3, 0, Math.PI / 2, 2.1);
    // Un tocón de mesa, una peña con musgo y las setas que dan nombre al claro.
    s.tube(0.42, 0.52, 0.5, WOOD, { at: [3.7, 0.25, 1.9] }, 12);
    s.tube(0.38, 0.38, 0.52, '#d3b78f', { at: [3.7, 0.255, 1.9] }, 12);
    s.rock(1.25, STONE, { at: [7.3, 0.45, -1.3], scale: [1.2, 0.95, 1.3], top: STONE_LIGHT }, 2);
    s.rock(1.1, '#7d8a55', { at: [7.35, 1.02, -1.35], scale: [1.1, 0.5, 1.15], top: '#a3a868' }, 2);
    s.rock(0.6, STONE, { at: [6.3, 0.2, 0.9], scale: [1.3, 0.8, 1], top: STONE_LIGHT }, 2);
    const cap = (x: number, z: number, k: number, tone: string) => {
      s.tube(0.13 * k, 0.2 * k, 0.9 * k, CREAM, { at: [x, 0.45 * k, z] }, 9);
      s.add(new THREE.SphereGeometry(0.62 * k, 16, 7, 0, TAU, 0, Math.PI / 2), tone, { at: [x, 0.78 * k, z], scale: [1, 0.7, 1] });
      s.tube(0.62 * k, 0.42 * k, 0.07 * k, CREAM, { at: [x, 0.77 * k, z] }, 16);
    };
    ([
      [5.5, -1.7, 0.42], [5.85, -1.35, 0.3], [5.35, -2.1, 0.24], [5.6, 1.7, 0.34], [5.25, 1.95, 0.22], [6.0, 1.9, 0.26], [5.9, -0.2, 0.2], [4.1, 2.75, 0.22],
    ] as const).forEach(([x, z, k], i) => cap(x, z, k, i % 3 === 1 ? '#c98a55' : '#a8452f'));
    return {
      body: s.build(),
      seat: { x: 4.2, z: 0, yaw: FACE_PATH, height: 0.48 },
      dog: { x: 3.4, z: -1.5, yaw: FACE_PATH + 0.4 },
      pack: { x: 4.4, z: -1.45, yaw: -0.4 },
      view: front,
    };
  },

  cabana: () => {
    const s = new Sculpt();
    const yaw = FACE_PATH + 0.25;
    const { geo, chimney } = house({
      w: 4, d: 3.4, h: 2.1, wall: '#9e7857', wallTop: '#bd9670', roof: '#7c504a', roofTop: '#9e695d',
      trim: '#f0e7d7', door: '#528c7f', stoneBase: true, pitch: 0.7,
    });
    s.include(geo, { at: [8.4, 0, -1.2], rot: [0, yaw, 0] });
    bench(s, 4.6, 1.4, FACE_PATH);
    // Leñera.
    for (let row = 0; row < 3; row++) {
      for (let i = 0; i < 5 - row; i++) {
        s.tube(0.16, 0.16, 0.9, WOOD_LIGHT, { at: [6.5, 0.16 + row * 0.28, 2.4 + i * 0.33 + row * 0.16], rot: [0, 0, Math.PI / 2] }, 8);
      }
    }
    return {
      body: s.build(),
      seat: { x: 4.6, z: 1.4, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 3.7, z: -0.1, yaw: FACE_PATH + 0.3 },
      pack: { x: 4.5, z: 2.75, yaw: 0.3 },
      smoke: turned(chimney, 8.4, -1.2, yaw),
      view: { yaw: -0.12, pitch: 0.17, dist: 8.6 },
    };
  },

  mirador: () => {
    const s = new Sculpt();
    railing(s, 7.4, -4, 4);
    bench(s, 5, 0, FACE_AWAY);
    // Catalejo.
    s.tube(0.06, 0.09, 1.25, '#565e74', { at: [6.7, 0.62, 2.2] }, 8);
    s.tube(0.15, 0.11, 0.75, '#b9482f', { at: [6.75, 1.35, 2.2], rot: [0, 0, -Math.PI / 2 + 0.12] }, 10);
    s.tube(0.17, 0.17, 0.1, '#f0d16e', { at: [7.1, 1.31, 2.2], rot: [0, 0, -Math.PI / 2 + 0.12] }, 10);
    // Mesa de orientación.
    s.rock(0.55, STONE, { at: [6.5, 0.35, -2.4], scale: [1, 0.9, 1], top: STONE_LIGHT });
    s.tube(0.62, 0.62, 0.1, '#f0eadc', { at: [6.5, 0.86, -2.4], rot: [0, 0, 0.2] }, 16);
    return {
      body: s.build(),
      seat: { x: 5, z: 0, yaw: FACE_AWAY, height: 0.5 },
      via: { x: 5.6, z: -1.6 },
      dog: { x: 5.9, z: -1.1, yaw: FACE_AWAY },
      pack: { x: 5, z: 1.4, yaw: 2 },
      view: { yaw: 0.35, pitch: 0.3, dist: 7 },
    };
  },

  cala: () => {
    const s = new Sculpt();
    // Mesa de merendero con mantel de cuadros.
    s.soft([1.1, 0.1, 2.3], 0.04, WOOD_LIGHT, { at: [5.4, 0.86, 0] });
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 4; j++) {
        s.box([0.22, 0.02, 0.22], (i + j) % 2 ? '#ffffff' : '#b9482f', { at: [5.07 + j * 0.22, 0.92, -0.55 + i * 0.22] });
      }
    }
    for (const x of [4.4, 6.4]) {
      s.soft([0.42, 0.09, 2.2], 0.04, WOOD_LIGHT, { at: [x, 0.46, 0] });
      for (const z of [-0.8, 0.8]) s.box([0.1, 0.44, 0.12], WOOD_DARK, { at: [x, 0.22, z] });
    }
    for (const z of [-0.8, 0.8]) {
      s.box([1.9, 0.1, 0.1], WOOD_DARK, { at: [5.4, 0.42, z] });
      s.box([0.1, 0.86, 0.1], WOOD_DARK, { at: [5.4, 0.43, z] });
    }
    // Cesta, sandía y sombrilla.
    s.soft([0.42, 0.28, 0.32], 0.08, '#c8a06c', { at: [5.5, 1.07, 0.75], top: '#e1c191' });
    s.ring(0.17, 0.025, '#ae8355', { at: [5.5, 1.2, 0.75] }, Math.PI);
    s.ball(0.2, '#53925c', { at: [5.35, 1.05, -0.4], scale: [1, 0.85, 1.2], top: '#82b770' }, 12);
    s.tube(0.04, 0.05, 2.9, CREAM, { at: [6.9, 1.45, -1.3], rot: [0, 0, 0.08] }, 8);
    for (let i = 0; i < 8; i++) {
      s.add(new THREE.ConeGeometry(1.7, 0.75, 3, 1, false, (i / 8) * TAU, TAU / 8), i % 2 ? '#ffffff' : '#f0be5e', { at: [6.8, 2.95, -1.3], rot: [0, 0, 0.08] });
    }
    railing(s, 8.6, -4, 4);
    return {
      body: s.build(),
      seat: { x: 4.4, z: 0.1, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 3.4, z: 1.4, yaw: FACE_PATH - 0.4 },
      pack: { x: 3.9, z: -1.5, yaw: 0.6 },
      view: { yaw: -0.25, pitch: 0.2, dist: 7.6 },
    };
  },

  faro: () => {
    const s = new Sculpt();
    const x = 8.2;
    const z = -1.5;
    s.tube(2.1, 2.4, 0.6, STONE, { at: [x, 0.3, z], top: STONE_LIGHT }, 22);
    const bands = ['#ffffff', '#b9482f', '#ffffff', '#b9482f', '#ffffff'];
    bands.forEach((c, i) => {
      const r0 = 1.45 - i * 0.12;
      s.tube(r0 - 0.12, r0, 1.5, c, { at: [x, 1.35 + i * 1.5, z] }, 20);
    });
    s.tube(1.2, 0.95, 0.28, '#4d5770', { at: [x, 8.24, z] }, 20);
    s.ring(1.15, 0.035, '#4d5770', { at: [x, 8.95, z], rot: [Math.PI / 2, 0, 0] });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * TAU;
      s.tube(0.03, 0.03, 0.6, '#4d5770', { at: [x + Math.cos(a) * 1.15, 8.66, z + Math.sin(a) * 1.15] }, 5);
    }
    s.tube(0.6, 0.6, 1.1, '#f0e6af', { at: [x, 8.9, z] }, 12);
    s.add(new THREE.SphereGeometry(0.8, 18, 8, 0, TAU, 0, Math.PI / 2), '#b9482f', { at: [x, 9.42, z] });
    s.ball(0.13, '#f0d16e', { at: [x, 10.28, z] }, 8);
    s.soft([0.16, 1.5, 0.85], 0.06, '#487595', { at: [x - 1.42, 1.3, z], rot: [0, 0, 0.06] });
    for (const y of [3.4, 6.2]) s.soft([0.16, 0.6, 0.42], 0.06, '#4d5770', { at: [x - 1.35 + (y - 2) * 0.085, y, z] });
    const { geo } = house({ w: 3, d: 2.4, h: 1.7, wall: '#ffffff', roof: '#d38163', roofTop: '#e29d79', trim: '#487595', door: '#487595' });
    s.include(geo, { at: [8, 0, 3.4], rot: [0, FACE_PATH, 0] });
    bench(s, 4.8, 1.6, FACE_PATH);
    return {
      body: s.build(),
      seat: { x: 4.8, z: 1.6, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 3.6, z: 0.6, yaw: FACE_PATH },
      pack: { x: 4.6, z: 3, yaw: 0.3 },
      view: { yaw: 0, pitch: 0.03, dist: 14.5, lift: 3.5 },
    };
  },

  hoguera: () => {
    const s = new Sculpt();
    campfire(s, 3.9, 0.9);
    logSeat(s, 5.3, 0.3, Math.PI / 2 - 0.2);
    logSeat(s, 4.7, 2.7, 0.35, 1.4);
    tent(s, 7.9, -1.6, FACE_PATH + 0.35, '#da8f5b', '#f0bb75');
    return {
      body: s.build(),
      seat: { x: 5.2, z: 0.3, yaw: FACE_PATH + 0.2, height: 0.48 },
      dog: { x: 4.2, z: -0.7, yaw: FACE_PATH + 0.7 },
      pack: { x: 5.6, z: -1.05, yaw: -0.6 },
      fire: [3.9, 0.1, 0.9],
      view: { yaw: -0.3, pitch: 0.2, dist: 8 },
    };
  },

  refugio: () => {
    const s = new Sculpt();
    const yaw = FACE_PATH + 0.12;
    const { geo, chimney } = house({
      w: 6.4, d: 4.4, h: 2.7, wall: STONE, wallTop: STONE_LIGHT, roof: '#565e74', roofTop: '#737d96',
      trim: '#b9482f', door: '#8a5c4b', pitch: 0.62,
    });
    s.include(geo, { at: [9.4, 0, -0.8], rot: [0, yaw, 0] });
    bench(s, 5.4, 1.8, FACE_PATH);
    s.tube(0.05, 0.06, 4.2, CREAM, { at: [6, 2.1, -4], top: '#ffffff' }, 7);
    return {
      body: s.build(),
      seat: { x: 5.4, z: 1.8, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 4.2, z: 0.6, yaw: FACE_PATH + 0.3 },
      pack: { x: 5.2, z: 3.2, yaw: 0.3 },
      smoke: turned(chimney, 9.4, -0.8, yaw),
      flag: { at: [6, 3.95, -4], color: '#b9482f', size: 1 },
      view: { yaw: -0.05, pitch: 0.14, dist: 9.6 },
    };
  },

  lago: () => {
    const s = new Sculpt();
    // Un embarcadero que entra en el agua.
    for (let i = 0; i < 9; i++) {
      s.soft([0.42, 0.1, 1.5], 0.03, i % 2 ? WOOD_LIGHT : '#c39f7a', { at: [4.6 + i * 0.47, 0.14, 0] });
    }
    for (const x of [6.2, 8.4]) for (const z of [-0.7, 0.7]) s.tube(0.09, 0.09, 1.6, WOOD_DARK, { at: [x, -0.2, z] }, 7);
    for (const [x, z, k] of [[5.8, 3.4, 0.9], [6.6, -3.8, 1.2], [5.2, -5, 0.6], [6.4, 5.2, 0.7]] as const) {
      s.rock(0.6 * k, STONE, { at: [x, 0.1, z], scale: [1.2, 0.8, 1], top: STONE_LIGHT });
    }
    logSeat(s, 4.2, 2.1, Math.PI / 2 + 0.15);
    return {
      body: s.build(),
      seat: { x: 8.2, z: 0, yaw: FACE_AWAY, height: 0.2 },
      dog: { x: 7.5, z: 0.4, yaw: FACE_AWAY, y: 0.19 },
      pack: { x: 6.9, z: -0.4, yaw: 1.2, y: 0.19 },
      pool: { x: 20, z: 0, r: 17, y: -0.35 },
      basin: { x: 20, r: 15.5 },
      view: { yaw: 0.3, pitch: 0.24, dist: 8.6 },
    };
  },

  pozo: () => {
    const s = new Sculpt();
    s.tube(0.95, 1, 0.9, '#cc9775', { at: [6.6, 0.45, -0.6], top: '#e2b893' }, 16);
    s.tube(0.72, 0.72, 0.93, '#413b50', { at: [6.6, 0.45, -0.6] }, 16);
    for (const z of [-1.55, 0.35]) s.tube(0.08, 0.09, 2.3, WOOD_DARK, { at: [6.6, 1.15, z] }, 7);
    s.tube(0.08, 0.08, 2.1, WOOD_LIGHT, { at: [6.6, 1.95, -0.6], rot: [Math.PI / 2, 0, 0] }, 8);
    for (const side of [-1, 1]) {
      s.soft([1.15, 0.12, 2.6], 0.04, '#ae6851', { at: [6.6 + side * 0.45, 2.45, -0.6], rot: [0, 0, -side * 0.6], top: '#d38f6e' });
    }
    s.tube(0.02, 0.02, 0.9, '#e4d9bc', { at: [6.6, 1.5, -0.6] }, 5);
    s.tube(0.2, 0.15, 0.3, WOOD_LIGHT, { at: [6.6, 1, -0.6] }, 10);
    s.tube(0.2, 0.15, 0.3, WOOD_LIGHT, { at: [5.3, 0.15, -1.2] }, 10);
    logSeat(s, 4.6, 1.5, Math.PI / 2);
    return {
      body: s.build(),
      seat: { x: 4.5, z: 1.5, yaw: FACE_PATH, height: 0.48 },
      dog: { x: 3.9, z: -0.1, yaw: FACE_PATH + 0.3 },
      pack: { x: 4.6, z: 2.8, yaw: 0.4 },
      view: front,
    };
  },

  cortijo: () => {
    const s = new Sculpt();
    const white = '#fffaf0';
    s.soft([3.6, 2.9, 6.4], 0.12, white, { at: [9.6, 1.45, -0.6] });
    s.soft([3, 2.1, 3], 0.12, white, { at: [9.6, 1.05, 3.8] });
    s.soft([3.8, 0.24, 6.6], 0.08, '#cb8063', { at: [9.6, 2.95, -0.6] });
    s.soft([3.2, 0.24, 3.2], 0.08, '#cb8063', { at: [9.6, 2.15, 3.9] });
    const x = 7.78;
    s.soft([0.12, 1.7, 0.95], 0.05, '#4e86ad', { at: [x, 0.85, -0.6] });
    for (const z of [-2.7, 1.3]) {
      s.soft([0.14, 0.85, 0.75], 0.05, '#4e86ad', { at: [x, 1.6, z] });
      s.box([0.16, 0.6, 0.5], '#f0dba1', { at: [x, 1.6, z] });
      s.soft([0.3, 0.16, 0.85], 0.05, '#bd7055', { at: [x - 0.12, 1.06, z] });
      for (let i = -1; i <= 1; i++) s.ball(0.12, i ? '#b9482f' : '#f0a4bb', { at: [x - 0.14, 1.22, z + i * 0.24] }, 7);
    }
    // Porche de cañas.
    for (const z of [-2.4, 1.4]) s.tube(0.07, 0.08, 2.35, WOOD, { at: [5.7, 1.17, z] }, 7);
    s.soft([2.5, 0.12, 4.5], 0.05, '#ceb280', { at: [6.7, 2.45, -0.5], rot: [0, 0, 0.1] });
    for (let i = 0; i < 5; i++) {
      s.soft([2.56, 0.05, 0.4], 0.02, '#b89868', { at: [6.7, 2.52, -2.3 + i * 0.9], rot: [0, 0, 0.1] });
    }
    bench(s, 5.2, 0.6, FACE_PATH);
    for (const [px, pz, k] of [[6, 2.2, 1], [6.3, 2.9, 0.7]] as const) {
      s.tube(0.28 * k, 0.18 * k, 0.55 * k, '#bd7055', { at: [px, 0.28 * k, pz], top: '#db9b74' }, 12);
      s.ball(0.34 * k, '#63956f', { at: [px, 0.75 * k, pz], top: '#8db47c' }, 9);
    }
    return {
      body: s.build(),
      seat: { x: 5.2, z: 0.6, yaw: FACE_PATH, height: 0.5 },
      dog: { x: 4.2, z: -0.9, yaw: FACE_PATH + 0.4 },
      pack: { x: 5.1, z: 2, yaw: 0.4 },
      view: { yaw: -0.1, pitch: 0.16, dist: 9.2 },
    };
  },

  arco: () => {
    const s = new Sculpt();
    // El camino pasa por debajo del arco.
    for (let i = 0; i <= 16; i++) {
      const a = (i / 16) * Math.PI;
      const thick = 1.65 + Math.cos(a) * 0.35 + (i % 3) * 0.12;
      s.rock(thick, i % 2 ? '#c87c5f' : '#d38e6b', {
        at: [1.2 - Math.cos(a) * 7, Math.sin(a) * 6.6, -7 + Math.sin(i * 2.1) * 0.3],
        rot: [i, i * 0.7, 0],
        scale: [1, 1, 0.9],
        top: '#e4b289',
      });
    }
    s.rock(2.4, '#bd7055', { at: [-6.4, 0.4, -7], top: '#db9b74' });
    s.rock(2.6, '#bd7055', { at: [8.8, 0.5, -7], top: '#db9b74' });
    campfire(s, 3.9, 0.9);
    logSeat(s, 5.2, 0.4, Math.PI / 2 - 0.2);
    return {
      body: s.build(),
      seat: { x: 5.1, z: 0.4, yaw: FACE_PATH + 0.2, height: 0.48 },
      dog: { x: 4.4, z: -0.8, yaw: FACE_PATH + 0.6 },
      pack: { x: 5.4, z: 1.8, yaw: 0.4 },
      fire: [3.9, 0.1, 0.9],
      view: { yaw: 1.2, pitch: 0.05, dist: 11.5, lift: 2.6 },
    };
  },

  cumbre: () => {
    const s = new Sculpt();
    // Hito de cima con su buzón y la bandera.
    const stones: [number, number, number][] = [
      [1.15, 0.35, 0], [0.95, 0.95, 0.3], [0.78, 1.45, 0.9], [0.58, 1.9, 1.7], [0.4, 2.25, 0.4],
    ];
    for (const [r, y, a] of stones) {
      s.rock(r, '#818899', { at: [5.6 + Math.cos(a) * 0.1, y, -0.4 + Math.sin(a) * 0.1], rot: [0, a, 0], scale: [1.15, 0.62, 1.1], top: '#e4eaf0' });
    }
    s.soft([0.42, 0.55, 0.34], 0.06, '#b9482f', { at: [4.55, 1, 0.3], rot: [0, 0.2, 0] });
    s.tube(0.06, 0.07, 3.8, '#b4906d', { at: [5.6, 3.6, -0.4], top: '#dec59f' }, 7);
    for (const [x, z, k] of [[8, 2.6, 1.1], [7.6, -3.2, 1.4], [3.6, 3.4, 0.6]] as const) {
      s.rock(0.8 * k, '#818899', { at: [x, 0.1, z], scale: [1.2, 0.75, 1], top: '#ffffff' });
    }
    logSeat(s, 4.4, 2, Math.PI / 2 + 0.3);
    return {
      body: s.build(),
      seat: { x: 4.3, z: 2, yaw: FACE_PATH + 0.3, height: 0.48 },
      dog: { x: 3.4, z: 0.4, yaw: FACE_PATH },
      pack: { x: 4.6, z: 3.4, yaw: 0.4 },
      flag: { at: [5.6, 5.3, -0.4], color: '#dfa935', size: 1.5 },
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

/** Letrero de salida: madera con el nombre de la ruta tallado a fresa, como en los parques. */
export function signboard(title: string, detail: string, blaze: string): { body: THREE.BufferGeometry; face: THREE.Mesh } {
  const s = new Sculpt();
  for (const x of [-0.92, 0.92]) s.box([0.14, 1.75, 0.14], '#765a45', { at: [x, 0.87, -0.06], top: '#8f7158' });
  s.soft([2.35, 0.92, 0.12], 0.035, '#8f6646', { at: [0, 1.32, 0.05], top: '#a87c57' });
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
  face.position.set(0, 1.32, 0.118);
  return { body: s.build(), face };
}
