/** El cuerpo del senderista, vestido según su aspecto. Mide 1,78 m y mira hacia +z. */
import * as THREE from 'three';
import { CLOTHS, HAIRS, SKINS } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import { Body } from './body.ts';
import type { Grip, Ring } from './body.ts';
import { Sculpt } from './geo.ts';
import type { Vec3 } from './geo.ts';
import { clamp, smooth, TAU, track } from './math.ts';

const smoother = (t: number) => t * t * (3 - 2 * t);

export const THIGH = 0.42;
export const SHIN = 0.39;
export const ANKLE = 0.095;
export const HIP_X = 0.092;
export const HIP_Y = THIGH + SHIN + ANKLE;
export const UPPER_ARM = 0.27;
export const FOREARM = 0.245;
const SHOULDER_X = 0.196;
const SHOULDER_Y = 1.385;
const ELBOW_Y = SHOULDER_Y - UPPER_ARM;
const WRIST_Y = ELBOW_Y - FOREARM;
const KNEE_Y = HIP_Y - THIGH;
const HEAD_Y = 1.475;

export type Joint =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head' | 'eyes' | 'tail' | 'braidL' | 'braidR'
  | 'armL' | 'foreL' | 'handL' | 'armR' | 'foreR' | 'handR'
  | 'thighL' | 'shinL' | 'footL' | 'toeL' | 'thighR' | 'shinR' | 'footR' | 'toeR';

export const HIKER_RIG: readonly (readonly [Joint, Joint | null, Vec3])[] = [
  ['hips', null, [0, HIP_Y + 0.03, 0]],
  ['spine', 'hips', [0, 1.05, 0]],
  ['chest', 'spine', [0, 1.21, 0]],
  ['neck', 'chest', [0, 1.425, 0]],
  ['head', 'neck', [0, HEAD_Y, 0.008]],
  ['eyes', 'head', [0, 1.632, 0.1]],
  ['tail', 'head', [0, 1.68, -0.14]],
  ['braidL', 'head', [0.1, 1.55, -0.02]],
  ['braidR', 'head', [-0.1, 1.55, -0.02]],
  ...([['L', 1], ['R', -1]] as const).flatMap(([s, k]) => [
    [`arm${s}`, 'chest', [k * SHOULDER_X, SHOULDER_Y, 0]],
    [`fore${s}`, `arm${s}`, [k * SHOULDER_X, ELBOW_Y, 0]],
    [`hand${s}`, `fore${s}`, [k * SHOULDER_X, WRIST_Y, 0]],
    [`thigh${s}`, 'hips', [k * HIP_X, HIP_Y, 0]],
    [`shin${s}`, `thigh${s}`, [k * HIP_X, KNEE_Y, 0]],
    [`foot${s}`, `shin${s}`, [k * HIP_X, ANKLE, 0]],
    [`toe${s}`, `foot${s}`, [k * HIP_X, 0.03, 0.115]],
  ] as [Joint, Joint, Vec3][]),
];
const JOINTS = HIKER_RIG.map(([name]) => name);

const INKY = '#1d2f38';
/** Más oscuro tira a azul noche; más claro conserva su propio tono. */
const shade = (paint: string, k: number) => {
  const c = new THREE.Color(paint);
  return `#${(k < 0 ? c.lerp(new THREE.Color('#1c2230'), -k) : c.offsetHSL(0.008, 0, k * 0.42)).getHexString()}`;
};

/** Reparto gradual entre dos huesos según la altura. */
const between = (y: number, middle: number, width: number, below: Joint, above: Joint): Grip<Joint> => {
  const t = smooth(middle - width, middle + width, y);
  return [[below, 1 - t], [above, t]];
};

export interface HikerGeometry {
  body: THREE.BufferGeometry;
  pack: THREE.BufferGeometry | null;
  /** Correas: solo se ven con la mochila puesta. */
  straps: THREE.BufferGeometry | null;
  stick: THREE.BufferGeometry | null;
}

export function hikerGeometry(look: Look): HikerGeometry {
  const b = new Body<Joint>(JOINTS);
  const skin = SKINS[look.skin]!;
  const hair = HAIRS[look.hairColor]!;
  const top = CLOTHS[look.topColor]!;
  const legs = CLOTHS[look.legsColor]!;
  const boots = CLOTHS[look.bootsColor]!;
  const girth = { menuda: 0.9, media: 1, grande: 1.17 }[look.build];

  torso(b, look, top, girth, skin);
  for (const [side, k] of [['L', 1], ['R', -1]] as const) {
    arm(b, look, side, k, top, skin, girth);
    leg(b, look, side, k, legs, boots, skin, girth);
  }
  head(b, look, skin, hair);
  hairdo(b, look, hair);
  if (look.beard !== 'no') beard(b, look, hair);
  if (look.glasses !== 'no') glasses(b, look);
  if (look.hat !== 'no') hat(b, look, CLOTHS[look.hatColor]!);

  const packColor = CLOTHS[look.packColor]!;
  return {
    body: b.build(),
    pack: look.pack === 'no' ? null : pack(look, packColor),
    straps: look.pack === 'no' ? null : straps(packColor, girth),
    stick: look.sticks === 'no' ? null : stick(look),
  };
}

/* ------------------------------------------------------------------ */
/* Tronco                                                               */
/* ------------------------------------------------------------------ */

