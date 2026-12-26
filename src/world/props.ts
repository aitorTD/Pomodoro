/** Lo que crece y rueda junto al camino. Un metro es una unidad. */
import * as THREE from 'three';
import type { Blaze } from '../../shared/routes.ts';
import { Sculpt } from './geo.ts';
import { rng, TAU } from './math.ts';

export type PropName =
  | 'roble'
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
  | 'seta'
  | 'tronco'
  | 'oveja'
  | 'hito'
  | 'poste';

export const BLAZE_COLOR: Record<Blaze, string> = {
  verde: '#4f8f5b',
  amarilla: '#dfa935',
  roja: '#c8472f',
};

const PHI = Math.PI * (3 - Math.sqrt(5));
const mixer = new THREE.Color();
const blend = (from: string, to: string, f: number) => mixer.set(from).lerp(new THREE.Color(to), Math.min(1, Math.max(0, f))).getHex();

interface Crown {
  at: [number, number, number];
  /** Radios de la copa. */
  r: [number, number, number];
  puffs: number;
  size: number;
}

/** Copa de hojas: matas repartidas por la piel de varios elipsoides, más oscuras por abajo. */
const crown = (s: Sculpt, parts: Crown[], low: string, high: string, seed: number) => {
  const random = rng(seed);
  const floor = Math.min(...parts.map((p) => p.at[1] - p.r[1]));
  const roof = Math.max(...parts.map((p) => p.at[1] + p.r[1]));
  for (const { at, r, puffs, size } of parts) {
    for (let i = 0; i < puffs; i++) {
      const y = 1 - ((i + 0.5) / puffs) * 1.72;
      const flat = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * PHI + random() * 0.5;
      const k = 0.72 + random() * 0.2;
      const n: [number, number, number] = [Math.cos(a) * flat, y + 0.28, Math.sin(a) * flat];
      const py = at[1] + y * r[1] * k;
      s.leaf({
        at: [at[0] + n[0] * r[0] * k, py, at[2] + n[2] * r[2] * k],
        normal: n,
        size: size * (0.8 + random() * 0.4),
        turn: random() * TAU,
        color: blend(low, high, (py - floor) / (roof - floor) + (random() - 0.5) * 0.22),
      });
    }
  }
};

const branch = (s: Sculpt, from: [number, number, number], to: [number, number, number], r: number, paint: string) => {
  const a = new THREE.Vector3(...from);
  const b = new THREE.Vector3(...to);
  const e = new THREE.Euler().setFromQuaternion(
    new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
  );
  const m = a.clone().add(b).multiplyScalar(0.5);
  s.tube(r * 0.55, r, a.distanceTo(b), paint, { at: [m.x, m.y, m.z], rot: [e.x, e.y, e.z] }, 6);
};

const oak = () => {
  const s = new Sculpt();
  const bark = '#6b5a4c';
  branch(s, [0, -0.2, 0], [0.08, 1.5, 0], 0.24, bark);
  branch(s, [0.05, 1.3, 0], [0.9, 2.5, 0.2], 0.13, bark);
  branch(s, [0.05, 1.2, 0], [-0.8, 2.4, -0.3], 0.13, bark);
  branch(s, [0.05, 1.4, 0], [0.05, 3, 0.1], 0.14, bark);
  crown(s, [
    { at: [0, 3.15, 0], r: [1.35, 1.05, 1.3], puffs: 24, size: 0.7 },
    { at: [1, 2.6, 0.3], r: [0.95, 0.72, 0.95], puffs: 13, size: 0.58 },
    { at: [-0.95, 2.55, -0.25], r: [0.95, 0.75, 0.95], puffs: 13, size: 0.58 },
  ], '#5b7550', '#b3bd6e', 3);
  return s.build();
};

