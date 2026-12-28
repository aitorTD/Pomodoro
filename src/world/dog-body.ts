/** El cuerpo del perro: tres razas, un mismo esqueleto y un manto pintado a mano. Mira hacia +z. */
import * as THREE from 'three';
import { CLOTHS, COATS } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import { Body, grid, lock } from './body.ts';
import type { Grip } from './body.ts';
import { Clay } from './clay.ts';
import { blend } from './geo.ts';
import type { Vec3 } from './geo.ts';
import { clamp, lerp, noise, smooth, TAU, track } from './math.ts';
import type { Keys } from './math.ts';

const INKY = '#22232a';

export type Leg = 'FL' | 'FR' | 'HL' | 'HR';
export const LEGS: readonly Leg[] = ['FL', 'FR', 'HL', 'HR'];
export type Bone =
  | 'body' | 'chest' | 'neck' | 'head' | 'eyes' | 'jaw' | 'tongue' | 'earL' | 'earR' | 'tipL' | 'tipR' | 'tail1' | 'tail2' | 'tail3' | 'scarf'
  | `${'up' | 'low' | 'paw' | 'toe'}${Leg}`;

export interface Breed {
  /** Altura de la cruz, medio largo entre patas, grosor del pecho y del vientre, y separación de las patas. */
  high: number; long: number; chest: number; belly: number; wide: number;
  /** Grosor de la pata, tamaño de la cabeza, largo del hocico y grosor del cuello. */
  leg: number; head: number; muzzle: number; nape: number;
  /** Dónde queda la cabeza respecto al arranque del cuello. */
  neck: Vec3;
  ear: 'media' | 'larga' | 'caida';
  tail: number;
  /** Cuánto se levanta la cola y lo peluda que es. */
  flag: number;
  shag: number;
  /** Metros que avanza en un ciclo al paso. */
  stride: number;
  /** Tamaño del triángulo con que se modela. */
  cell: number;
}

export const BREEDS: Record<Exclude<Look['dog'], 'no'>, Breed> = {
  ratonera: { high: 0.35, long: 0.16, chest: 0.11, belly: 0.084, wide: 0.058, leg: 0.026, head: 1.06, muzzle: 0.95, nape: 0.056, neck: [0, 0.118, 0.082], ear: 'media', tail: 0.17, flag: -0.55, shag: 0.2, stride: 0.6, cell: 0.0084 },
  salchicha: { high: 0.215, long: 0.245, chest: 0.098, belly: 0.08, wide: 0.058, leg: 0.026, head: 0.92, muzzle: 1.4, nape: 0.05, neck: [0, 0.118, 0.092], ear: 'larga', tail: 0.24, flag: -1.0, shag: 0, stride: 0.42, cell: 0.0078 },
  mastin: { high: 0.64, long: 0.3, chest: 0.2, belly: 0.158, wide: 0.112, leg: 0.05, head: 1.62, muzzle: 1.02, nape: 0.08, neck: [0, 0.15, 0.17], ear: 'caida', tail: 0.42, flag: -1.75, shag: 1, stride: 1.16, cell: 0.0145 },
};

/** Largo de cada tramo de una pata y dónde se articula. */
export interface Limb { at: Vec3; upper: number; lower: number; foot: number }
export interface Build { breed: Breed; plan: (readonly [Bone, Bone | null, Vec3])[]; limbs: Record<Leg, Limb> }