function torso(b: Body<Joint>, look: Look, paint: string, g: number, skin: string): void {
  const dark = shade(paint, -0.3);
  const light = shade(paint, 0.42);
  const { top } = look;
  const long = top === 'cortavientos' ? 0.845 : top === 'cuadros' ? 0.855 : 0.875;
  const belly = (y: number) => 1 + (g - 1) * (1 + smooth(1.35, 1, y) * 0.5);
  const grip = (y: number): Grip<Joint> => (y < 1.06 ? between(y, 1.0, 0.09, 'hips', 'spine') : between(y, 1.17, 0.08, 'spine', 'chest'));
  const ring = (at: number, rx: number, rz: number, z: number, color: string, square = 2.35): Ring<Joint> => ({
    at, r: [rx * belly(at), rz * belly(at)], off: [0, z], paint: color, square, grip: grip(at),
  });

  const main = top === 'cortavientos' || top === 'forro' ? [paint, light] as const : [paint, paint] as const;
  const [low, high] = top === 'cortavientos' ? [paint, dark] : top === 'forro' ? [paint, light] : main;
  const rings: Ring<Joint>[] = [
    ring(long, 0.17, 0.12, 0, dark),
    ring(long + 0.01, 0.205, 0.147, 0, dark),
    ring(long + 0.035, 0.205, 0.147, 0, low),
    ring(0.97, 0.187, 0.134, 0, low),
    ring(1.06, 0.16, 0.114, 0.002, low),
    ring(1.16, 0.163, 0.114, 0.006, low),
    ring(1.215, 0.172, 0.119, 0.008, high),
    ring(1.29, 0.184, 0.12, 0.006, high),
    ring(1.36, 0.182, 0.108, 0, high),
    ring(1.41, 0.147, 0.09, -0.004, high),
    ring(1.445, 0.082, 0.072, -0.002, high, 2),
  ];
  if (top === 'cuadros') {
    const line = shade(paint, -0.5);
    const cross = shade(paint, -0.24);
    const pale = shade(paint, 0.5);
    b.loft(rings, {
      sides: 48,
      detail: 4,
      weave: (k, r) => {
        const a = k % 8 < 3;
        const c = r % 8 < 3;
        if (k % 8 === 5 || r % 8 === 5) return pale;
        return a && c ? line : a || c ? cross : null;
      },
    });
  } else if (top === 'chaleco') {
    // Acolchado: gajos horizontales que se marcan en la silueta.
    b.loft(rings.slice(2).flatMap((r, i, all) => {
      const next = all[i + 1];
      if (!next) return [r];
      const n = Math.max(1, Math.round((next.at - r.at) / 0.036));
      return Array.from({ length: n * 2 }, (_, k) => {
        const t = k / (n * 2);
        const mix = (p: readonly [number, number], q: readonly [number, number]) => p.map((v, j) => v + (q[j]! - v) * t);
        const [rx, rz] = mix(r.r as [number, number], next.r as [number, number]);
        const at = r.at + (next.at - r.at) * t;
        const puff = k % 2 ? 0.014 : 0;
        return { ...r, at, r: [rx! + puff, rz! + puff] as const, off: [0, mix(r.off!, next.off!)[1]!] as const, paint: k % 2 ? paint : shade(paint, -0.08), grip: grip(at) };
      });
    }), { sides: 24, detail: 1 });
  } else {
    b.loft(rings, { sides: 24, detail: 3 });
  }

  const chest = 'chest';
  /** Hasta dónde llega la tela por delante, a una altura dada. */
  const front = (y: number, z = 0): number => {
    const depth = (r: Ring<Joint>) => (r.r as readonly [number, number])[1] + (r.off?.[1] ?? 0);
    const i = Math.max(1, rings.findIndex((r) => r.at >= y));
    const [a, c] = [rings[i - 1]!, rings[i]!];
    const t = clamp((y - a.at) / (c.at - a.at), 0, 1);
    return depth(a) + (depth(c) - depth(a)) * t + (top === 'chaleco' ? 0.012 : 0) + z;
  };
  const zip = (from: number, to: number, color: string, wide = 0.006) =>
    b.cord(Array.from({ length: 13 }, (_, i) => i / 12).map((t) => { const y = from + (to - from) * t; return [0, y, front(y, 0.002)] as Vec3; }), wide, color, (p) => grip(p.y), 0.5);

  if (top === 'camiseta') {
    b.ring(0.074, 0.013, dark, chest, { at: [0, 1.425, 0.004], rot: [Math.PI / 2 + 0.22, 0, 0] });
    // Un tomate en el pecho, naturalmente.
    b.ball(0.04, '#c8472f', chest, { at: [0, 1.255, 0.123 * belly(1.25)], scale: [1, 0.9, 0.16] }, 16);
    for (const a of [-0.9, 0, 0.9]) b.ball(0.014, '#3f6b4a', chest, { at: [Math.sin(a) * 0.016, 1.255 + 0.034 + Math.cos(a) * 0.004, 0.128 * belly(1.25)], scale: [0.55, 1, 0.3], rot: [0, 0, -a * 1.2] }, 8);
    return;
  }
  // Cuello de la prenda.
  const collar = (r: number, h: number, color: string, inner = shade(color, -0.35)) => b.loft([
    { at: 1.405, r: [r + 0.016, r + 0.004], paint: color, grip: chest },
    { at: 1.405 + h * 0.55, r: [r + 0.004, r], paint: color, grip: chest },
    { at: 1.405 + h, r: [r - 0.002, r - 0.004], off: [0, 0.004], paint: color, grip: chest },
    { at: 1.4 + h, r: [r - 0.013, r - 0.014], off: [0, 0.004], paint: inner, grip: chest },
    { at: 1.4, r: [r - 0.018, r - 0.018], paint: inner, grip: chest },
  ], { sides: 20, detail: 2 });

  if (top === 'cortavientos') {
    collar(0.092, 0.07, dark);
    zip(long + 0.014, 1.44, shade(paint, 0.55));
    // La capucha, caída sobre la espalda.
    b.ball(0.12, dark, chest, { at: [0, 1.42, -0.085], scale: [1.12, 0.62, 0.72], rot: [0.5, 0, 0], top: paint }, 18);
    b.ring(0.1, 0.02, paint, chest, { at: [0, 1.452, -0.062], rot: [1.95, 0, 0], scale: [1.05, 0.72, 1] }, TAU);
    for (const k of [-1, 1]) b.add(new THREE.CapsuleGeometry(0.006, 0.085, 3, 6), dark, 'spine', { at: [k * 0.1 * g, 1.0, front(1, -0.012)], rot: [0, 0, k * 0.5] });
  } else if (top === 'forro') {
    collar(0.084, 0.075, light);
    zip(1.24, 1.475, dark);
    b.add(new THREE.BoxGeometry(0.075, 0.075, 0.012), dark, chest, { at: [0.085 * g, 1.27, 0.112 * belly(1.27)], rot: [-0.05, 0.42, 0] });
    b.add(new THREE.BoxGeometry(0.075, 0.018, 0.018), paint, chest, { at: [0.085 * g, 1.302, 0.112 * belly(1.27)], rot: [-0.05, 0.42, 0] });
  } else if (top === 'cuadros') {
    collar(0.08, 0.035, paint);
    for (const k of [-1, 1]) b.add(new THREE.ConeGeometry(0.05, 0.075, 3), shade(paint, -0.1), chest, { at: [k * 0.042, 1.415, 0.083], rot: [2.9, 0, k * 0.55], scale: [1, 1, 0.22] });
    for (const y of [1.36, 1.27, 1.18, 1.09, 1.0, 0.92]) b.ball(0.007, '#f3ead4', (y > 1.15 ? chest : 'spine'), { at: [0, y, front(y, 0.004)], scale: [1, 1, 0.5] }, 8);
    b.ball(0.055, skin, chest, { at: [0, 1.405, 0.056], scale: [0.7, 0.9, 0.6] }, 10);
  } else {
    collar(0.088, 0.062, paint);
    zip(long + 0.04, 1.44, shade(paint, 0.5));
  }
}

/* ------------------------------------------------------------------ */
/* Brazos y manos                                                       */
/* ------------------------------------------------------------------ */