const beech = () => {
  const s = new Sculpt();
  const bark = '#a79c92';
  branch(s, [0, -0.2, 0], [-0.06, 2.5, 0], 0.2, bark);
  branch(s, [-0.04, 2, 0], [0.7, 3.5, 0.2], 0.1, bark);
  branch(s, [-0.05, 2.2, 0], [-0.75, 3.6, -0.2], 0.1, bark);
  branch(s, [-0.06, 2.4, 0], [0, 4.4, 0], 0.13, bark);
  crown(s, [
    { at: [0, 4.35, 0], r: [1.1, 1.25, 1.1], puffs: 23, size: 0.66 },
    { at: [0.75, 3.5, 0.25], r: [0.85, 0.8, 0.85], puffs: 13, size: 0.56 },
    { at: [-0.75, 3.55, -0.2], r: [0.88, 0.85, 0.88], puffs: 13, size: 0.56 },
  ], '#a8a0a0', '#ffffff', 8);
  return s.build();
};

/** Abeto de ramas caídas: pisos de matas alargadas que se estrechan hacia la punta. */
const fir = (low: string, high: string, snow = false) => {
  const s = new Sculpt();
  const random = rng(17);
  s.tube(0.05, 0.17, 5.4, '#5d5048', { at: [0, 2.6, 0] }, 6);
  const floors = 9;
  for (let f = 0; f < floors; f++) {
    const k = f / (floors - 1);
    const y = 1.05 + k * 4.35;
    const r = 1.2 * (1 - k) ** 0.92 + 0.04;
    const n = Math.max(1, Math.round(7 - k * 5.4));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * TAU + f * 1.3 + random() * 0.4;
      const reach = r * (0.62 + random() * 0.14) * (n === 1 ? 0 : 1);
      const at: [number, number, number] = [Math.cos(a) * reach, y - 0.1 * random(), Math.sin(a) * reach];
      const size = 0.15 + r * 0.6;
      const normal: [number, number, number] = [Math.cos(a), 0.55, Math.sin(a)];
      s.leaf({ at, normal, size, turn: (random() - 0.5) * 0.3, color: blend(low, high, k * 0.75 + random() * 0.25), kind: 'needle' });
      if (snow && random() < 0.72) {
        s.leaf({ at: [at[0] * 0.92, at[1] + size * 0.3, at[2] * 0.92], normal: [normal[0], 1.4, normal[2]], size: size * 0.74, turn: (random() - 0.5) * 0.2, color: '#ffffff', kind: 'needle' });
      }
    }
  }
  return s.build();
};

const stonePine = () => {
  const s = new Sculpt();
  const bark = '#84604c';
  branch(s, [0, -0.2, 0], [0.22, 2.6, 0], 0.2, bark);
  branch(s, [0.2, 2.4, 0], [1.1, 3.7, 0.3], 0.1, bark);
  branch(s, [0.2, 2.4, 0], [-0.7, 3.7, -0.2], 0.1, bark);
  branch(s, [0.22, 2.5, 0], [0.2, 3.9, 0.1], 0.1, bark);
  crown(s, [
    { at: [0.2, 4.1, 0], r: [1.6, 0.6, 1.5], puffs: 26, size: 0.56 },
    { at: [1.2, 3.85, 0.4], r: [0.95, 0.4, 0.95], puffs: 11, size: 0.48 },
    { at: [-0.85, 3.85, -0.3], r: [1, 0.42, 1], puffs: 11, size: 0.48 },
  ], '#466a58', '#93a96d', 12);
  return s.build();
};

const bush = (low: string, high: string) => {
  const s = new Sculpt();
  crown(s, [
    { at: [0, 0.28, 0], r: [0.5, 0.42, 0.5], puffs: 9, size: 0.34 },
    { at: [0.45, 0.2, 0.1], r: [0.34, 0.28, 0.34], puffs: 5, size: 0.26 },
  ], low, high, 5);
  return s.build();
};

/**
 * Mata de hierba. La base sale blanca para que la copia la tiña del color del
 * suelo: así nace de él en vez de estar posada encima.
 */
