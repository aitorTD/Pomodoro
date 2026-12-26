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
  verde: '#2fa84f',
  amarilla: '#ffc629',
  roja: '#e5383b',
};

const blobTree = (trunk: string, trunkTop: string, height: number, crown: string, crownTop: string) => {
  const s = new Sculpt();
  s.tube(0.14, 0.24, height, trunk, { at: [0, height / 2, 0], top: trunkTop }, 7);
  s.tube(0.06, 0.1, 0.9, trunk, { at: [0.32, height * 0.78, 0], rot: [0, 0, -0.8] }, 5);
  const blobs: [number, number, number, number][] = [
    [0, height + 0.75, 0, 1.25],
    [0.85, height + 0.35, 0.25, 0.8],
    [-0.8, height + 0.45, -0.2, 0.86],
    [0.1, height + 0.3, 0.85, 0.72],
    [0.05, height + 1.6, -0.1, 0.78],
  ];
  for (const [x, y, z, r] of blobs) {
    s.add(new THREE.IcosahedronGeometry(r, 2), crown, { at: [x, y, z], scale: [1, 0.88, 1], top: crownTop });
  }
  return s.build();
};

const pine = (dark: string, light: string, snow?: string) => {
  const s = new Sculpt();
  s.tube(0.12, 0.2, 1.1, '#7a5238', { at: [0, 0.55, 0] }, 7);
  const tiers: [number, number, number][] = [
    [1.35, 1.9, 1.7],
    [1.08, 1.7, 2.75],
    [0.78, 1.5, 3.75],
    [0.45, 1.1, 4.6],
  ];
  tiers.forEach(([r, h, y], i) => {
    s.cone(r, h, dark, { at: [0, y, 0], rot: [0, i * 0.7, 0], top: light }, 10);
    if (snow) s.cone(r * 0.66, h * 0.62, snow, { at: [0, y + h * 0.215, 0], rot: [0, i * 0.7, 0] }, 10);
  });
  return s.build();
};

const tuft = (low: string, high: string, blades: number, height: number) => {
  const s = new Sculpt();
  const random = rng(blades * 31);
  for (let i = 0; i < blades; i++) {
    const a = (i / blades) * TAU + random() * 0.6;
    const lean = 0.28 + random() * 0.35;
    const h = height * (0.7 + random() * 0.5);
    s.cone(0.045, h, low, {
      at: [Math.cos(a) * 0.09, h * 0.46, Math.sin(a) * 0.09],
      rot: [Math.sin(a) * lean, 0, -Math.cos(a) * lean],
      top: high,
      lit: true,
    }, 4);
  }
  return s.build();
};

const flower = () => {
  const s = new Sculpt();
  s.tube(0.016, 0.02, 0.3, '#4f9a45', { at: [0, 0.15, 0], lit: true }, 5);
  s.ball(0.09, '#5aa53f', { at: [0.07, 0.07, 0], scale: [1.2, 0.35, 0.6], rot: [0, 0, 0.5], lit: true }, 6);
  // La cara de la flor se inclina para que se vea desde la altura de la cámara.
  const face = new THREE.Euler(0.62, 0, 0);
  const v = new THREE.Vector3();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    v.set(Math.cos(a) * 0.085, 0, Math.sin(a) * 0.085).applyEuler(face);
    s.ball(0.062, '#ffffff', { at: [v.x, 0.33 + v.y, v.z], rot: [0.62, 0, 0], scale: [1, 0.4, 1], lit: true }, 7);
  }
  v.set(0, 0.03, 0).applyEuler(face);
  s.ball(0.05, '#ffdf5e', { at: [v.x, 0.33 + v.y, v.z], scale: [1, 0.8, 1], lit: true }, 7);
  return s.build();
};