function arm(b: Body<Joint>, look: Look, side: 'L' | 'R', k: 1 | -1, paint: string, skin: string, g: number): void {
  const arm = `arm${side}` as Joint;
  const fore = `fore${side}` as Joint;
  const hand = `hand${side}` as Joint;
  const w = 1 + (g - 1) * 0.8;
  const at: Vec3 = [k * SHOULDER_X, 0, 0];
  const grip = (y: number): Grip<Joint> => between(y, ELBOW_Y, 0.055, fore, arm);
  const { top } = look;
  const bare = top === 'camiseta';
  // El chaleco se lleva sobre una camiseta clara de manga larga.
  const cloth = top === 'chaleco' ? '#e8dcc0' : paint;
  const cuff = top === 'forro' ? shade(paint, 0.42) : shade(cloth, -0.3);
  const upper = top === 'cortavientos' ? shade(paint, -0.3) : top === 'forro' ? shade(paint, 0.42) : cloth;
  const sleeve = (y: number, r: number, color: string, z = 0): Ring<Joint> => ({ at: y, r: r * w, off: [0, z], paint: color, grip: grip(y) });

  if (bare) {
    b.loft([
      { at: 1.436, r: 0.004, off: [-k * 0.012, 0], paint, grip: [[arm, 0.7], ['chest', 0.3]] },
      { at: 1.426, r: 0.034 * w, off: [-k * 0.009, 0], grip: [[arm, 0.7], ['chest', 0.3]] },
      sleeve(1.395, 0.059, paint), sleeve(1.33, 0.066, paint), sleeve(1.235, 0.068, shade(paint, -0.3)), sleeve(1.22, 0.068, shade(paint, -0.45)), sleeve(1.225, 0.04, shade(paint, -0.45)),
    ], { at });
    b.loft([
      sleeve(1.3, 0.042, skin), sleeve(1.2, 0.045, skin), sleeve(ELBOW_Y, 0.037, skin, -0.004), sleeve(1.05, 0.041, skin), sleeve(0.95, 0.033, skin), sleeve(WRIST_Y - 0.01, 0.025, skin),
    ], { at, sides: 14 });
  } else {
    const plaid = top === 'cuadros';
    b.loft([
      { at: 1.436, r: 0.004, off: [-k * 0.012, 0], paint: upper, grip: [[arm, 0.65], ['chest', 0.35]] },
      { at: 1.426, r: 0.034 * w, off: [-k * 0.009, 0], grip: [[arm, 0.65], ['chest', 0.35]] },
      sleeve(1.395, 0.06, upper), sleeve(1.32, 0.066, upper), sleeve(1.24, 0.061, top === 'cortavientos' || top === 'forro' ? paint : cloth), sleeve(1.17, 0.056, cloth === paint ? paint : cloth),
      sleeve(ELBOW_Y, 0.054, cloth, -0.006), sleeve(1.06, 0.053, cloth), sleeve(0.96, 0.048, cloth), sleeve(0.912, 0.045, cuff), sleeve(0.873, 0.041, cuff), sleeve(0.868, 0.03, INKY), sleeve(0.89, 0.02, INKY),
    ], {
      at,
      sides: plaid ? 24 : 18,
      ...(plaid && { weave: (c: number, r: number) => (c % 8 < 3 && r % 8 < 3 ? shade(paint, -0.5) : c % 8 < 3 || r % 8 < 3 ? shade(paint, -0.24) : c % 8 === 5 || r % 8 === 5 ? shade(paint, 0.5) : null) }),
    });
    if (top === 'chaleco') b.ring(0.064, 0.012, paint, [[arm, 0.6], ['chest', 0.4]], { at: [k * (SHOULDER_X - 0.012), 1.375, 0], rot: [0, Math.PI / 2, 0], scale: [1, 1.12, 1] });
  }
  // Mano a medio cerrar, con el pulgar hacia delante.
  const [x, y] = [k * SHOULDER_X, WRIST_Y];
  b.loft([
    { at: y + 0.02, r: [0.024, 0.026], paint: skin, grip: hand },
    { at: y - 0.012, r: [0.024, 0.031] },
    { at: y - 0.045, r: [0.027, 0.039], off: [0, 0.004] },
    { at: y - 0.078, r: [0.028, 0.037], off: [-k * 0.004, 0.007] },
    { at: y - 0.105, r: [0.025, 0.03], off: [-k * 0.01, 0.012] },
    { at: y - 0.118, r: [0.002, 0.002], off: [-k * 0.013, 0.014] },
  ], { at: [x, 0, 0], sides: 12, detail: 2 });
  b.add(new THREE.CapsuleGeometry(0.0125, 0.038, 4, 8), skin, hand, { at: [x - k * 0.012, y - 0.05, 0.041], rot: [-0.45, 0, k * 0.35] });
}

/* ------------------------------------------------------------------ */
/* Piernas y botas                                                      */
/* ------------------------------------------------------------------ */