export function measure(breed: Breed): Build {
  const { high, long, chest, wide } = breed;
  const front = high - chest * 0.42;
  const hip = high - chest * 0.16;
  const [paw, hock] = [high * 0.13, high * 0.26];
  const limb = (x: number, hind: boolean): Limb => {
    const y = hind ? hip : front;
    const foot = hind ? hock : paw;
    // La pata trasera va siempre flexionada; la delantera, casi recta.
    const reach = (y - foot) * (hind ? 1.17 : 1.04);
    return { at: [x, y, hind ? -long : long], upper: reach * (hind ? 0.5 : 0.46), lower: reach * (hind ? 0.5 : 0.54), foot };
  };
  const limbs = { FL: limb(wide, false), FR: limb(-wide, false), HL: limb(wide * 0.92, true), HR: limb(-wide * 0.92, true) };
  const neckAt: Vec3 = [0, high + chest * 0.22, long + chest * 0.42];
  const headAt: Vec3 = [neckAt[0], neckAt[1] + breed.neck[1], neckAt[2] + breed.neck[2]];
  const h = breed.head;
  const on = (x: number, y: number, z: number): Vec3 => [headAt[0] + x * h, headAt[1] + y * h, headAt[2] + z * h];
  const tail: Vec3 = [0, high + chest * 0.34, -long - chest * 0.78];
  const t = breed.tail / 3;
  const plan: Build['plan'] = [
    ['body', null, [0, high - 0.01, -long * 0.6]], ['chest', 'body', [0, high - 0.01, long * 0.35]], ['neck', 'chest', neckAt], ['head', 'neck', headAt],
    ['eyes', 'head', on(0, EYE[1] + 0.002, 0.07)], ['jaw', 'head', on(0, -0.004, 0.04)], ['tongue', 'jaw', on(0, -0.012, 0.07 + 0.04 * breed.muzzle)],
    ...(['L', 'R'] as const).flatMap((s) => {
      const k = s === 'L' ? 1 : -1;
      const { root, tip } = EARS[breed.ear];
      return [[`ear${s}`, 'head', on(k * root[0], root[1], root[2])], [`tip${s}`, `ear${s}`, on(k * (root[0] + tip[0]), root[1] + tip[1], root[2] + tip[2])]] as [Bone, Bone, Vec3][];
    }),
    ['scarf', 'neck', [0, lerp(neckAt[1], headAt[1], 0.4) - breed.chest * 0.34, lerp(neckAt[2], headAt[2], 0.4) + breed.chest * 0.42]],
    ['tail1', 'body', tail], ['tail2', 'tail1', [0, tail[1] + t, tail[2]]], ['tail3', 'tail2', [0, tail[1] + t * 2, tail[2]]],
  ];
  for (const leg of LEGS) {
    const { at: [x, y, z], upper, lower, foot } = limbs[leg];
    plan.push([`up${leg}`, leg[0] === 'F' ? 'chest' : 'body', [x, y, z]], [`low${leg}`, `up${leg}`, [x, y - upper, z]], [`paw${leg}`, `low${leg}`, [x, y - upper - lower, z]], [`toe${leg}`, `paw${leg}`, [x, y - upper - lower - foot + breed.leg * 0.85, z]]);
  }
  return { breed, plan, limbs };
}

const EYE: Vec3 = [0.0375, 0.052, 0.077];

/** Orejas en medidas de la cabeza: arranque, doblez, recorrido y anchura a lo largo. */
const EARS: Record<Breed['ear'], { root: Vec3; tip: Vec3; path: readonly Vec3[]; wide: Keys; out: (v: number) => Vec3 }> = {
  // Media oreja levantada y la punta caída hacia delante.
  media: {
    root: [0.05, 0.082, -0.012], tip: [0.022, 0.05, 0.004],
    path: [[-0.008, -0.022, 0], [0.008, 0.012, -0.004], [0.018, 0.042, -0.002], [0.026, 0.056, 0.012], [0.03, 0.044, 0.032], [0.03, 0.018, 0.046]],
    wide: [[0, 0.05], [0.3, 0.062], [0.55, 0.055], [0.8, 0.034], [1, 0.003]],
    out: (v) => [0.75 - v * 0.2, 0.15 + smooth(0.4, 0.7, v) * 0.9, -0.62 + smooth(0.35, 0.85, v) * 1.5],
  },
  larga: {
    root: [0.056, 0.07, -0.014], tip: [0.034, -0.05, 0.004],
    path: [[-0.014, 0.008, 0], [0.01, 0.008, 0.001], [0.026, -0.014, 0.003], [0.033, -0.056, 0.006], [0.031, -0.1, 0.011], [0.027, -0.134, 0.014]],
    wide: [[0, 0.036], [0.3, 0.056], [0.62, 0.07], [0.86, 0.054], [1, 0.006]],
    out: (v) => [1, 0.6 - v * 0.7, 0.1],
  },
  caida: {
    root: [0.062, 0.076, -0.018], tip: [0.024, -0.03, 0.006],
    path: [[-0.014, 0.004, 0], [0.008, 0.01, 0.002], [0.021, -0.006, 0.006], [0.026, -0.036, 0.013], [0.023, -0.066, 0.02], [0.018, -0.088, 0.024]],
    wide: [[0, 0.044], [0.3, 0.06], [0.6, 0.056], [0.85, 0.036], [1, 0.004]],
    out: (v) => [1, 0.8 - v * 0.8, 0.25],
  },
};