const tuft = (blades: number, height: number, tip: string, spread = 0.2, width = 0.034) => {
  const s = new Sculpt();
  const random = rng(blades * 31);
  for (let i = 0; i < blades; i++) {
    const a = random() * TAU;
    const d = Math.sqrt(random()) * spread;
    const lean = 0.15 + random() * 0.5;
    const h = height * (0.55 + random() * 0.6);
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    const [x, z] = [dx * d, dz * d];
    // Dos triángulos: el tallo y la punta vencida.
    const face = random() * TAU;
    const [wx, wz] = [Math.cos(face) * width, Math.sin(face) * width];
    const [mx, mz] = [x + dx * lean * h * 0.35, z + dz * lean * h * 0.35];
    const [ex, ez] = [x + dx * lean * h, z + dz * lean * h];
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([
      x - wx, 0, z - wz, x + wx, 0, z + wz, mx + wx * 0.7, h * 0.6, mz + wz * 0.7,
      x - wx, 0, z - wz, mx + wx * 0.7, h * 0.6, mz + wz * 0.7, mx - wx * 0.7, h * 0.6, mz - wz * 0.7,
      mx - wx * 0.7, h * 0.6, mz - wz * 0.7, mx + wx * 0.7, h * 0.6, mz + wz * 0.7, ex, h, ez,
    ], 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(27), 3));
    s.add(geo, '#ffffff', { top: tip, lit: true });
  }
  return s.build();
};

/** Flor de prado: un tallo y una cabezuela; de lejos, una mota de color. */
const flower = () => {
  const s = new Sculpt();
  const random = rng(4);
  for (let i = 0; i < 5; i++) {
    const [x, z, h] = [(random() - 0.5) * 0.7, (random() - 0.5) * 0.7, 0.22 + random() * 0.2];
    s.tube(0.008, 0.011, h, '#7d8a55', { at: [x, h / 2, z], lit: true }, 3);
    s.ball(0.026 + random() * 0.012, '#ffffff', { at: [x, h, z], scale: [1, 0.62, 1], lit: true }, 6);
  }
  return s.build();
};

const mushroom = () => {
  const s = new Sculpt();
  const one = (x: number, z: number, k: number) => {
    s.tube(0.05 * k, 0.075 * k, 0.24 * k, '#fff1dc', { at: [x, 0.12 * k, z] }, 8);
    s.add(new THREE.SphereGeometry(0.19 * k, 12, 6, 0, TAU, 0, Math.PI / 2), '#b5402f', {
      at: [x, 0.2 * k, z],
      scale: [1, 0.85, 1],
    });
    s.tube(0.19 * k, 0.17 * k, 0.03 * k, '#fff1dc', { at: [x, 0.2 * k, z] }, 12);
    for (const [a, e] of [[0.4, 0.7], [2.3, 0.9], [4.4, 0.75], [5.5, 1.15]] as const) {
      s.ball(0.035 * k, '#ffffff', {
        at: [
          x + Math.cos(a) * Math.cos(e) * 0.185 * k,
          0.2 * k + Math.sin(e) * 0.16 * k,
          z + Math.sin(a) * Math.cos(e) * 0.185 * k,
        ],
      }, 6);
    }
  };
  one(0, 0, 1);
  one(0.26, 0.1, 0.62);
  return s.build();
};

const agave = () => {
  const s = new Sculpt();
  for (let i = 0; i < 13; i++) {
    const a = i * 2.4;
    const lean = 0.25 + (i / 13) * 0.95;
    const h = 1.15 - (i / 13) * 0.25;
    s.cone(0.13, h, '#5f8579', {
      at: [Math.cos(a) * Math.sin(lean) * h * 0.46, Math.cos(lean) * h * 0.46, Math.sin(a) * Math.sin(lean) * h * 0.46],
      rot: [Math.sin(a) * lean, 0, -Math.cos(a) * lean],
      top: '#a9bd9a',
    }, 5);
  }
  s.tube(0.045, 0.07, 4.2, '#8a9a5b', { at: [0, 2.1, 0] }, 6);
  for (let i = 0; i < 6; i++) {
    const y = 2.9 + i * 0.26;
    const a = i * 2.1;
    const r = 0.5 - i * 0.055;
    s.tube(0.02, 0.025, r, '#8a9a5b', { at: [Math.cos(a) * r * 0.5, y, Math.sin(a) * r * 0.5], rot: [Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4] }, 4);
    s.ball(0.16, '#d8ae55', { at: [Math.cos(a) * r, y + 0.08, Math.sin(a) * r], scale: [1, 0.6, 1] }, 7);
  }
  return s.build();
};