function leg(b: Body<Joint>, look: Look, side: 'L' | 'R', k: 1 | -1, paint: string, boots: string, skin: string, g: number): void {
  const thigh = `thigh${side}` as Joint;
  const shin = `shin${side}` as Joint;
  const foot = `foot${side}` as Joint;
  const toe = `toe${side}` as Joint;
  const w = 1 + (g - 1) * 0.75;
  // La cadera engorda o adelgaza tanto como la prenda que la tapa.
  const hip = 1 + (g - 1) * 1.5;
  const at: Vec3 = [k * HIP_X, 0, 0];
  const grip = (y: number): Grip<Joint> => (y > 0.72 ? between(y, 0.87, 0.07, thigh, 'hips') : between(y, KNEE_Y, 0.075, shin, thigh));
  const ring = (y: number, r: number, color: string, z = 0): Ring<Joint> => ({ at: y, r: [r * w, r * w * 1.04], off: [0, z], paint: color, grip: grip(y) });
  const dark = shade(paint, -0.32);
  const short = look.legs === 'corto';

  // La cadera se reparte entre los dos lados: cada pierna lleva su media pelvis.
  b.loft([
    { at: 1.0, r: 0.01, off: [-k * 0.05, 0], paint, grip: 'hips' }, { at: 0.985, r: [0.095 * hip, 0.095 * hip], off: [-k * 0.05, 0], grip: 'hips' },
    { at: 0.91, r: [0.1 * hip, 0.108 * hip], off: [-k * 0.022, -0.004], grip: 'hips' }, ring(0.84, 0.098, paint, -0.004),
    ...(short
      ? [ring(0.74, 0.092, paint), ring(0.62, 0.091, paint, 0.003), ring(0.545, 0.092, dark, 0.004), ring(0.525, 0.092, dark, 0.004), ring(0.53, 0.06, dark, 0.004)]
      : [ring(0.74, 0.088, paint), ring(0.62, 0.077, paint, 0.004),
        ...(look.legs === 'desmontable' ? [ring(0.578, 0.075, dark, 0.005), ring(0.566, 0.075, shade(paint, 0.2), 0.005)] : []),
        ring(KNEE_Y, 0.069, look.legs === 'desmontable' ? shade(paint, 0.2) : paint, 0.006), ring(0.4, 0.068, look.legs === 'desmontable' ? shade(paint, 0.2) : paint, -0.004), ring(0.29, 0.064, look.legs === 'desmontable' ? shade(paint, 0.2) : paint, -0.004),
        ring(0.2, 0.062, dark), ring(0.168, 0.063, dark), ring(0.172, 0.045, dark)]),
  ], { at, detail: 3 });
  if (!short) b.add(new THREE.BoxGeometry(0.012, 0.1, 0.085), dark, thigh, { at: [k * (HIP_X + 0.083 * w), 0.68, 0.002], rot: [0, 0, k * 0.07] });

  if (short) {
    b.loft([ring(0.6, 0.066, skin, 0.004), ring(0.53, 0.06, skin, 0.004), ring(KNEE_Y, 0.054, skin, 0.008), ring(0.42, 0.05, skin, 0), ring(0.345, 0.057, skin, -0.012), ring(0.27, 0.05, skin, -0.008), ring(0.2, 0.038, skin, -0.002)], { at, sides: 16 });
  }
  const sock = short ? 0.285 : 0.21;
  b.loft([
    ring(sock + 0.004, 0.035, '#efe6d2', -0.006), ring(sock, short ? 0.054 : 0.046, '#efe6d2', -0.007), ring(sock - 0.03, short ? 0.054 : 0.046, '#c04a32', -0.006),
    ring(sock - 0.045, 0.052, '#efe6d2', -0.005), ring(0.14, 0.043, '#efe6d2', 0),
  ], { at, sides: 16, detail: 1 });

  // Bota: caña, empeine, puntera y suela con dibujo.
  const mid = shade(boots, -0.2);
  const sole = '#2b2a2c';
  b.loft([
    { at: 0.04, r: [0.047, 0.056], off: [0, 0.002], paint: boots, grip: foot }, { at: 0.1, r: [0.047, 0.055], off: [0, 0.002] }, { at: 0.15, r: [0.05, 0.057], off: [0, -0.002] },
    { at: 0.176, r: [0.054, 0.061], off: [0, -0.004], paint: mid }, { at: 0.194, r: [0.053, 0.06], off: [0, -0.005], paint: mid }, { at: 0.186, r: [0.04, 0.045], off: [0, -0.004], paint: mid },
  ], { at, detail: 2 });
  const step = (z: number): Grip<Joint> => { const t = smooth(0.08, 0.15, z); return [[foot, 1 - t], [toe, t]]; };
  const part = (z: number, rx: number, ry: number, y: number, color: string, square = 2.4): Ring<Joint> => ({ at: z, r: [rx, ry], off: [0, y], paint: color, square, grip: step(z) });
  b.loft([
    part(-0.078, 0.004, 0.004, 0.055, boots), part(-0.07, 0.034, 0.035, 0.056, boots), part(-0.03, 0.047, 0.048, 0.062, boots), part(0.03, 0.047, 0.05, 0.068, boots), part(0.085, 0.049, 0.038, 0.055, boots),
    part(0.13, 0.051, 0.032, 0.047, mid), part(0.165, 0.045, 0.028, 0.043, mid), part(0.188, 0.026, 0.02, 0.038, mid), part(0.195, 0.003, 0.003, 0.034, mid),
  ], { axis: 'z', at, sides: 18, detail: 2 });
  b.loft([
    part(-0.086, 0.004, 0.012, 0.014, sole, 5), part(-0.08, 0.036, 0.013, 0.014, sole, 5), part(-0.04, 0.048, 0.014, 0.014, sole, 5), part(0.02, 0.043, 0.013, 0.015, sole, 5), part(0.09, 0.053, 0.013, 0.014, sole, 5),
    part(0.15, 0.052, 0.013, 0.014, sole, 5), part(0.188, 0.034, 0.012, 0.016, sole, 4), part(0.203, 0.004, 0.008, 0.019, sole, 4),
  ], { axis: 'z', at, sides: 16, detail: 2 });
  for (const [y, z] of [[0.112, 0.056], [0.098, 0.068], [0.088, 0.086]] as const) b.add(new THREE.CapsuleGeometry(0.0042, 0.034, 3, 6), '#e9d9ad', foot, { at: [k * HIP_X, y, z], rot: [0, 0, Math.PI / 2] });
}

/* ------------------------------------------------------------------ */
/* Cabeza                                                               */
/* ------------------------------------------------------------------ */

/** Por encima de la frente la cabeza es media esfera; por debajo se estrecha hasta la barbilla. */
const CROWN = 1.655;
const RISE = 0.15;
const JAW: readonly (readonly [y: number, rx: number, rz: number, z: number])[] = [
  [1.462, 0.012, 0.014, 0.036], [1.47, 0.05, 0.052, 0.033], [1.492, 0.08, 0.088, 0.024], [1.53, 0.105, 0.115, 0.012], [1.585, 0.122, 0.134, 0.004], [CROWN, 0.129, 0.143, -0.002],
];
interface Slice { h: number; rx: number; rz: number; z: number }
/** Corte de la cabeza: `v` es 0 en la frente, sube hasta la coronilla en π/2 y baja en negativo. */
function slice(v: number): Slice {
  if (v >= 0) return { h: CROWN + RISE * Math.sin(v), rx: 0.129 * Math.cos(v), rz: 0.143 * Math.cos(v), z: -0.002 - 0.006 * Math.sin(v) };
  const h = Math.max(JAW[0]![0], CROWN + RISE * v);
  const at = (k: 1 | 2 | 3) => track(JAW.map((row) => [row[0], row[k]] as const), h);
  return { h, rx: at(1), rz: at(2), z: at(3) };
}
const level = (h: number) => (h > CROWN ? Math.asin(Math.min(1, (h - CROWN) / RISE)) : (h - CROWN) / RISE);
/** Un punto separado `t` de la piel, a `a` radianes del frente. */
function onHead(a: number, v: number, t: number, fall = 0): Vec3 {
  const s = slice(v);
  const e = slice(v + 0.04);
  const slope = Math.atan2(s.rx - e.rx, e.h - s.h);
  const [out, up] = [Math.cos(slope) * t, Math.sin(slope) * t];
  // El pelo largo no sigue la mandíbula: cae a plomo desde la sien.
  const rx = v < 0 ? s.rx + (0.129 - s.rx) * fall : s.rx;
  const rz = v < 0 ? s.rz + (0.143 - s.rz) * fall : s.rz;
  return [Math.sin(a) * (rx + out), s.h + up * (1 - fall * 0.9), s.z * (1 - fall) + Math.cos(a) * (rz + out)];
}