const soft = (c: THREE.ColorRepresentation, k: number) => blend(c, k < 0 ? '#1c2230' : '#fff6e6', Math.abs(k));

/** El cuerpo del perro o, con `scarf`, solo su pañuelo, que cambia de color sin rehacer lo demás. */
export function dogGeometry(look: Look, { breed, plan, limbs }: Build, scarf = false): THREE.BufferGeometry {
  const b = new Body<Bone>(plan.map(([name]) => name));
  const at = Object.fromEntries(plan.map(([name, , p]) => [name, p])) as Record<Bone, Vec3>;
  const { high, long, chest, belly, wide, leg: w, head: h, muzzle: m, shag } = breed;
  const [base, spots] = COATS[look.coat]!;
  // Unos llevan manchas sobre claro; otros, el fuego en patas, morro y cejas.
  const tan = look.coat === 1 || look.coat === 2 || look.coat === 4;
  const c = at.head;
  const n = at.neck;
  const put = (x: number, y: number, z: number): Vec3 => [c[0] + x * h, c[1] + y * h, c[2] + z * h];
  const cy = high - chest * 0.08;
  const snout = 0.074 + 0.082 * m;

  const mix = (a: Vec3, q: Vec3, t: number): Vec3 => [lerp(a[0], q[0], t), lerp(a[1], q[1], t), lerp(a[2], q[2], t)];

  /* ---------- Pelaje ---------- */
  const rag = (p: THREE.Vector3, f: number, seed: number) => noise(p.x * f + seed, p.y * f * 0.8 + p.z * f) + 0.5 * noise(p.x * f * 2.7 + p.z * f * 2.1, p.y * f * 2.7 + seed);
  const inside = (p: THREE.Vector3, at0: Vec3, r: Vec3, seed: number, ragged = 0.16) =>
    1 - Math.hypot((p.x - at0[0]) / r[0], (p.y - at0[1]) / r[1], (p.z - at0[2]) / r[2]) + rag(p, 1.7 / Math.max(...r), seed) * ragged;
  const scale = high / 0.35;
  const cover = (v: number, edge = 0.05) => smooth(-edge, edge, v);
  const saddle = [
    { at: [chest * 0.35, cy + chest * 0.7, -long * 0.35] as Vec3, r: [chest * 1.15, chest * 1.15, long * 0.62 + chest * 0.35] as Vec3, seed: 3 },
    { at: [-chest * 0.2, cy + chest * 0.7, -long - chest * 0.5] as Vec3, r: [chest * 0.8, chest * 0.9, chest * 0.8] as Vec3, seed: 9 },
  ];
  const coat = (p: THREE.Vector3, normal: THREE.Vector3): number => {
    const [hx, hy, hz] = [(p.x - c[0]) / h, (p.y - c[1]) / h, (p.z - c[2]) / h];
    // Cuánto es cabeza y cuánto es hocico.
    const skull = smooth(-0.09, -0.03, hy) * smooth(-0.1, -0.05, hz);
    let col: THREE.ColorRepresentation = base;
    if (tan) {
      const low = Math.max(
        // Patas de codo abajo, por dentro más arriba.
        smooth(high * 0.47, high * 0.37, p.y + rag(p, 18 / scale, 4) * high * 0.05 + (Math.abs(p.x) > wide * 0.9 ? 0 : -high * 0.05)),
        // Dos manchas en el pecho.
        cover(inside(p, [Math.sign(p.x || 1) * chest * 0.36, cy + chest * 0.02, long + chest * 0.95], [chest * 0.36, chest * 0.42, chest * 0.5], 7)) * (1 - skull),
        // Bajo la cola y barriga.
        smooth(cy - belly * 0.55, cy - belly * 0.95, p.y + rag(p, 14 / scale, 2) * 0.01) * (1 - skull),
        cover(inside(p, [0, cy + chest * 0.1, -long - chest * 0.95], [chest * 0.42, chest * 0.6, chest * 0.4], 5)),
      );
      const mask = skull * Math.max(
        smooth(0.03, 0.055, hz + rag(p, 26 / h, 6) * 0.007 - Math.max(0, hy) * 0.35 + (Math.abs(hx) - 0.03) * 0.25) * smooth(0.034, 0.02, hy + rag(p, 30 / h, 3) * 0.004),
        cover(inside(p, put(Math.sign(p.x || 1) * 0.03, 0.079, 0.07), [0.0135 * h, 0.0095 * h, 0.02 * h], 8, 0.1), 0.2),
        smooth(-0.004, -0.024, hy) * smooth(-0.05, 0, hz),
      );
      col = blend(col, spots, Math.max(low * (1 - skull), mask));
    } else {
      let patch = 0;
      for (const { at: a, r, seed } of saddle) patch = Math.max(patch, cover(inside(p, a, r, seed)) * (1 - skull));
      // Antifaz con lucero blanco entre los ojos.
      const blaze = 0.013 + 0.012 * smooth(0.05, 0.1, hz) + rag(p, 24 / h, 5) * 0.004;
      const maskIt = skull * smooth(0.082, 0.066, hz + rag(p, 20 / h, 1) * 0.008) * smooth(blaze, blaze + 0.006, Math.abs(hx) * 1.05) * smooth(-0.036, -0.018, hy + rag(p, 20 / h, 7) * 0.006);
      patch = Math.max(patch, maskIt);
      col = blend(col, spots, patch);
      // Motas.
      const fleck = smooth(0.52, 0.66, noise(p.x * 74 / scale + 5, p.y * 74 / scale + p.z * 61 / scale));
      col = blend(col, spots, fleck * 0.45 * Math.max(skull * smooth(0.08, 0.1, hz), smooth(high * 0.5, high * 0.4, p.y) * (1 - skull)));
    }
    // El lomo más hondo de color, la barriga y los dedos más claros.
    col = blend(col, '#1c2230', 0.08 * smooth(0.3, 0.95, normal.y) * (1 - skull) + 0.06 * noise(p.x * 30 / scale, p.z * 30 / scale + p.y * 12));
    return blend(col, '#fff6e6', 0.12 * smooth(-0.2, -0.95, normal.y) + 0.1 * smooth(high * 0.12, high * 0.02, p.y));
  };

  /* ---------- Cuerpo ---------- */
  const clay = new Clay<Bone>(chest * 0.34);
  // Costillar hondo delante, lomo recto y cintura recogida.
  clay.ball('chest', [0, cy - chest * 0.06, long * 0.62], [chest * 0.82, chest * 1.02, chest * 1.2])
    .limb('chest', [0, cy, long * 0.55], [0, cy + chest * 0.03, 0], chest * 0.86, chest * 0.85, chest * 0.1)
    .limb('body', [0, cy + chest * 0.03, 0], [0, cy + chest * 0.14, -long * 0.95], chest * 0.85, belly * 0.86, chest * 0.06)
    .ball('body', [0, cy + chest * 0.12, -long - chest * 0.12], [belly * 0.98, belly * 1.0, belly * 1.12], { melt: chest * 0.2 })
    .ball('chest', [0, cy - chest * 0.02, long + chest * 0.62], [chest * 0.5, chest * 0.56, chest * 0.42]);
  // Cuello, algo curvo.
  const bend: Vec3 = [0, lerp(n[1], c[1], 0.52) + chest * 0.05, lerp(n[2], c[2], 0.42)];
  clay.limb('chest', [0, cy + chest * 0.3, long + chest * 0.12], [0, n[1], n[2]], chest * 0.68, lerp(chest * 0.62, breed.nape * h * 1.08, 0.45))
    .limb('neck', [0, n[1], n[2]], bend, lerp(chest * 0.62, breed.nape * h * 1.08, 0.45), breed.nape * h * 1.06, chest * 0.2)
    .limb('neck', bend, put(0, 0.012, -0.022), breed.nape * h * 1.06, breed.nape * h * 0.98, chest * 0.2);
  // Cabeza: cráneo, frente, mofletes y hocico.
  const near = 0.024 * h;
  clay.ball('head', put(0, 0.034, 0), [0.073 * h, 0.066 * h, 0.08 * h], { melt: near * 1.4 })
    .limb('head', put(0, 0.012, 0.045), put(0, 0.011, snout - 0.016), 0.041 * h, 0.0235 * h, near)
    .limb('head', put(0, 0.044, 0.05), put(0, 0.024, snout - 0.018), 0.02 * h, 0.013 * h, near * 0.7);
  for (const s of [-1, 1]) {
    clay.ball('head', put(s * 0.036, 0.014, 0.028), [0.036 * h, 0.036 * h, 0.04 * h], { melt: near })
      .ball('head', put(s * 0.03, 0.069, 0.056), [0.021 * h, 0.014 * h, 0.022 * h], { melt: near * 0.8 })
      .ball('head', put(s * 0.0165, 0.0015, snout - 0.028 * m), [0.0165 * h, 0.0185 * h * (breed.ear === 'caida' ? 1.35 : 1), 0.03 * h * m], { melt: near * 0.5 })
      .ball('head', put(s * EYE[0] * 1.06, EYE[1], EYE[2] + 0.012), [0.016 * h, 0.0135 * h, 0.012 * h], { melt: near * 0.45, carve: true });
  }
  // Cola.
  const t0 = at.tail1;
  const thick = shag > 0.5 ? w * 1.35 : w * 0.74;
  clay.limb('tail1', [0, t0[1] - 0.012 * scale, t0[2] + 0.01 * scale], at.tail2, thick * 1.12, thick, w * 0.7)
    .limb('tail2', at.tail2, at.tail3, thick, thick * 0.86, w * 0.5)
    .limb('tail3', at.tail3, [0, t0[1] + breed.tail, t0[2]], thick * 0.86, thick * (shag > 0.5 ? 0.3 : 0.24), w * 0.5);
  // Patas con sus músculos, y pies con dedos.
  for (const name of LEGS) {
    const { at: [x, y, z], upper, lower, foot } = limbs[name];
    const [up, low, paw, toe] = [`up${name}`, `low${name}`, `paw${name}`, `toe${name}`] as [Bone, Bone, Bone, Bone];
    const hind = name[0] === 'H';
    const [knee, heel, floor] = [y - upper, y - upper - lower, y - upper - lower - foot];
    if (hind) {
      clay.ball(up, [x * 0.96, y - upper * 0.3, z - w * 0.1], [w * 1.75, upper * 0.72, w * 2.75], { melt: w * 1.3 })
        .limb(up, [x, y - upper * 0.5, z + w * 0.15], [x, knee, z], w * 1.7, w * 1.18, w)
        .limb(low, [x, knee, z], [x, knee - lower * 0.55, z - w * 0.12], w * 1.2, w * 0.94, w * 0.7)
        .limb(low, [x, knee - lower * 0.5, z - w * 0.16], [x, heel, z - w * 0.05], w * 0.9, w * 0.72, w * 0.5)
        .ball(paw, [x, heel + w * 0.1, z - w * 0.28], [w * 0.55, w * 0.7, w * 0.6], { melt: w * 0.5 })
        .limb(paw, [x, heel, z], [x, floor + w * 0.95, z], w * 0.7, w * 0.74, w * 0.5);
    } else {
      clay.ball(up, [x * 1.02, y + chest * 0.2, z + chest * 0.16], [w * 1.2, chest * 0.62, w * 2.3], { melt: w * 1.4 })
        .limb(up, [x, y, z], [x, knee, z], w * 1.55, w * 1.08, w * 1.1)
        .ball(low, [x, knee + w * 0.2, z - w * 0.5], [w * 0.62, w * 0.8, w * 0.7], { melt: w * 0.6 })
        .limb(low, [x, knee, z], [x, heel, z], w * 1.05, w * 0.76, w * 0.6)
        .limb(paw, [x, heel, z], [x, floor + w * 0.9, z + w * 0.25], w * 0.8, w * 0.76, w * 0.5);
    }
    const fz = z + (hind ? w * 0.45 : w * 0.7);
    clay.ball(toe, [x, floor + w * 0.62, fz], [w * 0.98, w * 0.62, w * 1.15], { melt: w * 0.45 });
    for (const [dx, dz] of [[-0.68, 0.72], [-0.24, 1.08], [0.24, 1.08], [0.68, 0.72]] as const) clay.ball(toe, [x + dx * w, floor + w * 0.46, fz + dz * w], [w * 0.3, w * 0.44, w * 0.48], { melt: w * 0.12 });
  }
  // El pelo largo hace greñas: en el cuello, el vientre, los calzones y la cola.
  if (shag > 0.5) {
    clay.rough = (x, y, z) => {
      const ruff = smooth(0.16, 0.02, Math.abs((z - n[2]) * 0.7 + (n[1] - y) * 0.3 - 0.02)) * smooth(cy - chest * 0.6, cy + chest * 0.2, y) * smooth(c[1] + 0.02, c[1] - 0.06, y);
      const plume = smooth(t0[1] + 0.02, t0[1] + 0.12, y) * smooth(-long, -long - chest * 0.6, z);
      const breech = smooth(-long + 0.02, -long - w * 1.6, z) * smooth(high * 0.28, high * 0.45, y) * (1 - plume);
      const fringe = smooth(cy - chest * 0.55, cy - chest * 0.95, y) * smooth(high * 0.3, high * 0.42, y);
      const k = Math.max(ruff, plume * 1.1, breech, fringe * 0.8);
      return k < 0.02 ? 0 : k * (0.012 + 0.017 * noise(x * 26 + z * 14, y * 9 + z * 5));
    };
  }
  /* ---------- Pañuelo, a juego con la ropa de quien lo pasea ---------- */
  if (scarf) {
    const kerchief = CLOTHS[look.hatColor]!;
    const hem = blend(kerchief, '#f3ead4', 0.55);
    const mid = mix(n, c, 0.4);
    const slope = Math.atan2(c[2] - n[2], c[1] - n[1]) * 0.85;
    const [ay, az] = [Math.cos(slope), Math.sin(slope)];
    const ringR = lerp(chest * 0.62, breed.nape * h * 1.08, 0.72) * (shag > 0.5 ? 1.2 : 1.1);
    const drape = (a: number, down: number, lift: number): Vec3 => {
      const r = ringR * 0.8 + down * 0.2;
      const [sx, f] = [Math.sin(a) * r, Math.cos(a) * r];
      // Se apoya en el pelo: ni lo atraviesa ni flota.
      return clay.settle([mid[0] + sx, mid[1] - az * f - ay * down, mid[2] + ay * f - az * down * 0.55], ringR * 0.09 + lift, true);
    };
    // Al cuello, se mueve como la piel que tiene debajo; el pico cuelga suelto.
    const hold = clay.grip(w * 0.36);
    const pin = plan.find(([name]) => name === 'scarf')![2];
    const cling = (p: THREE.Vector3): Grip<Bone> => {
      const loose = smooth(-0.12, 0.4, (pin[1] - p.y) / ringR) * smooth(-0.9, -0.2, (p.z - pin[2]) / ringR);
      return [['scarf', loose], ...(hold(under.set(...clay.settle([p.x, p.y, p.z]))) as [Bone, number][]).map(([bone, k]) => [bone, k * (1 - loose)] as const)];
    };
    b.of('tela');
    const reach = (a: number) => ringR * (0.2 + 1.35 * Math.max(0, 1 - Math.abs(a) / 1.3));
    b.add(grid(40, 10, (u, v) => {
      const a = (u - 0.5) * TAU;
      return drape(a, lerp(-0.14 * ringR, reach(a), v), 0.035 * ringR * (1 + Math.sin(a * 7 + v * 3)) * (1 - v) + 0.06 * ringR * Math.sin(Math.min(1, v * 3) * Math.PI));
    }, (u, v) => { const a = (u - 0.5) * TAU; return blend(v > 0.86 && Math.abs(a) < 1.25 ? hem : kerchief, '#1c2230', 0.12 * (0.5 + 0.5 * Math.sin(a * 7 + v * 3)) * (1 - v)); }, { loop: true, flip: true }), '#ffffff', cling);
    const knot = drape(Math.PI, 0.02 * ringR, 0.08 * ringR);
    b.ball(ringR * 0.2, kerchief, 'neck', { at: knot, scale: [1.25, 0.95, 0.9] }, 10);
    for (const s of [-1, 1]) b.add(lock([knot, [knot[0] + s * ringR * 0.36, knot[1] + ringR * 0.16, knot[2] - ringR * 0.16], [knot[0] + s * ringR * 0.62, knot[1] - ringR * 0.04, knot[2] - ringR * 0.22]], () => [0, 1, -0.4], ringR * 0.36, ringR * 0.06, 0.4), kerchief, 'neck', { top: hem });
    return b.build();
  }

  const skin = clay.skin(breed.cell, coat);
  b.of('pelaje').add(skin, '#ffffff', clay.grip(w * 0.36) as (p: THREE.Vector3) => Grip<Bone>);

  /* ---------- Mandíbula, lengua, trufa y ojos ---------- */
  const chin = new Clay<Bone>(0.012 * h).limb('jaw', put(0, -0.013, 0.035), put(0, -0.0145, snout - 0.034), 0.0215 * h, 0.0105 * h);
  b.add(chin.skin(breed.cell * 0.72, (p) => blend(coat(p, new THREE.Vector3(0, -0.6, 0)), '#fff6e6', tan ? 0 : 0.1)), '#ffffff', 'jaw');
  b.of('liso');
  b.ball(1, '#4a1f22', 'head', { at: put(0, -0.0105, 0.062 + 0.03 * m), scale: [0.021 * h, 0.0085 * h, 0.036 * h * m] }, 12);
  // La lengua cuelga por delante cuando abre la boca.
  b.add(grid(8, 9, (u, v) => {
    const a = (u - 0.5) * 2;
    const wideAt = 0.0145 * (1 - Math.max(0, v - 0.55) ** 2 * 3.2) * Math.sqrt(1 - Math.max(0, v - 0.86) * 4);
    return put(a * wideAt, -0.0115 + 0.0035 * (1 - a * a) - 0.0022 * (1 - Math.abs(a)) ** 6 - v ** 4 * 0.012, 0.045 + 0.03 * m + v * 0.05);
  }), '#d9756c', (p) => { const t = smooth(0.02, 0.05, (p.z - at.tongue[2]) / h + 0.02); return [['jaw', 1 - t], ['tongue', t]]; });
  const nose: Vec3 = put(0, 0.0205, snout);
  b.ball(1, INKY, 'head', { at: nose, scale: [0.0185 * h, 0.0135 * h, 0.0125 * h], top: '#3a3b44' }, 14);
  for (const s of [-1, 1]) {
    b.ball(1, '#0f1014', 'head', { at: [nose[0] + s * 0.0088 * h, nose[1] - 0.0022 * h, nose[2] + 0.0092 * h], scale: [0.0042 * h, 0.0048 * h, 0.003 * h], rot: [0, s * 0.5, s * -0.5] }, 7);
    b.ball(1, '#e9f0ea', 'head', { at: [nose[0] + s * 0.006 * h, nose[1] + 0.0092 * h, nose[2] + 0.0072 * h], scale: [0.0034 * h, 0.0015 * h, 0.002 * h], rot: [-0.6, 0, 0], stuff: 'luz' }, 6);
  }
  b.cord([[0, nose[1] - 0.011 * h, nose[2] + 0.004 * h], put(0, 0.001, snout - 0.0015), put(0, -0.012, snout - 0.008)], 0.0018 * h, INKY, 'head', 1, {}, 5);
  for (const s of [-1, 1]) {
    const e = put(s * EYE[0], EYE[1], EYE[2]);
    b.ball(0.0136 * h, '#3d2618', 'eyes', { at: e, scale: [1, 1, 0.86] }, 12);
    b.ball(0.0098 * h, '#14141a', 'eyes', { at: [e[0] + s * 0.0018 * h, e[1], e[2] + 0.0054 * h], scale: [1, 1.08, 0.72] }, 10);
    b.ball(0.0034 * h, '#ffffff', 'eyes', { at: [e[0] + 0.0048 * h, e[1] + 0.0042 * h, e[2] + 0.0116 * h], stuff: 'luz' }, 7);
    // Párpado de arriba: le quita la cara de susto.
    b.add(new THREE.SphereGeometry(0.0152 * h, 14, 5, 0, TAU, 0, 1.12), coat(new THREE.Vector3(...put(s * (EYE[0] + 0.012), EYE[1] + 0.012, EYE[2] - 0.012)), new THREE.Vector3(0, 0, 1)), 'head', { at: [e[0], e[1] + 0.0004 * h, e[2] + 0.0006 * h], rot: [0.34, 0, s * -0.3], stuff: 'pelaje' });
    b.ring(0.0128 * h, 0.0026 * h, INKY, 'eyes', { at: [e[0] + s * 0.0014 * h, e[1], e[2] + 0.0042 * h], rot: [-0.12, s * 0.36, 0], scale: [1.04, 0.94, 1] });
    // Bigotes, en tres puntos.
    for (let i = 0; i < 3; i++) b.ball(0.0014 * h, '#4a3b36', 'head', { at: put(s * (0.029 - i * 0.002), 0.002 - (i % 2) * 0.007, snout - 0.032 * m + i * 0.008) }, 5);
  }

  /* ---------- Orejas ---------- */
  b.of('pelaje');
  const { root, path, wide: earWide, out, tip } = EARS[breed.ear];
  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    const o = put(s * root[0], root[1], root[2]);
    const curve = new THREE.CatmullRomCurve3(path.map(([x, y, z]) => new THREE.Vector3(o[0] + s * x * h, o[1] + y * h, o[2] + z * h)));
    const [p, d, q, across] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    const tint = tan ? soft(base, look.coat === 2 ? -0.22 : -0.1) : spots;
    const pink = blend(tint, '#e7a594', 0.62);
    const ear = grid(18, 12, (u, v) => {
      const a = (u - 0.5) * TAU;
      curve.getPoint(v, p);
      curve.getTangent(v, d);
      const [ox, oy, oz] = out(v);
      q.set(ox * s, oy, oz);
      q.addScaledVector(d, -q.dot(d)).normalize();
      across.crossVectors(d, q);
      const half = (track(earWide, v) * h) / 2;
      // Por fuera abombada y por dentro cóncava, con el canto fino.
      const x = Math.sin(a) * half;
      const y = Math.cos(a) > 0 ? (0.0075 * Math.cos(a) + 0.005 * (Math.cos(a * 1) ** 2)) * h : (0.0045 * Math.cos(a) ** 2 - 0.0012) * h;
      return [p.x + across.x * x + q.x * y, p.y + across.y * x + q.y * y, p.z + across.z * x + q.z * y];
    }, (u, v) => (Math.abs(u - 0.5) > 0.27 ? blend(pink, tint, smooth(0.32, 0.27, Math.abs(u - 0.5))) : blend(tint, '#1c2230', 0.16 * smooth(0.5, 1, v))), { loop: true });
    b.add(ear, '#ffffff', (r) => { const t = smooth(0.12, 0.62, clamp(((r.x - o[0]) * s * tip[0] + (r.y - o[1]) * tip[1] + (r.z - o[2]) * tip[2]) / ((tip[0] ** 2 + tip[1] ** 2 + tip[2] ** 2) * h), 0, 1)); return [[`ear${side}`, 1 - t], [`tip${side}`, t]]; });
  }

  // Uñas.
  b.of('liso');
  for (const name of LEGS) {
    const { at: [x, y, z], upper, lower, foot } = limbs[name];
    const floor = y - upper - lower - foot;
    const fz = z + (name[0] === 'H' ? w * 0.45 : w * 0.7);
    for (const [dx, dz] of [[-0.68, 0.72], [-0.24, 1.08], [0.24, 1.08], [0.68, 0.72]] as const) b.add(new THREE.ConeGeometry(w * 0.12, w * 0.42, 5), '#4a423e', `toe${name}`, { at: [x + dx * w, floor + w * 0.22, fz + (dz + 0.5) * w], rot: [Math.PI / 2 + 0.55, 0, 0] });
  }
  b.seal(56, 0.72);

  return b.build();
}

const under = new THREE.Vector3();