const pricklyPear = () => {
  const s = new Sculpt();
  const pad = (x: number, y: number, z: number, r: number, tilt: number, turn: number) => {
    s.ball(r, '#56795f', { at: [x, y, z], rot: [0, turn, tilt], scale: [0.8, 1.1, 0.3], top: '#93a673' }, 10);
  };
  pad(0, 0.4, 0, 0.42, 0, 0);
  pad(0.32, 0.95, 0.04, 0.34, -0.5, 0.2);
  pad(-0.28, 0.98, -0.03, 0.36, 0.42, -0.3);
  pad(-0.52, 1.5, 0, 0.26, 0.7, 0.4);
  pad(0.05, 1.42, 0.08, 0.28, -0.1, 0.7);
  for (const [x, y] of [[0.58, 1.24], [0.42, 1.32], [-0.7, 1.74], [-0.5, 1.8], [0.12, 1.75]] as const) {
    s.ball(0.075, '#b9485a', { at: [x, y, 0.03], scale: [0.8, 1.2, 0.8] }, 6);
  }
  return s.build();
};

const sheep = () => {
  const s = new Sculpt();
  const wool = '#f3ecdd';
  s.ball(0.42, wool, { at: [0, 0.66, 0], scale: [0.88, 0.84, 1.2] }, 12);
  for (const [x, y, z, r] of [
    [0.2, 0.86, 0.22, 0.22], [-0.2, 0.86, 0.18, 0.22], [0, 0.92, -0.2, 0.25],
    [0.28, 0.62, -0.18, 0.23], [-0.28, 0.62, -0.16, 0.23], [0, 0.7, -0.48, 0.2],
  ] as const) s.ball(r, wool, { at: [x, y, z] }, 8);
  s.ball(0.17, '#3c3a4a', { at: [0, 0.84, 0.6], scale: [0.85, 1.15, 1], rot: [0.5, 0, 0] }, 10);
  s.ball(0.16, wool, { at: [0, 1.0, 0.52] }, 8);
  for (const x of [-1, 1]) {
    s.ball(0.07, '#3c3a4a', { at: [x * 0.18, 0.9, 0.54], scale: [1.4, 0.55, 0.8], rot: [0, 0, x * -0.4] }, 6);
    for (const z of [-0.28, 0.28]) s.tube(0.05, 0.05, 0.4, '#3c3a4a', { at: [x * 0.18, 0.2, z] }, 6);
  }
  return s.build();
};

/** Poste con la marca de pintura del sendero: blanco arriba, color debajo. */
const waymark = (blaze: Blaze) => {
  const s = new Sculpt();
  s.box([0.17, 1.15, 0.17], '#6d5747', { at: [0, 0.55, 0], top: '#8f7259' });
  s.box([0.2, 0.15, 0.2], '#ffffff', { at: [0, 0.94, 0] });
  s.box([0.2, 0.15, 0.2], BLAZE_COLOR[blaze], { at: [0, 0.79, 0] });
  s.add(new THREE.ConeGeometry(0.13, 0.12, 4), '#8f7259', { at: [0, 1.18, 0], rot: [0, Math.PI / 4, 0] });
  return s.build();
};