/** Capa sobre la cabeza entre dos alturas que cambian al dar la vuelta, con el borde metido hacia dentro. */
function shell(from: (a: number) => number, to: (a: number) => number, thick: (a: number, v: number) => number, { around = Math.PI, columns = 44, rows = 16, fall = 0 } = {}): THREE.BufferGeometry {
  const points: number[] = [];
  const index: number[] = [];
  for (let c = 0; c <= columns; c++) {
    const a = -around + (c / columns) * around * 2;
    const [v0, v1] = [level(from(a)), level(to(a))];
    const closed = v1 > 1.5;
    for (let r = 0; r <= rows; r++) {
      const f = clamp((r - 1) / (rows - (closed ? 1 : 2)), 0, 1);
      const v = v0 + (v1 - v0) * f;
      const buried = r === 0 || (!closed && r === rows);
      const edge = Math.min(1, 0.55 + f * 6, closed ? 1 : 0.55 + (1 - f) * 6);
      points.push(...onHead(a, v, buried ? -0.02 : thick(a, v) * edge, fall));
      if (c < columns && r < rows) {
        const i = c * (rows + 1) + r;
        const j = i + rows + 1;
        index.push(i, j, i + 1, j, j + 1, i + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  if (around === Math.PI) {
    // La costura de la nuca comparte normales.
    const n = geo.attributes.normal!;
    const last = columns * (rows + 1);
    for (let r = 0; r <= rows; r++) {
      const m = new THREE.Vector3(n.getX(r) + n.getX(last + r), n.getY(r) + n.getY(last + r), n.getZ(r) + n.getZ(last + r)).normalize();
      n.setXYZ(r, m.x, m.y, m.z);
      n.setXYZ(last + r, m.x, m.y, m.z);
    }
  }
  return geo;
}

function head(b: Body<Joint>, look: Look, skin: string, hair: string): void {
  const blush = `#${new THREE.Color(skin).lerp(new THREE.Color('#c4503c'), 0.3).getHexString()}`;
  const deep = shade(skin, -0.2);
  b.loft([
    { at: 1.38, r: 0.064, paint: deep, grip: 'chest' }, { at: 1.42, r: 0.054, grip: 'neck' }, { at: 1.47, r: 0.052, off: [0, 0.004], paint: skin, grip: 'neck' }, { at: 1.53, r: 0.056, off: [0, 0], grip: 'head' },
  ], { sides: 16 });
  const slices = [...Array.from({ length: 13 }, (_, i) => -1.286 + 1.286 * smoother(i / 12)), ...Array.from({ length: 10 }, (_, i) => ((i + 1) / 10) * (Math.PI / 2 - 0.02))].map(slice);
  b.loft(slices.map(({ h, rx, rz, z }) => ({ at: h, r: [rx, rz] as const, off: [0, z] as const, paint: skin, grip: 'head' as const })), { sides: 32, detail: 1 });
  // Nariz, orejas y mofletes: lo justo para que tenga gesto de lejos y de cerca.
  b.ball(0.021, blush, 'head', { at: [0, 1.603, 0.149], scale: [0.86, 1, 0.95] }, 12);
  for (const k of [-1, 1]) {
    b.ball(0.03, skin, 'head', { at: [k * 0.13, 1.61, -0.008], scale: [0.42, 1, 0.72], rot: [0, k * -0.3, 0] }, 12);
    b.ball(0.026, blush, 'head', { at: [k * 0.077, 1.579, 0.1085], scale: [1, 0.62, 0.12], rot: [0.12, k * 0.62, 0] }, 14);
    b.ball(0.0135, INKY, 'eyes', { at: [k * 0.049, 1.634, 0.1325], scale: [0.92, 1.35, 0.5], rot: [0, k * 0.36, 0] }, 12);
    b.add(new THREE.CapsuleGeometry(0.0055, 0.026, 3, 6), shade(hair, look.hairColor > 3 ? -0.3 : 0), 'head', { at: [k * 0.05, 1.669, 0.1345], rot: [0, k * 0.36, Math.PI / 2 - k * 0.14 * (k > 0 ? -1 : -0.7)] });
  }
  // La sonrisa va pegada a la piel, con la comisura izquierda un poco más alta.
  b.cord([-0.27, -0.16, 0, 0.16, 0.29].map((a) => onHead(a, level(1.553 + (a / 0.27) ** 2 * 0.015 + a * 0.012), 0.0015)), 0.0044, shade(skin, -0.5), 'head');
}

function hairdo(b: Body<Joint>, look: Look, paint: string): void {
  const { hair, hat } = look;
  if (hair === 'cero') return;
  const light = shade(paint, 0.16);
  // Bajo un gorro el pelo se aplasta.
  const crown = hat === 'no' || hat === 'cinta';
  const lid = level(hat === 'gorro' ? 1.69 : 1.71);
  const press = (v: number, t: number) => (crown ? t : t * smooth(lid + 0.1, lid - 0.1, v) + 0.002);
  const top = () => CROWN + RISE;
  /** La línea del pelo: frente, sien, patilla, por encima de la oreja y nuca. */
  const line = (keys: readonly (readonly [number, number])[]) => (a: number) => track(keys, Math.abs(a)) - Math.sin(a) * 0.012 * smooth(1, 0.4, Math.abs(a));

  if (hair === 'melena') {
    b.add(shell(
      line([[0, 1.728], [0.55, 1.724], [0.85, 1.69], [1.05, 1.58], [1.2, 1.49], [1.6, 1.474], [Math.PI, 1.466]]), top,
      (_, v) => press(v, 0.02 + 0.014 * smooth(0.2, -0.7, v) - 0.02 * smooth(-1, -1.26, v)), { fall: 1, rows: 24 },
    ), paint, 'head', { top: light });
  } else {
    const nape = { corto: 1.545, rizos: 1.54, coleta: 1.56, mono: 1.565, trenzas: 1.56 }[hair];
    const tight = hair === 'coleta' || hair === 'mono' || hair === 'trenzas';
    const thick = hair === 'corto' ? 0.015 : hair === 'rizos' ? 0.02 : 0.011;
    b.add(shell(
      line([[0, 1.733], [0.55, 1.735], [0.9, 1.712], [1.14, 1.64], [1.3, tight ? 1.632 : 1.6], [1.46, 1.628], [1.72, 1.638], [1.98, 1.6], [2.35, nape + 0.008], [Math.PI, nape]]), top,
      (a, v) => {
        // Un tupé con intención, vencido hacia un lado.
        const quiff = hair === 'corto' && crown ? 0.034 * smooth(0.42, 0.75, v) * smooth(1.6, 1.0, v) * smooth(1.35, 0.2, Math.abs(a - 0.25)) : 0;
        return press(v, thick + quiff);
      }, { rows: 20 },
    ), paint, 'head', { top: light });
  }

  if (hair === 'rizos') {
    for (let i = 0; i < 110; i++) {
      const v = Math.asin(1 - (i / 109) * 1.62);
      const a = ((i * 2.399963) % TAU) - Math.PI;
      const h = slice(v).h;
      const away = Math.abs(a);
      if (h < track([[0, 1.752], [0.9, 1.735], [1.2, 1.65], [1.6, 1.655], [2.1, 1.59], [Math.PI, 1.555]], away) || (!crown && v > lid - 0.12)) continue;
      b.ball(0.033 + (i % 5) * 0.003, i % 3 ? paint : light, 'head', { at: onHead(a, v, 0.02) }, 8);
    }
  }
  if (hair === 'coleta') {
    b.ring(0.024, 0.011, CLOTHS[look.hatColor]!, 'tail', { at: [0, 1.704, -0.153], rot: [0.6, 0, 0] });
    b.loft([
      { at: 1.722, r: 0.006, off: [0, -0.145], paint: light, grip: 'tail' }, { at: 1.712, r: 0.026, off: [0, -0.166] }, { at: 1.65, r: [0.041, 0.035], off: [0, -0.198], paint: light }, { at: 1.56, r: [0.039, 0.032], off: [0, -0.208], paint },
      { at: 1.47, r: [0.024, 0.02], off: [0, -0.202] }, { at: 1.42, r: 0.003, off: [0, -0.192] },
    ], { sides: 14 });
  }
  if (hair === 'mono') {
    const [y, z] = crown ? [1.832, -0.05] : [1.66, -0.172];
    b.ball(0.056, paint, 'head', { at: [0, y, z], scale: [1.08, 0.92, 1.08], top: light }, 16);
    b.ring(0.036, 0.012, CLOTHS[look.hatColor]!, 'head', { at: [0, y - 0.036, z + (crown ? 0.006 : 0.03)], rot: [Math.PI / 2 - 0.25, 0, 0] });
  }
  if (hair === 'trenzas') {
    for (const [bone, k] of [['braidL', 1], ['braidR', -1]] as const) {
      for (let i = 0; i < 8; i++) b.ball(0.031 - i * 0.0014, i % 2 ? light : paint, bone, { at: [k * (0.12 + i * 0.0025), 1.575 - i * 0.034, -0.012 + i * 0.012], scale: [1, 0.86, 0.9] }, 10);
      b.ball(0.017, CLOTHS[look.hatColor]!, bone, { at: [k * 0.139, 1.31, 0.076], scale: [1.1, 0.8, 1.1] }, 10);
      b.ball(0.022, paint, bone, { at: [k * 0.14, 1.283, 0.081], scale: [0.8, 1.35, 0.8] }, 10);
    }
  }
}

function beard(b: Body<Joint>, look: Look, paint: string): void {
  const light = shade(paint, 0.14);
  if (look.beard !== 'corta') {
    for (const k of [-1, 1]) b.add(new THREE.CapsuleGeometry(0.011, 0.034, 4, 8), paint, 'head', { at: [k * 0.024, 1.578, 0.143], rot: [0, k * 0.3, Math.PI / 2 + k * 0.32], scale: [1, 1, 0.8] });
    if (look.beard === 'bigote') return;
  }
  b.add(shell(
    () => 1.463,
    (a) => track([[0, 1.556], [0.3, 1.557], [0.65, 1.575], [1.05, 1.592], [1.35, 1.628], [1.7, 1.628]], Math.abs(a)),
    (a) => 0.013 * smooth(1.62, 1.3, Math.abs(a)) - 0.004 * smooth(1.45, 1.62, Math.abs(a)),
    { around: 1.62, columns: 30, rows: 12 },
  ), paint, 'head', { top: light });
  if (look.beard === 'larga') {
    b.loft([
      { at: 1.545, r: [0.085, 0.05], off: [0, 0.075], paint, grip: 'head' }, { at: 1.5, r: [0.092, 0.058], off: [0, 0.072] }, { at: 1.44, r: [0.078, 0.05], off: [0, 0.084], paint: light }, { at: 1.38, r: [0.045, 0.032], off: [0, 0.098] }, { at: 1.345, r: 0.003, off: [0, 0.104] },
    ], { sides: 18 });
  }
}

function glasses(b: Body<Joint>, look: Look): void {
  const frame = look.glasses === 'sol' ? '#26282b' : '#8a5a34';
  for (const k of [-1, 1]) {
    const at: Vec3 = [k * 0.05, 1.632, 0.1485];
    b.ring(0.031, 0.0045, frame, 'head', { at, rot: [0, k * 0.3, 0], scale: look.glasses === 'sol' ? [1.08, 0.92, 1] : 1 });
    if (look.glasses === 'sol') b.ball(0.031, '#2f4a57', 'head', { at, rot: [0, k * 0.3, 0], scale: [1.08, 0.92, 0.16], top: '#7fa3a8' }, 16);
    b.cord([[k * 0.08, 1.638, 0.139], [k * 0.118, 1.64, 0.085], [k * 0.136, 1.636, 0.0]], 0.004, frame, 'head');
  }
  b.cord([[-0.02, 1.638, 0.156], [0, 1.644, 0.16], [0.02, 1.638, 0.156]], 0.0042, frame, 'head');
}

function hat(b: Body<Joint>, look: Look, paint: string): void {
  const dark = shade(paint, -0.28);
  const light = shade(paint, 0.25);
  const h = 'head' as const;
  switch (look.hat) {
    case 'gorro':
      b.loft([
        { at: 1.69, r: [0.137, 0.15], off: [0, -0.006], paint, grip: h }, { at: 1.735, r: [0.139, 0.151], off: [0, -0.01] }, { at: 1.79, r: [0.119, 0.131], off: [0, -0.016] }, { at: 1.835, r: [0.075, 0.084], off: [0, -0.022], paint: light }, { at: 1.853, r: 0.004, off: [0, -0.024] },
      ], { sides: 28 });
      b.loft([
        { at: 1.672, r: [0.132, 0.146], off: [0, -0.003], paint: dark, grip: h }, { at: 1.666, r: [0.143, 0.157], off: [0, -0.003] }, { at: 1.69, r: [0.149, 0.163], off: [0, -0.004] }, { at: 1.722, r: [0.148, 0.161], off: [0, -0.007] }, { at: 1.732, r: [0.138, 0.151], off: [0, -0.008] },
      ], { sides: 40, detail: 2, shape: (p) => { const a = Math.atan2(p.x, p.z); const k = 1 + Math.cos(a * 20) * 0.012; p.x *= k; p.z *= k; } });
      for (let i = 0; i < 16; i++) { const y = 1 - (i / 15) * 2; const a = i * 2.4; const r = Math.sqrt(1 - y * y); b.ball(0.021, i % 2 ? light : '#f3ead4', h, { at: [Math.cos(a) * r * 0.026, 1.879 + y * 0.026, -0.026 + Math.sin(a) * r * 0.026] }, 7); }
      break;
    case 'gorra':
      b.loft([
        { at: 1.695, r: [0.139, 0.153], off: [0, -0.005], paint: dark, grip: h }, { at: 1.712, r: [0.14, 0.154], off: [0, -0.005], paint }, { at: 1.755, r: [0.132, 0.146], off: [0, -0.008] }, { at: 1.8, r: [0.101, 0.113], off: [0, -0.01] }, { at: 1.828, r: [0.05, 0.057], off: [0, -0.011] }, { at: 1.835, r: 0.004, off: [0, -0.011] },
      ], { sides: 28 });
      b.ball(0.01, dark, h, { at: [0, 1.838, -0.011], scale: [1, 0.6, 1] }, 8);
      // La visera, curvada.
      b.loft([
        { at: 0.1, r: [0.118, 0.007], off: [0, 1.712], paint: dark, grip: h, square: 2.6 }, { at: 0.16, r: [0.12, 0.007], off: [0, 1.708] }, { at: 0.215, r: [0.105, 0.006], off: [0, 1.7] }, { at: 0.246, r: [0.068, 0.005], off: [0, 1.694] }, { at: 0.254, r: 0.003, off: [0, 1.692] },
      ], { axis: 'z', sides: 22, shape: (p) => { p.y -= p.x * p.x * 1.9; } });
      break;
    case 'sombrero':
      b.loft([
        { at: 1.712, r: [0.14, 0.153], off: [0, -0.005], paint, grip: h }, { at: 1.77, r: [0.132, 0.144], off: [0, -0.007] }, { at: 1.825, r: [0.116, 0.126], off: [0, -0.008] }, { at: 1.848, r: [0.085, 0.092], off: [0, -0.008] }, { at: 1.84, r: [0.03, 0.05], off: [0, -0.008], paint: dark }, { at: 1.836, r: 0.003, off: [0, -0.008] },
      ], { sides: 28 });
      b.loft([
        { at: 1.722, r: [0.13, 0.143], off: [0, -0.005], paint, grip: h }, { at: 1.717, r: [0.19, 0.203], off: [0, -0.003] }, { at: 1.704, r: [0.248, 0.262], off: [0, 0] }, { at: 1.697, r: [0.253, 0.267], off: [0, 0], paint: dark }, { at: 1.7, r: [0.19, 0.203], off: [0, -0.003] }, { at: 1.706, r: [0.125, 0.138], off: [0, -0.005] },
      ], { sides: 36, detail: 2, shape: (p) => { const r = Math.hypot(p.x, p.z); p.y += Math.max(0, r - 0.15) * Math.abs(p.x) * 1.1; } });
      b.loft([{ at: 1.722, r: [0.142, 0.155], off: [0, -0.005], paint: dark, grip: h }, { at: 1.752, r: [0.139, 0.152], off: [0, -0.006] }], { sides: 28, detail: 1 });
      break;
    case 'boina':
      b.loft([
        { at: 1.7, r: [0.132, 0.146], off: [0, -0.004], paint: dark, grip: h }, { at: 1.716, r: [0.137, 0.15], off: [0, -0.005], paint }, { at: 1.738, r: [0.172, 0.18], off: [0.014, -0.014] }, { at: 1.768, r: [0.176, 0.182], off: [0.022, -0.018] }, { at: 1.8, r: [0.12, 0.126], off: [0.018, -0.016] }, { at: 1.812, r: 0.004, off: [0.014, -0.014] },
      ], { sides: 30, shape: (p) => { p.y += p.x * -0.22; } });
      b.tube(0.005, 0.008, 0.03, dark, h, { at: [0.014, 1.82, -0.014], rot: [0, 0, -0.3] }, 8);
      break;
    case 'cinta':
      b.loft([{ at: 1.676, r: [0.129, 0.143], paint, grip: h }, { at: 1.68, r: [0.148, 0.162] }, { at: 1.724, r: [0.146, 0.16], off: [0, -0.004] }, { at: 1.728, r: [0.128, 0.142], off: [0, -0.004] }], { sides: 28, detail: 1 });
      b.loft([{ at: 1.696, r: [0.1485, 0.1625], off: [0, -0.001], paint: light, grip: h }, { at: 1.706, r: [0.148, 0.162], off: [0, -0.002] }], { sides: 28, detail: 0 });
      break;
    case 'tomate':
      // Sin color elegible: los tomates son rojos.
      b.loft([
        { at: 1.69, r: [0.12, 0.134], off: [0, -0.004], paint: '#a8371f', grip: h }, { at: 1.685, r: [0.142, 0.156], off: [0, -0.004], paint: '#c8472f' }, { at: 1.73, r: [0.172, 0.182], off: [0, -0.008] }, { at: 1.79, r: [0.17, 0.178], off: [0, -0.01], paint: '#d3563a' }, { at: 1.845, r: [0.118, 0.124], off: [0, -0.01] }, { at: 1.856, r: [0.05, 0.053], off: [0, -0.01] }, { at: 1.846, r: 0.004, off: [0, -0.01] },
      ], { sides: 40, shape: (p) => { const a = Math.atan2(p.x, p.z); const k = 1 + Math.cos(a * 5) * 0.022; p.x *= k; p.z *= k; } });
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * TAU + 0.3;
        b.add(new THREE.ConeGeometry(0.026, 0.12, 6), '#3f6b4a', h, { at: [Math.sin(a) * 0.058, 1.867, -0.01 + Math.cos(a) * 0.058], rot: [Math.PI / 2 + 0.24, 0, -a], scale: [1, 1, 0.3], top: '#5d8a55' });
      }
      b.cord([[0, 1.855, -0.01], [0.004, 1.885, -0.014], [0.018, 1.912, -0.02]], 0.009, '#5d8a55', h);
      break;
  }
}

/* ------------------------------------------------------------------ */
/* Equipo                                                               */
/* ------------------------------------------------------------------ */

/** Origen en la base de la espalda, con la mochila hacia -z. */
function pack(look: Look, paint: string): THREE.BufferGeometry {
  const dark = shade(paint, -0.28);
  const light = shade(paint, 0.22);
  const s = new Sculpt();
  if (look.pack === 'travesia') {
    s.soft([0.33, 0.47, 0.2], 0.085, paint, { at: [0, 0.27, -0.105], top: light })
      .soft([0.35, 0.13, 0.25], 0.058, dark, { at: [0, 0.525, -0.115], rot: [0.06, 0, 0] })
      .soft([0.24, 0.2, 0.09], 0.04, dark, { at: [0, 0.2, -0.215] })
      .soft([0.2, 0.012, 0.02], 0.005, '#e8dcc0', { at: [0, 0.262, -0.258] });
    for (const x of [-0.09, 0.09]) {
      s.soft([0.022, 0.42, 0.012], 0.005, INKY, { at: [x, 0.34, -0.213], rot: [0.05, 0, 0] }).soft([0.034, 0.024, 0.02], 0.006, '#d9b05a', { at: [x, 0.42, -0.222] });
    }
    // Esterilla enrollada debajo y cantimplora al lado.
    s.tube(0.072, 0.072, 0.42, '#d8c39a', { at: [0, 0.0, -0.13], rot: [0, 0, Math.PI / 2] }, 18).tube(0.05, 0.05, 0.424, '#b89f72', { at: [0, 0.0, -0.13], rot: [0, 0, Math.PI / 2] }, 18).tube(0.028, 0.028, 0.428, '#d8c39a', { at: [0, 0.0, -0.13], rot: [0, 0, Math.PI / 2] }, 14);
    for (const x of [-0.12, 0.12]) s.tube(0.076, 0.076, 0.024, INKY, { at: [x, 0.0, -0.13], rot: [0, 0, Math.PI / 2] }, 18);
  } else {
    s.soft([0.29, 0.38, 0.17], 0.08, paint, { at: [0, 0.31, -0.09], top: light })
      .soft([0.22, 0.17, 0.07], 0.034, dark, { at: [0, 0.235, -0.175] })
      .ring(0.115, 0.007, dark, { at: [0, 0.36, -0.178], scale: [1, 0.85, 1] }, Math.PI)
      .ring(0.03, 0.009, dark, { at: [0, 0.505, -0.06] });
  }
  if (look.pack === 'pan') {
    // La barra de pan asoma, y lleva un pellizco.
    const crust = '#c98f4e';
    s.add(new THREE.CapsuleGeometry(0.036, 0.42, 6, 14), crust, { at: [0.075, 0.58, -0.09], rot: [0.1, 0, -0.2], top: '#dba964' });
    for (let i = 0; i < 4; i++) s.add(new THREE.CapsuleGeometry(0.0075, 0.038, 3, 6), '#f0d9a8', { at: [0.087 + i * 0.013, 0.59 + i * 0.062, -0.122 + i * 0.006], rot: [0.1, 0, 0.75] });
  }
  s.tube(0.033, 0.033, 0.15, '#b9c4c6', { at: [look.pack === 'travesia' ? 0.185 : 0.162, 0.21, -0.1] }, 14).tube(0.02, 0.026, 0.035, INKY, { at: [look.pack === 'travesia' ? 0.185 : 0.162, 0.3, -0.1] }, 12)
    .soft([0.06, 0.09, 0.09], 0.02, dark, { at: [look.pack === 'travesia' ? 0.178 : 0.155, 0.17, -0.1] });
  return s.build();
}

/** Tirantes y cinturón, en las coordenadas del pecho. */
function straps(paint: string, g: number): THREE.BufferGeometry {
  const dark = shade(paint, -0.4);
  const s = new Sculpt();
  const wide = 0.94 + g * 0.06;
  for (const k of [-1, 1]) {
    const curve = new THREE.CatmullRomCurve3(([[0.09, 0.185, -0.125], [0.108, 0.226, -0.04], [0.116, 0.19, 0.066], [0.117, 0.09, 0.122], [0.128, -0.02, 0.112], [0.158, -0.095, 0.045], [0.15, -0.12, -0.07]] as Vec3[])
      .map(([x, y, z]) => new THREE.Vector3(k * x * wide, y + (y > 0.15 ? 0.012 : 0), z * (z > 0 ? 0.55 + g * 0.5 : 1))));
    // Una cinta ancha y fina: sección aplastada en la dirección que sale del cuerpo.
    const geo = new THREE.TubeGeometry(curve, 40, 0.012, 8);
    const p = geo.attributes.position!;
    const c = new THREE.Vector3();
    for (let r = 0; r <= 40; r++) {
      curve.getPointAt(r / 40, c);
      for (let j = 0; j < 9; j++) p.setX(r * 9 + j, c.x + (p.getX(r * 9 + j) - c.x) * 2);
    }
    geo.computeVertexNormals();
    s.add(geo, dark);
  }
  s.soft([0.17, 0.014, 0.01], 0.004, dark, { at: [0, 0.07, 0.118 * (0.55 + g * 0.5) + 0.012] }).soft([0.034, 0.026, 0.014], 0.005, '#d9b05a', { at: [0, 0.07, 0.118 * (0.55 + g * 0.5) + 0.016] });
  return s.build();
}

/** Origen en el puño; la punta queda en -y. */
export const STICK = { uno: 1.12, dos: 1.12, vara: 1.02 } as const;

function stick(look: Look): THREE.BufferGeometry {
  if (look.sticks === 'vara') {
    return new Sculpt()
      .tube(0.017, 0.012, 1.02, '#8a6544', { at: [0, -0.51, 0] }, 9)
      .tube(0.016, 0.017, 0.36, '#9a7450', { at: [0.003, 0.18, 0], rot: [0, 0, -0.02] }, 9)
      .ball(0.023, '#8a6544', { at: [0.008, 0.365, 0], scale: [1.1, 0.9, 1] }, 10)
      .ball(0.013, '#7a5638', { at: [0.016, 0.12, 0.004] }, 8).ball(0.012, '#7a5638', { at: [-0.012, -0.4, 0.006] }, 8)
      .tube(0.021, 0.021, 0.06, '#c04a32', { at: [0, 0.06, 0] }, 10)
      .build();
  }
  return new Sculpt()
    .tube(0.009, 0.0065, 1.08, '#c9ced0', { at: [0, -0.54, 0] }, 8)
    .tube(0.0105, 0.0105, 0.16, '#c04a32', { at: [0, -0.34, 0] }, 8)
    .tube(0.004, 0.003, 0.05, INKY, { at: [0, -1.095, 0] }, 6)
    .tube(0.012, 0.03, 0.016, INKY, { at: [0, -1.03, 0] }, 12)
    .add(new THREE.CapsuleGeometry(0.0165, 0.1, 4, 10), '#3a332f', { at: [0, 0.005, 0] })
    .ball(0.021, INKY, { at: [0, 0.07, 0], scale: [1, 0.6, 1.15] }, 10)
    .build();
}

export const mugGeometry = (): THREE.BufferGeometry => new Sculpt()
  .add(new THREE.LatheGeometry([[0, -0.042], [0.036, -0.042], [0.04, -0.034], [0.042, 0.04], [0.045, 0.045], [0.038, 0.044], [0.036, 0.03], [0, 0.03]].map(([r, y]) => new THREE.Vector2(r, y)), 20), '#e8e2d2')
  .tube(0.0365, 0.0365, 0.004, '#4a352b', { at: [0, 0.031, 0] }, 18)
  .ring(0.0425, 0.0025, '#2f7183', { at: [0, 0.043, 0], rot: [Math.PI / 2, 0, 0] })
  .ring(0.024, 0.006, '#e8e2d2', { at: [0.056, 0, 0] })
  .build();

export const tomatoGeometry = (): THREE.BufferGeometry => {
  const s = new Sculpt().ball(0.043, '#c8472f', { scale: [1, 0.86, 1], top: '#d9583c' }, 18);
  for (let i = 0; i < 5; i++) s.cone(0.009, 0.036, '#3f6b4a', { at: [Math.sin((i / 5) * TAU) * 0.017, 0.037, Math.cos((i / 5) * TAU) * 0.017], rot: [Math.PI / 2 + 0.3, 0, -(i / 5) * TAU], scale: [1, 1, 0.35] }, 5);
  return s.tube(0.0035, 0.0045, 0.02, '#5d8a55', { at: [0, 0.046, 0] }, 6).build();
};