const mushroom = () => {
  const s = new Sculpt();
  const one = (x: number, z: number, k: number) => {
    s.tube(0.05 * k, 0.075 * k, 0.24 * k, '#fff1dc', { at: [x, 0.12 * k, z] }, 8);
    s.add(new THREE.SphereGeometry(0.19 * k, 12, 6, 0, TAU, 0, Math.PI / 2), '#d8322f', {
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
    s.cone(0.13, h, '#5b9b86', {
      at: [Math.cos(a) * Math.sin(lean) * h * 0.46, Math.cos(lean) * h * 0.46, Math.sin(a) * Math.sin(lean) * h * 0.46],
      rot: [Math.sin(a) * lean, 0, -Math.cos(a) * lean],
      top: '#a5d2ac',
    }, 5);
  }
  s.tube(0.045, 0.07, 4.2, '#8a9a5b', { at: [0, 2.1, 0] }, 6);
  for (let i = 0; i < 6; i++) {
    const y = 2.9 + i * 0.26;
    const a = i * 2.1;
    const r = 0.5 - i * 0.055;
    s.tube(0.02, 0.025, r, '#8a9a5b', { at: [Math.cos(a) * r * 0.5, y, Math.sin(a) * r * 0.5], rot: [Math.sin(a) * 1.4, 0, -Math.cos(a) * 1.4] }, 4);
    s.ball(0.16, '#f2c14e', { at: [Math.cos(a) * r, y + 0.08, Math.sin(a) * r], scale: [1, 0.6, 1] }, 7);
  }
  return s.build();
};

const pricklyPear = () => {
  const s = new Sculpt();
  const pad = (x: number, y: number, z: number, r: number, tilt: number, turn: number) => {
    s.ball(r, '#4f9560', { at: [x, y, z], rot: [0, turn, tilt], scale: [0.8, 1.1, 0.3], top: '#86c06c' }, 10);
  };
  pad(0, 0.4, 0, 0.42, 0, 0);
  pad(0.32, 0.95, 0.04, 0.34, -0.5, 0.2);
  pad(-0.28, 0.98, -0.03, 0.36, 0.42, -0.3);
  pad(-0.52, 1.5, 0, 0.26, 0.7, 0.4);
  pad(0.05, 1.42, 0.08, 0.28, -0.1, 0.7);
  for (const [x, y] of [[0.58, 1.24], [0.42, 1.32], [-0.7, 1.74], [-0.5, 1.8], [0.12, 1.75]] as const) {
    s.ball(0.075, '#e0475b', { at: [x, y, 0.03], scale: [0.8, 1.2, 0.8] }, 6);
  }
  return s.build();
};

const sheep = () => {
  const s = new Sculpt();
  const wool = '#fffaf0';
  s.ball(0.42, wool, { at: [0, 0.66, 0], scale: [0.88, 0.84, 1.2] }, 12);
  for (const [x, y, z, r] of [
    [0.2, 0.86, 0.22, 0.22], [-0.2, 0.86, 0.18, 0.22], [0, 0.92, -0.2, 0.25],
    [0.28, 0.62, -0.18, 0.23], [-0.28, 0.62, -0.16, 0.23], [0, 0.7, -0.48, 0.2],
  ] as const) s.ball(r, wool, { at: [x, y, z] }, 8);
  s.ball(0.17, '#3c3a4a', { at: [0, 0.84, 0.6], scale: [0.85, 1.15, 1], rot: [0.5, 0, 0] }, 10);
  s.ball(0.16, wool, { at: [0, 1.0, 0.52] }, 8);
  for (const x of [-1, 1]) {
    s.ball(0.07, '#3c3a4a', { at: [x * 0.18, 0.9, 0.54], scale: [1.4, 0.55, 0.8], rot: [0, 0, x * -0.4] }, 6);
    s.ball(0.03, '#ffffff', { at: [x * 0.075, 0.9, 0.74] }, 6);
    for (const z of [-0.28, 0.28]) s.tube(0.05, 0.05, 0.4, '#3c3a4a', { at: [x * 0.18, 0.2, z] }, 6);
  }
  return s.build();
};

/** Poste con la marca de pintura del sendero: blanco arriba, color debajo. */
const waymark = (blaze: Blaze) => {
  const s = new Sculpt();
  s.box([0.17, 1.15, 0.17], '#8a5a3a', { at: [0, 0.55, 0], top: '#a9744b' });
  s.box([0.2, 0.15, 0.2], '#ffffff', { at: [0, 0.94, 0] });
  s.box([0.2, 0.15, 0.2], BLAZE_COLOR[blaze], { at: [0, 0.79, 0] });
  s.add(new THREE.ConeGeometry(0.13, 0.12, 4), '#a9744b', { at: [0, 1.18, 0], rot: [0, Math.PI / 4, 0] });
  return s.build();
};

const makers: Record<PropName, (blaze: Blaze) => THREE.BufferGeometry> = {
  roble: () => blobTree('#7a4f35', '#94633f', 1.7, '#4faa4a', '#8fd65a'),
  haya: () => blobTree('#a99a8c', '#cbbfae', 2.5, '#c9c9c9', '#ffffff'),
  pino: () => pine('#256d55', '#4fa777'),
  pinoNevado: () => pine('#24605a', '#3d8a78', '#f6fbff'),
  pinoPiñonero: () => {
    const s = new Sculpt();
    s.tube(0.13, 0.22, 3.6, '#8b5a3c', { at: [0.1, 1.8, 0], rot: [0, 0, -0.06], top: '#a8714b' }, 7);
    for (const [x, y, z, r] of [
      [0.2, 3.9, 0, 1.35], [1.1, 3.75, 0.3, 0.85], [-0.8, 3.8, -0.2, 0.95], [0.2, 3.78, 1, 0.8], [0.3, 3.8, -1, 0.8],
    ] as const) {
      s.add(new THREE.IcosahedronGeometry(r, 2), '#2f8a55', { at: [x, y, z], scale: [1, 0.46, 1], top: '#7cc65b' });
    }
    return s.build();
  },
  pita: agave,
  chumbera: pricklyPear,
  arbusto: () => {
    const s = new Sculpt();
    for (const [x, y, z, r] of [[0, 0.34, 0, 0.5], [0.42, 0.26, 0.1, 0.36], [-0.38, 0.26, -0.08, 0.38]] as const) {
      s.add(new THREE.IcosahedronGeometry(r, 1), '#4a9f4c', { at: [x, y, z], scale: [1, 0.85, 1], top: '#8ed15c' });
    }
    return s.build();
  },
  arbustoSeco: () => tuft('#a67a3e', '#e3c069', 11, 0.62),
  roca: () => new Sculpt()
    .rock(0.55, '#8f97a8', { at: [0, 0.24, 0], scale: [1.15, 0.8, 1], top: '#c9cfda' })
    .rock(0.28, '#8f97a8', { at: [0.62, 0.1, 0.18], top: '#b9c0cd' })
    .build(),
  rocaRoja: () => new Sculpt()
    .rock(0.6, '#b9522f', { at: [0, 0.25, 0], scale: [1.2, 0.85, 1], top: '#e98a51' })
    .rock(0.3, '#b9522f', { at: [-0.7, 0.1, 0.1], top: '#dd7a45' })
    .build(),
  rocaNevada: () => new Sculpt()
    .rock(0.6, '#76819a', { at: [0, 0.24, 0], scale: [1.15, 0.8, 1], top: '#a3aec2' })
    .rock(0.5, '#ffffff', { at: [0, 0.48, 0], scale: [1.1, 0.42, 0.95] })
    .build(),
  hierba: () => tuft('#6bb548', '#c3ec7a', 6, 0.42),
  flor: flower,
  seta: mushroom,
  tronco: () => new Sculpt()
    .tube(0.24, 0.27, 1.9, '#7d5337', { at: [0, 0.24, 0], rot: [0, 0, Math.PI / 2] }, 10)
    .tube(0.2, 0.2, 1.93, '#e6bd86', { at: [0, 0.24, 0], rot: [0, 0, Math.PI / 2] }, 10)
    .ball(0.2, '#79b84c', { at: [0.3, 0.42, 0.05], scale: [1.6, 0.5, 1] }, 8)
    .build(),
  oveja: sheep,
  hito: () => new Sculpt()
    .rock(0.36, '#8f97a8', { at: [0, 0.16, 0], scale: [1.2, 0.6, 1.1], top: '#c0c7d4' })
    .rock(0.27, '#a3abba', { at: [0.03, 0.44, 0], scale: [1.15, 0.6, 1], top: '#d0d6e0' })
    .rock(0.19, '#8f97a8', { at: [-0.02, 0.66, 0.02], scale: [1.1, 0.65, 1], top: '#c0c7d4' })
    .rock(0.11, '#a3abba', { at: [0, 0.83, 0], top: '#d0d6e0' })
    .build(),
  poste: waymark,
};

/** Cuánto mueve el viento cada cosa. Las piedras y las ovejas no se menean. */
export const SWAY: Partial<Record<PropName, number>> = {
  roble: 0.018, haya: 0.02, pino: 0.013, pinoNevado: 0.01, pinoPiñonero: 0.012,
  arbusto: 0.03, arbustoSeco: 0.09, hierba: 0.14, flor: 0.12, pita: 0.008,
};

/** Altura desde la que se aplica el tinte de cada copia: troncos y tallos conservan su color. */
export const TINT_FROM: Partial<Record<PropName, number>> = { roble: 1.35, haya: 2, pino: 0.9, flor: 0.24 };

const cache = new Map<string, THREE.BufferGeometry>();

export function propGeometry(name: PropName, blaze: Blaze): THREE.BufferGeometry {
  const key = name === 'poste' ? `${name}:${blaze}` : name;
  let geo = cache.get(key);
  if (!geo) cache.set(key, (geo = makers[name](blaze)));
  return geo;
}