const makers: Record<PropName, (blaze: Blaze) => THREE.BufferGeometry> = {
  roble: oak,
  haya: beech,
  pino: () => fir('#2f4f4b', '#6f8f6c'),
  pinoNevado: () => fir('#33504f', '#6d8a7c', true),
  pinoPiñonero: stonePine,
  pita: agave,
  chumbera: pricklyPear,
  arbusto: () => bush('#62774f', '#a9b268'),
  arbustoSeco: () => tuft(15, 0.6, '#fff4d2', 0.16),
  roca: () => new Sculpt()
    .rock(0.55, '#7d838a', { at: [0, 0.2, 0], scale: [1.25, 0.72, 1], top: '#c3c4bd' }, 2)
    .rock(0.26, '#7d838a', { at: [0.66, 0.06, 0.2], scale: [1.2, 0.7, 1], top: '#b3b5b0' })
    .build(),
  rocaRoja: () => new Sculpt()
    .rock(0.6, '#8f4a3a', { at: [0, 0.22, 0], scale: [1.3, 0.75, 1], top: '#d59062' }, 2)
    .rock(0.28, '#8f4a3a', { at: [-0.72, 0.07, 0.1], scale: [1.2, 0.7, 1], top: '#c57e56' })
    .build(),
  rocaNevada: () => new Sculpt()
    .rock(0.6, '#626d7a', { at: [0, 0.2, 0], scale: [1.25, 0.75, 1], top: '#9aa3ab' }, 2)
    .rock(0.5, '#ffffff', { at: [0, 0.42, 0], scale: [1.2, 0.36, 0.95] }, 2)
    .build(),
  hierba: () => tuft(14, 0.3, '#f7f0bf', 0.42, 0.024),
  flor: flower,
  seta: mushroom,
  tronco: () => new Sculpt()
    .tube(0.24, 0.27, 1.9, '#6d584a', { at: [0, 0.22, 0], rot: [0, 0, Math.PI / 2] }, 10)
    .tube(0.2, 0.2, 1.93, '#d6b58c', { at: [0, 0.22, 0], rot: [0, 0, Math.PI / 2] }, 10)
    .ball(0.2, '#87955a', { at: [0.3, 0.4, 0.05], scale: [1.8, 0.35, 1] }, 8)
    .build(),
  oveja: sheep,
  hito: () => new Sculpt()
    .rock(0.36, '#7d838a', { at: [0, 0.14, 0], scale: [1.3, 0.5, 1.1], top: '#b9bbb5' })
    .rock(0.27, '#8a9096', { at: [0.03, 0.38, 0], scale: [1.25, 0.5, 1], top: '#c6c7c0' })
    .rock(0.19, '#7d838a', { at: [-0.02, 0.57, 0.02], scale: [1.2, 0.55, 1], top: '#b9bbb5' })
    .rock(0.11, '#8a9096', { at: [0, 0.71, 0], top: '#c6c7c0' })
    .build(),
  poste: waymark,
};

/** Cuánto mueve el viento cada cosa. Las piedras y las ovejas no se menean. */
export const SWAY: Partial<Record<PropName, number>> = {
  roble: 0.009, haya: 0.01, pino: 0.007, pinoNevado: 0.005, pinoPiñonero: 0.007,
  arbusto: 0.02, arbustoSeco: 0.09, hierba: 0.13, flor: 0.12, pita: 0.006,
};

/** Altura desde la que se aplica el tinte de cada copia: troncos y tallos conservan su color. */
export const TINT_FROM: Partial<Record<PropName, number>> = { haya: 2.6, flor: 0.2 };

/** Lo que se pega al suelo: no da sombra, se ve por las dos caras y toma el color del terreno. */
export const TURF = new Set<PropName>(['hierba', 'arbustoSeco']);

const cache = new Map<string, THREE.BufferGeometry>();

export function propGeometry(name: PropName, blaze: Blaze): THREE.BufferGeometry {
  const key = name === 'poste' ? `${name}:${blaze}` : name;
  let geo = cache.get(key);
  if (!geo) cache.set(key, (geo = makers[name](blaze)));
  return geo;
}
