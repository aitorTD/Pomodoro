/** El cuerpo del senderista, vestido según su aspecto. Mide 1,78 m y mira hacia +z. */
import * as THREE from 'three';
import { CLOTHS, HAIRS, SKINS } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import { band, Body, grid, lock } from './body.ts';
import type { Grip, Ring } from './body.ts';
import { blend, Sculpt } from './geo.ts';
import type { Vec3 } from './geo.ts';
import type { Stuff } from './brush.ts';
import { clamp, lerp, noise, smooth, TAU, track } from './math.ts';
import type { Keys } from './math.ts';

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
const EYE_Y = 1.627;
const MOUTH_Y = 1.549;
const KNUCKLE_Y = WRIST_Y - 0.07;

export type Joint =
  | 'hips' | 'spine' | 'chest' | 'neck' | 'head' | 'eyes' | 'gaze' | 'lids' | 'browL' | 'browR' | 'smile' | 'mouth' | 'tail' | 'braidL' | 'braidR'
  | 'armL' | 'foreL' | 'handL' | 'fingersL' | 'tipsL' | 'thumbL' | 'armR' | 'foreR' | 'handR' | 'fingersR' | 'tipsR' | 'thumbR'
  | 'thighL' | 'shinL' | 'footL' | 'toeL' | 'thighR' | 'shinR' | 'footR' | 'toeR';

export const HIKER_RIG: readonly (readonly [Joint, Joint | null, Vec3])[] = [
  ['hips', null, [0, HIP_Y + 0.03, 0]],
  ['spine', 'hips', [0, 1.05, 0]],
  ['chest', 'spine', [0, 1.21, 0]],
  ['neck', 'chest', [0, 1.425, 0]],
  ['head', 'neck', [0, HEAD_Y, 0.008]],
  ['eyes', 'head', [0, EYE_Y, 0.1]],
  ['gaze', 'eyes', [0, EYE_Y, 0.1]],
  ['lids', 'head', [0, EYE_Y - 0.004, 0.1]],
  ['browL', 'head', [0.05, 1.664, 0.12]],
  ['browR', 'head', [-0.05, 1.664, 0.12]],
  ['smile', 'head', [0, MOUTH_Y, 0.1]],
  ['mouth', 'head', [0, MOUTH_Y - 0.004, 0.118]],
  ['tail', 'head', [0, 1.68, -0.14]],
  ['braidL', 'head', [0.1, 1.55, -0.02]],
  ['braidR', 'head', [-0.1, 1.55, -0.02]],
  ...([['L', 1], ['R', -1]] as const).flatMap(([s, k]) => [
    [`arm${s}`, 'chest', [k * SHOULDER_X, SHOULDER_Y, 0]],
    [`fore${s}`, `arm${s}`, [k * SHOULDER_X, ELBOW_Y, 0]],
    [`hand${s}`, `fore${s}`, [k * SHOULDER_X, WRIST_Y, 0]],
    [`fingers${s}`, `hand${s}`, [k * SHOULDER_X, KNUCKLE_Y, 0]],
    [`tips${s}`, `fingers${s}`, [k * SHOULDER_X, KNUCKLE_Y - 0.029, 0]],
    [`thumb${s}`, `hand${s}`, [k * (SHOULDER_X - 0.008), WRIST_Y - 0.03, 0.026]],
    [`thigh${s}`, 'hips', [k * HIP_X, HIP_Y, 0]],
    [`shin${s}`, `thigh${s}`, [k * HIP_X, KNEE_Y, 0]],
    [`foot${s}`, `shin${s}`, [k * HIP_X, ANKLE, 0]],
    [`toe${s}`, `foot${s}`, [k * HIP_X, 0.03, 0.115]],
  ] as [Joint, Joint, Vec3][]),
];
const JOINTS = HIKER_RIG.map(([name]) => name);

const INKY = '#1d2f38';
const CREAM = '#f3ead4';
const BRASS = '#d9b05a';
/** Más oscuro tira a azul noche; más claro conserva su propio tono. */
const shade = (paint: string, k: number) => {
  const c = new THREE.Color(paint);
  return `#${(k < 0 ? c.lerp(new THREE.Color('#1c2230'), -k) : c.offsetHSL(0.008, 0, k * 0.42)).getHexString()}`;
};
const hex = (c: THREE.Color) => `#${c.getHexString()}`;

/** Reparto gradual entre dos huesos según la altura. */
const between = (y: number, middle: number, width: number, below: Joint, above: Joint): Grip<Joint> => {
  const t = smooth(middle - width, middle + width, y);
  return [[below, 1 - t], [above, t]];
};
/** Campana de Gauss sin normalizar. */
const g = (d: number, width: number) => Math.exp(-(d * d) / (2 * width * width));

type Gripping = Grip<Joint> | ((p: THREE.Vector3) => Grip<Joint>);
/** Suma lo modelado con el cincel a un hueso. */
const join = (b: Body<Joint>, s: Sculpt, grip: Gripping) => b.add(s.build({ shade: false }), '#ffffff', grip);

/** Una prenda es una función: ángulo desde el frente, altura y cuánto se separa del cuerpo. */
type Surface = (a: number, y: number, lift?: number) => Vec3;

/** Pieza cosida encima de una prenda: bolsillos, parches y tapetas. */
const patch = (on: Surface, [a0, a1]: readonly [number, number], [y0, y1]: readonly [number, number], lift: number, nu = 10, nv = 8, round = 0.16, flip = false) =>
  grid(nu, nv, (u, v) => {
    const edge = (t: number) => Math.min(1, Math.sqrt(Math.max(0, Math.min(t, 1 - t)) / round));
    // El corro de fuera se hunde en la tela para que no se vea el canto por detrás.
    const k = Math.min(edge(u), edge(v));
    return on(lerp(a0, a1, u), lerp(y0, y1, v), k > 0 ? lift * (0.45 + 0.55 * k) : -0.004);
  }, undefined, { flip });

/** Costura: un pespunte fino pegado a la prenda. */
const seam = (b: Body<Joint>, on: Surface, path: readonly (readonly [a: number, y: number])[], paint: string, grip: Gripping, radius = 0.0018, lift = 0.0008) =>
  b.cord(path.map(([a, y]) => on(a, y, lift)), radius, paint, grip, 1, {}, 3, 1);

export interface HikerGeometry {
  body: THREE.BufferGeometry;
  pack: THREE.BufferGeometry | null;
  /** Correas: solo se ven con la mochila puesta. */
  straps: THREE.BufferGeometry | null;
  /** Cinturón de la mochila, en las coordenadas de la cadera. */
  belt: THREE.BufferGeometry | null;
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
  const bust = torsoSurface(look, girth);

  torso(b, look, top, skin, bust);
  b.seal(44, 0.75);
  for (const [side, k] of [['L', 1], ['R', -1]] as const) {
    arm(b, look, side, k, top, skin, girth);
    b.seal(40, 0.7);
    leg(b, look, side, k, legs, boots, skin, girth);
    b.seal(60, 0.7);
  }
  head(b, look, skin, hair);
  hairdo(b, look, hair);
  if (look.beard !== 'no') beard(b, look, hair);
  if (look.glasses !== 'no') glasses(b, look);
  if (look.hat !== 'no') hat(b, look, CLOTHS[look.hatColor]!);
  b.seal(46, 0.72);

  const packColor = CLOTHS[look.packColor]!;
  return {
    body: b.build(),
    pack: look.pack === 'no' ? null : pack(look, packColor),
    straps: look.pack === 'no' ? null : straps(packColor, bust, look.pack === 'travesia'),
    belt: look.pack === 'travesia' ? belt(packColor, bust) : null,
    stick: look.sticks === 'no' ? null : stick(look),
  };
}

/* ------------------------------------------------------------------ */
/* Tronco                                                               */
/* ------------------------------------------------------------------ */

const HEM = { cortavientos: 0.842, forro: 0.872, cuadros: 0.856, chaleco: 0.88, camiseta: 0.866 } as const;
/** Altura, media anchura, medio fondo y desvío del pecho. */
const BUST: readonly (readonly [y: number, rx: number, rz: number, z: number])[] = [
  [0.84, 0.2, 0.146, 0], [0.9, 0.2, 0.144, -0.002], [0.97, 0.188, 0.135, 0], [1.06, 0.166, 0.118, 0.003], [1.15, 0.169, 0.118, 0.008], [1.23, 0.181, 0.124, 0.01],
  [1.3, 0.192, 0.124, 0.007], [1.355, 0.193, 0.113, 0], [1.395, 0.17, 0.098, -0.005], [1.422, 0.128, 0.084, -0.006], [1.446, 0.086, 0.074, -0.004], [1.46, 0.074, 0.068, -0.002],
];
const column = (rows: readonly (readonly number[])[], k: number): Keys => rows.map((row) => [row[0]!, row[k]!] as const);
const BUST_X = column(BUST, 1);
const BUST_Z = column(BUST, 2);
const BUST_O = column(BUST, 3);
const BAFFLE = 0.05;

function torsoSurface({ top }: Look, girth: number): Surface {
  const loose = { cortavientos: 1, forro: 0.6, cuadros: 0.95, chaleco: 0, camiseta: 0.85 }[top];
  const extra = { cortavientos: 0.004, forro: 0.004, cuadros: 0, chaleco: 0.006, camiseta: -0.003 }[top];
  const hem = HEM[top];
  return (a, y, lift = 0) => {
    const belly = 1 + (girth - 1) * (1 + smooth(1.35, 1, y) * 0.5);
    const away = Math.abs(((a + Math.PI) % TAU + TAU) % TAU - Math.PI);
    // Pliegues: a la cintura, tirones desde la axila y vuelo en el bajo.
    let fold = 0.0052 * Math.sin(y * 82 + 1.8 * Math.sin(a * 2 + 0.6) + a) * g(y - 1.07, 0.07) * (0.55 + 0.45 * Math.sin(a * 3 + 1));
    fold += 0.0042 * Math.sin((y - 1.3) * 95 - away * 7) * g(away - 1.2, 0.36) * g(y - 1.29, 0.055);
    fold += 0.0045 * Math.sin(a * 6 + y * 16) * smooth(hem + 0.1, hem, y);
    fold *= loose;
    if (top === 'chaleco') {
      const t = ((y - hem) / BAFFLE) % 1;
      const puff = 0.0115 * Math.sqrt(Math.max(0, Math.sin(Math.max(0, t) * Math.PI))) + 0.0016 * Math.sin(a * 11 + Math.floor((y - hem) / BAFFLE) * 2.3);
      // Delante se aplana, para que corra la cremallera.
      fold += lerp(0.004, puff, smooth(0.03, 0.17, away)) * smooth(1.43, 1.37, y);
    }
    const grow = fold + extra + lift;
    const [s, c] = [Math.sin(a), Math.cos(a)];
    const power = 0.86;
    return [
      Math.sign(s) * Math.abs(s) ** power * (track(BUST_X, y) * belly + grow), y,
      track(BUST_O, y) + Math.sign(c) * Math.abs(c) ** power * (track(BUST_Z, y) * belly + grow),
    ];
  };
}

const trunk = (y: number): Grip<Joint> => (y < 1.06 ? between(y, 1.0, 0.09, 'hips', 'spine') : between(y, 1.17, 0.08, 'spine', 'chest'));
const byTrunk = (p: THREE.Vector3) => trunk(p.y);

function torso(b: Body<Joint>, look: Look, paint: string, skin: string, on: Surface): void {
  const { top } = look;
  const dark = shade(paint, -0.3);
  const light = shade(paint, 0.42);
  const hem = HEM[top];
  const stuff: Stuff = top === 'cuadros' ? 'cuadros' : 'tela';
  b.of(stuff);
  const nu = 34;
  /** Paño entre dos líneas que rodean el cuerpo. */
  const panel = (from: (a: number) => number, to: (a: number) => number, color: (a: number, y: number) => THREE.ColorRepresentation, rows: number) =>
    b.add(grid(nu, rows, (u, v) => { const a = (u - 0.5) * TAU; return on(a, lerp(from(a), to(a), v)); }, (u, v) => { const a = (u - 0.5) * TAU; return color(a, lerp(from(a), to(a), v)); }, { loop: true }), '#ffffff', byTrunk);
  const flat = (y: number) => () => y;
  const around = (y: (a: number) => number, n = 28, from = -Math.PI, to = Math.PI) => Array.from({ length: n + 1 }, (_, i) => { const a = lerp(from, to, i / n); return [a, y(a)] as const; });
  // Los costados van algo más oscuros: es pintura, no luz.
  const tone = (color: string) => (a: number, y: number) => blend(color, '#1c2230', 0.05 + 0.07 * Math.sin(a) ** 2 + 0.05 * smooth(1.1, 0.9, y));

  // Remate del bajo, vuelto hacia dentro.
  b.add(grid(nu, 3, (u, v) => on((u - 0.5) * TAU, hem + [0.016, 0, -0.002, 0.03][Math.round(v * 3)]!, [0.002, 0.002, -0.012, -0.03][Math.round(v * 3)]!), undefined, { loop: true, flip: true }), dark, byTrunk);

  if (top === 'cortavientos') {
    // Canesú más oscuro que baja en pico por la espalda.
    const yoke = (a: number) => 1.248 + 0.026 * Math.cos(a) + 0.03 * Math.cos(a * 2);
    panel(flat(hem), yoke, tone(paint), 26);
    panel(yoke, flat(1.46), tone(dark), 14);
    seam(b, on, around(yoke, 40), light, byTrunk, 0.0026);
    seam(b, on, around(flat(hem + 0.018)), dark, byTrunk);
    for (const a of [-1.62, 1.62]) seam(b, on, [[a, hem], [a, 0.95], [a, 1.08], [a, 1.2]], dark, byTrunk, 0.0014);
  } else if (top === 'forro') {
    const yoke = (a: number) => 1.2 + 0.012 * Math.cos(a * 2);
    panel(flat(hem), yoke, tone(paint), 24);
    panel(yoke, flat(1.46), tone(light), 18);
    seam(b, on, around(yoke, 40), dark, byTrunk, 0.0022);
    seam(b, on, around(flat(hem + 0.02)), dark, byTrunk, 0.0015);
  } else {
    panel(flat(hem), flat(1.46), top === 'chaleco' ? (a, y) => { const t = ((y - hem) / BAFFLE) % 1; return blend(paint, '#1c2230', 0.24 * (1 - Math.sin(clamp(t, 0, 1) * Math.PI) ** 0.5) + 0.05 * Math.sin(a) ** 2); } : tone(paint), top === 'chaleco' ? 60 : 36);
    if (top !== 'chaleco') seam(b, on, around(flat(hem + 0.018)), dark, byTrunk, 0.0014);
    if (top === 'cuadros') b.of('tela');
  }

  /** Cuello alto: por fuera, por dentro y con el canto redondeado; delante baja un poco. */
  const collar = (r: number, h: number, color: string, inner: string, dip = 0.012, flare = 0) =>
    b.add(grid(30, 8, (u, v) => {
      const a = (u - 0.5) * TAU;
      const k = [0, 0.3, 0.62, 0.9, 1, 0.95, 0.7, 0.35, 0][Math.round(v * 8)]!;
      const inside = v > 0.55;
      const rr = r + flare * k - (inside ? 0.013 : k > 0.95 ? 0.006 : 0) + 0.0015 * Math.sin(a * 9 + k * 5);
      const y = 1.405 + k * (h - dip * Math.max(0, Math.cos(a)) ** 3 + 0.008 * Math.max(0, -Math.cos(a)));
      return [Math.sin(a) * (rr + (1 - k) * 0.014), y, Math.cos(a) * (rr * 0.96) - 0.004 + k * 0.006];
    }, (_u, v) => (v > 0.55 ? inner : color), { loop: true }), '#ffffff', 'chest');
  /** Cremallera: cinta, dientes y tirador. */
  const zip = (from: number, to: number, tape: string, pull = to - 0.03) => {
    const path = Array.from({ length: 9 }, (_, i) => { const y = lerp(from, to, i / 8); return { p: on(0, y, 0.0005), n: [0, 0.1, 1] as Vec3 }; });
    b.add(band(path, 0.017, 0.0022, 24), tape, byTrunk);
    b.cord(path.map(({ p }) => [p[0], p[1], p[2] + 0.0026] as Vec3), 0.0026, '#c9ccc4', byTrunk, 1, {}, 5);
    const [, y, z] = on(0, pull, 0.006);
    b.add(new THREE.BoxGeometry(0.009, 0.012, 0.006), '#c9ccc4', byTrunk, { at: [0, y, z], stuff: 'metal' });
    b.add(new THREE.CapsuleGeometry(0.0034, 0.016, 3, 6), dark, byTrunk, { at: [0.001, y - 0.017, z + 0.001], rot: [0.12, 0, 0.1] });
  };

  if (top === 'camiseta') {
    b.ring(0.079, 0.0105, dark, 'chest', { at: [0, 1.434, 0.0], rot: [Math.PI / 2 + 0.2, 0, 0], scale: [1, 0.94, 1] });
    // Un tomate en el pecho, naturalmente: estampado, con su brillo y sus hojas.
    const print = (a0: number, y0: number, ra: number, ry: number, lift: number, wobble = 0) => grid(20, 4, (u, v) => {
      const q = u * TAU;
      const r = 1 - v;
      return on(a0 + Math.cos(q) * ra * r, y0 + Math.sin(q) * ry * r * (1 - wobble * Math.max(0, Math.sin(q)) ** 6), lift);
    }, undefined, { loop: true });
    b.add(print(0, 1.196, 0.36, 0.043, 0.0014, 0.14), '#c8472f', byTrunk, { top: '#dd6343' });
    for (const q of [-1.1, -0.55, 0, 0.55, 1.1]) b.add(lock([[0, 1.231], [q * 0.012, 1.238 - Math.abs(q) * 0.003], [q * 0.023, 1.236 - Math.abs(q) * 0.009]].map(([x, y]) => { const p = on(x! / 0.125, y!, 0.0035); return p; }), () => [0, 0, 1], 0.012, 0.0015, 0.7), '#4a7a4c', byTrunk);
    b.add(print(-0.17, 1.208, 0.045, 0.011, 0.003), '#f2a184', byTrunk);
    return;
  }

  if (top === 'cortavientos') {
    collar(0.089, 0.068, dark, paint, 0.016, 0.004);
    zip(hem + 0.01, 1.446, dark);
    // Bolsillos con cremallera en diagonal, a la altura de las manos.
    for (const k of [-1, 1]) {
      const path = [0, 0.33, 0.66, 1].map((t) => { const [a, y] = [k * lerp(0.72, 1.0, t), lerp(1.004, 0.912, t)]; return { p: on(a, y, 0.0008), n: [Math.sin(a), 0, Math.cos(a)] as Vec3 }; });
      b.add(band(path, 0.013, 0.0026, 10), dark, byTrunk);
      b.cord(path.map(({ p, n }) => [p[0] + n[0] * 0.003, p[1], p[2] + n[2] * 0.003] as Vec3), 0.0017, light, byTrunk, 1, {}, 4);
    }
    // La capucha, caída sobre la espalda y abierta por arriba.
    const hood = new Sculpt(5).of('tela');
    hood.limb([[-0.088, 1.428, 0.026], [-0.112, 1.424, -0.05], [-0.066, 1.398, -0.118], [0, 1.384, -0.136], [0.066, 1.398, -0.118], [0.112, 1.424, -0.05], [0.088, 1.428, 0.026]], [0.014, 0.034, 0.05, 0.056, 0.05, 0.034, 0.014], dark, { sides: 12, steps: 4, rough: 0.07, top: paint });
    hood.limb([[-0.084, 1.45, 0.03], [-0.106, 1.462, -0.04], [-0.062, 1.462, -0.1], [0, 1.458, -0.118], [0.062, 1.462, -0.1], [0.106, 1.462, -0.04], [0.084, 1.45, 0.03]], [0.008, 0.011, 0.012, 0.012, 0.012, 0.011, 0.008], paint, { sides: 7, steps: 4 });
    join(b, hood, 'chest');
    // Una insignia pequeña en el pecho: una cumbre.
    b.add(patch(on, [0.42, 0.62], [1.272, 1.302], 0.0022, 6, 5, 0.3), CREAM, byTrunk);
    for (const [a, w, h] of [[0.5, 0.05, 0.019], [0.55, 0.035, 0.013]] as const) b.add(patch((aa, y, l) => on(a + (aa - a) * (1 - (y - 1.277) / h), y, l), [a - w, a + w], [1.277, 1.277 + h * 0.96], 0.0036, 4, 4, 0.5), paint, byTrunk);
  } else if (top === 'forro') {
    collar(0.084, 0.076, light, dark, 0.014, 0.005);
    zip(1.24, 1.452, dark);
    b.add(patch(on, [0.38, 0.92], [1.226, 1.312], 0.0045), dark, byTrunk);
    b.add(patch(on, [0.36, 0.94], [1.292, 1.32], 0.0072, 10, 5, 0.3), paint, byTrunk);
    const [x, y, z] = on(0.65, 1.3, 0.011);
    b.ball(0.0055, BRASS, 'chest', { at: [x, y, z], scale: [1, 1, 0.5], stuff: 'metal' }, 8);
  } else if (top === 'cuadros') {
    b.of('cuadros');
    // Tapeta, cuello de camisa abierto y bolsillo con botón.
    const placket = Array.from({ length: 9 }, (_, i) => ({ p: on(0, lerp(hem + 0.006, 1.375, i / 8), 0.001), n: [0, 0.1, 1] as Vec3 }));
    b.add(band(placket, 0.034, 0.003, 26), shade(paint, -0.08), byTrunk);
    b.add(patch(on, [0.4, 0.86], [1.21, 1.29], 0.0035), paint, byTrunk);
    b.add(patch(on, [0.39, 0.87], [1.272, 1.296], 0.0062, 10, 5, 0.3), shade(paint, -0.12), byTrunk);
    for (const k of [-1, 1]) {
      b.add(grid(12, 6, (u, v) => {
        // Cada pala nace en la nuca, da la vuelta al cuello y acaba en pico.
        const a = k * lerp(Math.PI, 0.3, u);
        const drop = v * (0.034 + 0.03 * u ** 3);
        const r = 0.083 + v * 0.02 + 0.006 * Math.sin(v * Math.PI);
        return [Math.sin(a) * r, 1.462 - drop - 0.022 * u ** 2, Math.cos(a) * r * 0.95 - 0.002 + 0.01 * u];
      }, undefined, { flip: k < 0 }), shade(paint, -0.05), 'chest');
      b.add(grid(12, 3, (u, v) => { const a = k * lerp(Math.PI, 0.3, u); return [Math.sin(a) * (0.083 - v * 0.012), 1.462 - 0.022 * u ** 2 - v * 0.05, Math.cos(a) * (0.083 - v * 0.012) * 0.95 - 0.002 + 0.01 * u]; }, undefined, { flip: k > 0 }), dark, 'chest');
    }
    b.of('tela');
    for (const y of [1.345, 1.262, 1.18, 1.098, 1.016, 0.934]) {
      const [, yy, z] = on(0, y, 0.0045);
      b.ball(0.0062, CREAM, byTrunk as never, { at: [0, yy, z], scale: [1, 1, 0.45] }, 9);
    }
    { const [x, y, z] = on(0.63, 1.279, 0.007); b.ball(0.0052, CREAM, 'chest', { at: [x, y, z], scale: [1, 1, 0.5] }, 8); }
    b.ball(0.05, skin, 'chest', { at: [0, 1.402, 0.05], scale: [0.72, 0.9, 0.62], stuff: 'piel' }, 12);
  } else {
    collar(0.093, 0.062, paint, dark, 0.012, 0.004);
    zip(hem + 0.012, 1.446, shade(paint, 0.35));
    for (const k of [-1, 1]) {
      const path = [0, 0.5, 1].map((t) => { const [a, y] = [k * lerp(0.7, 0.86, t), lerp(1.05, 0.965, t)]; return { p: on(a, y, 0.003), n: [Math.sin(a), 0, Math.cos(a)] as Vec3 }; });
      b.add(band(path, 0.012, 0.004, 10), dark, byTrunk);
    }
  }
}

/* ------------------------------------------------------------------ */
/* Brazos y manos                                                       */
/* ------------------------------------------------------------------ */

function arm(b: Body<Joint>, look: Look, side: 'L' | 'R', k: 1 | -1, paint: string, skin: string, girth: number): void {
  const [armBone, fore, hand, fingers, tips, thumb] = ['arm', 'fore', 'hand', 'fingers', 'tips', 'thumb'].map((n) => `${n}${side}`) as [Joint, Joint, Joint, Joint, Joint, Joint];
  const w = 1 + (girth - 1) * 0.8;
  const { top } = look;
  // El chaleco se lleva sobre una camiseta clara de manga larga.
  const cloth = top === 'chaleco' ? '#e8dcc0' : paint;
  const dark = shade(cloth, -0.3);
  const dark2 = shade(paint, -0.18);
  const upper = top === 'cortavientos' ? shade(paint, -0.3) : top === 'forro' ? shade(paint, 0.42) : cloth;
  const slim = top === 'chaleco' ? 0.9 : 1;
  const grip = (p: THREE.Vector3): Grip<Joint> => {
    if (p.y > 1.33) { const t = smooth(1.35, 1.44, p.y) * 0.5; return [[armBone, 1 - t], ['chest', t]]; }
    return between(p.y, ELBOW_Y, 0.055, fore, armBone);
  };
  /** `a` va de delante hacia fuera: así los pliegues salen iguales en los dos brazos. */
  const sleeve = (keys: Keys, folds: number): Surface => (a, y, lift = 0) => {
    const inner = Math.max(0, 0.3 + Math.cos(a) * 0.7);
    let fold = 0.0062 * Math.sin((y - ELBOW_Y) * 135 + Math.cos(a) * 1.6 + Math.sin(a) * 0.8) * g(y - ELBOW_Y, 0.038) * inner;
    fold += 0.0042 * Math.sin(y * 104 + a * 1.4) * g(y - 0.94, 0.03);
    fold += 0.003 * Math.sin(y * 62 - Math.abs(a) * 2.6) * g(y - 1.3, 0.05);
    const r = (track(keys, y) + fold * folds + lift) * w;
    const lean = -0.044 * smooth(1.37, 1.44, y);
    return [k * (SHOULDER_X + lean + Math.sin(a) * r), y, Math.cos(a) * r * 1.02 - 0.005 * g(y - ELBOW_Y, 0.06)];
  };
  const tube = (on: Surface, from: number, to: number, paintOf: THREE.ColorRepresentation, rows: number, nu = 20) =>
    b.add(grid(nu, rows, (u, v) => on((u - 0.5) * TAU, lerp(from, to, v)), undefined, { loop: true, flip: k < 0 }), paintOf, grip);
  const ring = (on: Surface, y: number, color: string, radius = 0.0016) =>
    b.cord(Array.from({ length: 19 }, (_, i) => on((i / 18 - 0.5) * TAU, y, 0.0008)), radius, color, grip, 1, {}, 3, 1);

  b.of(top === 'cuadros' ? 'cuadros' : 'tela');
  if (top === 'camiseta') {
    const short = sleeve([[1.2, 0.068], [1.24, 0.068], [1.32, 0.067], [1.38, 0.063], [1.415, 0.049], [1.442, 0.012]], 0.8);
    tube(short, 1.216, 1.442, paint, 16);
    // Bajo de la manga, vuelto hacia dentro.
    b.add(grid(20, 2, (u, v) => short((u - 0.5) * TAU, [1.216, 1.214, 1.25][Math.round(v * 2)]!, [0, -0.008, -0.02][Math.round(v * 2)]!), undefined, { loop: true, flip: k > 0 }), shade(paint, -0.4), grip);
    ring(short, 1.232, shade(paint, -0.3));
    b.of('piel');
    const bare: Surface = (a, y) => {
      const r = track([[0.86, 0.0255], [0.93, 0.031], [1.03, 0.041], [1.085, 0.0385], [ELBOW_Y, 0.0365], [1.18, 0.043], [1.3, 0.043]], y) * w;
      return [k * (SHOULDER_X + Math.sin(a) * r), y, Math.cos(a) * r - 0.004 * g(y - ELBOW_Y, 0.03) + 0.004 * g(y - 1.2, 0.05)];
    };
    tube(bare, WRIST_Y - 0.012, 1.3, skin, 20, 16);
  } else {
    const on = sleeve([[0.868, 0.041], [0.9, 0.045], [0.945, 0.0505], [1.02, 0.0535], [1.08, 0.0545], [ELBOW_Y, 0.0555], [1.17, 0.058], [1.25, 0.063], [1.32, 0.067], [1.38, 0.063], [1.415, 0.049], [1.442, 0.012]].map(([y, r]) => [y!, y! < 1.36 ? r! * slim : r!] as const), top === 'forro' ? 0.65 : 1);
    if (upper !== cloth) {
      tube(on, 0.9, 1.252, cloth, 28);
      tube(on, 1.252, 1.442, upper, 12);
      ring(on, 1.252, top === 'cortavientos' ? shade(paint, 0.42) : shade(paint, -0.3), 0.0024);
    } else if (top === 'chaleco') {
      // El chaleco tapa el hombro y remata la sisa con un ribete.
      tube(on, 0.9, 1.4, cloth, 34);
      tube((a, y, lift = 0) => on(a, y, lift + 0.005), 1.392, 1.442, paint, 5);
      b.cord(Array.from({ length: 15 }, (_, i) => on((i / 14 - 0.5) * TAU, 1.392, 0.004)), 0.0055, dark2, grip, 1, {}, 6, 2);
    } else tube(on, 0.9, 1.442, cloth, 40);
    b.of('tela');
    // Puño: elástico, o con su trabilla de velcro.
    const cuff = top === 'forro' ? shade(paint, 0.42) : dark;
    const ribs = top === 'cortavientos' ? 0 : 0.0011;
    b.add(grid(26, 5, (u, v) => {
      const a = (u - 0.5) * TAU;
      const j = Math.round(v * 5);
      return on(a, [0.905, 0.898, 0.868, 0.864, 0.872, 0.9][j]!, [0.0005, 0.0035, 0.0025, -0.004, -0.011, -0.018][j]! + (j < 3 ? ribs * Math.cos(a * 13) : 0));
    }, (_u, v) => (v > 0.7 ? INKY : cuff), { loop: true, flip: k > 0 }), '#ffffff', fore);
    if (top === 'cortavientos') b.add(patch(on, [0.5, 1.75], [0.874, 0.892], 0.0062, 8, 4, 0.3, k < 0), shade(paint, -0.12), fore);
  }

  // Mano: palma, cuatro dedos con sus dos falanges y el pulgar por delante.
  b.of('piel');
  const x = k * SHOULDER_X;
  const y = WRIST_Y;
  const warm = hex(new THREE.Color(skin).lerp(new THREE.Color('#c4503c'), 0.22));
  const palm = [
    { at: y + 0.024, r: [0.0215, 0.0265], paint: skin, grip: hand }, { at: y - 0.004, r: [0.0205, 0.029] }, { at: y - 0.03, r: [0.0205, 0.0375], off: [0, 0.002] }, { at: y - 0.056, r: [0.0185, 0.0395], off: [0, 0.001] }, { at: y - 0.073, r: [0.0145, 0.0375] }, { at: y - 0.083, r: [0.008, 0.032] },
  ] as Ring<Joint>[];
  b.loft(palm, { at: [x, 0, 0], sides: 16, detail: 1, shape: (p, _f, a) => { if (p.y < y - 0.05) p.y -= 0.004 * Math.cos((Math.sin(a) * 3.5) * Math.PI); } });
  [[0.0265, 0.057, 0.0091], [0.009, 0.064, 0.0095], [-0.0085, 0.06, 0.0091], [-0.0248, 0.048, 0.0079]].forEach(([z, long, r]) => {
    const top0 = KNUCKLE_Y + 0.008;
    const mid = KNUCKLE_Y - 0.029;
    const end = KNUCKLE_Y + 0.004 - long!;
    b.loft([
      { at: top0, r: r! * 0.95, off: [0, z!], paint: skin, grip: hand }, { at: KNUCKLE_Y - 0.004, r: r! * 1.04, off: [0, z! * 1.02], grip: [[hand, 0.4], [fingers, 0.6]] }, { at: lerp(KNUCKLE_Y, mid, 0.55), r: r! * 0.93, off: [0, z! * 1.05], grip: fingers },
      { at: mid, r: r! * 0.98, off: [0, z! * 1.07], grip: [[fingers, 0.5], [tips, 0.5]] }, { at: lerp(mid, end, 0.55), r: r! * 0.88, off: [0, z! * 1.07], paint: warm, grip: tips }, { at: end + 0.005, r: r! * 0.7, off: [0, z! * 1.07] }, { at: end, r: r! * 0.25, off: [0, z! * 1.07] },
    ], { at: [x, 0, 0], sides: 8, detail: 1 });
  });
  const pulgar = new Sculpt(2).of('piel');
  pulgar.limb([[x - k * 0.004, y - 0.016, 0.018], [x - k * 0.01, y - 0.036, 0.036], [x - k * 0.014, y - 0.058, 0.047], [x - k * 0.015, y - 0.077, 0.05]], [0.0125, 0.0125, 0.0105, 0.0072], skin, { sides: 9, steps: 3 });
  join(b, pulgar, (p) => { const t = smooth(y - 0.018, y - 0.04, p.y); return [[hand, 1 - t], [thumb, t]]; });
}

/* ------------------------------------------------------------------ */
/* Piernas y botas                                                      */
/* ------------------------------------------------------------------ */

function leg(b: Body<Joint>, look: Look, side: 'L' | 'R', k: 1 | -1, paint: string, boots: string, skin: string, girth: number): void {
  const [thigh, shin, foot, toe] = ['thigh', 'shin', 'foot', 'toe'].map((n) => `${n}${side}`) as [Joint, Joint, Joint, Joint];
  const w = 1 + (girth - 1) * 0.75;
  // La cadera engorda o adelgaza tanto como la prenda que la tapa.
  const hip = 1 + (girth - 1) * 1.5;
  const grip = (p: THREE.Vector3): Grip<Joint> => (p.y > 0.72 ? between(p.y, 0.87, 0.07, thigh, 'hips') : between(p.y, KNEE_Y, 0.075, shin, thigh));
  const dark = shade(paint, -0.32);
  const short = look.legs === 'corto';
  const zipOff = look.legs === 'desmontable';
  const low = zipOff ? shade(paint, 0.16) : paint;

  const widths: Keys = short
    ? [[0.515, 0.0945], [0.56, 0.093], [0.62, 0.091], [0.74, 0.093], [0.84, 0.099], [0.91, 0.103], [0.97, 0.098], [1.0, 0.09]]
    : [[0.165, 0.0655], [0.2, 0.0655], [0.29, 0.0665], [0.4, 0.069], [KNEE_Y, 0.072], [0.54, 0.0745], [0.62, 0.079], [0.74, 0.0895], [0.84, 0.098], [0.91, 0.102], [0.97, 0.097], [1.0, 0.09]];
  const on: Surface = (a, y, lift = 0) => {
    const back = Math.max(0, 0.25 - Math.cos(a) * 0.75);
    let fold = 0.0058 * Math.sin((y - KNEE_Y) * 120 + Math.cos(a) * 1.8) * g(y - KNEE_Y, 0.042) * back;
    fold += 0.0024 * Math.sin((y - KNEE_Y) * 90 + a * 2) * g(y - KNEE_Y - 0.03, 0.05) * (1 - back);
    fold += 0.0062 * Math.sin(y * 108 + a * 1.2 + k) * g(y - 0.225, 0.038) * (0.6 + 0.4 * Math.cos(a));
    // Tirones desde la ingle.
    fold += 0.0045 * Math.sin((y - 0.82) * 80 + Math.abs(a) * 2.4) * g(y - 0.8, 0.05) * Math.max(0, Math.cos(a)) * smooth(0.4, -0.4, Math.sin(a));
    if (short) fold = 0.004 * Math.sin(a * 5 + y * 14) * smooth(0.62, 0.52, y) + 0.003 * Math.sin((y - 0.8) * 80 + Math.abs(a) * 2.4) * g(y - 0.8, 0.05);
    const wide = lerp(w, hip, smooth(0.8, 0.92, y));
    const r = track(widths, y) * wide + fold + lift;
    const inside = -0.05 * smooth(0.86, 1.0, y);
    const calf = 0.006 * g(y - 0.33, 0.07) - 0.006 * g(y - 0.53, 0.09);
    return [k * (HIP_X + inside + Math.sin(a) * r), y, Math.cos(a) * r * 1.04 - calf - 0.004 * smooth(0.8, 0.92, y)];
  };
  const tube = (from: number, to: number, color: THREE.ColorRepresentation, rows: number) =>
    b.add(grid(22, rows, (u, v) => on((u - 0.5) * TAU, lerp(from, to, v)), (u, v) => blend(color, '#1c2230', 0.1 * Math.sin((u - 0.5) * TAU) ** 2 + 0.06 * (1 - v)), { loop: true, flip: k < 0 }), '#ffffff', grip);
  const stitch = (path: readonly (readonly [number, number])[], color = dark, radius = 0.0015) => b.cord(path.map(([a, y]) => on(a, y, 0.0006)), radius, color, grip, 1, {}, 3, 1);
  const hoop = (y: number, color = dark, radius = 0.0015) => stitch(Array.from({ length: 23 }, (_, i) => [(i / 22 - 0.5) * TAU, y] as const), color, radius);
  const turnUp = (y: number) => b.add(grid(26, 3, (u, v) => on((u - 0.5) * TAU, y + [0.004, -0.002, 0, 0.04][Math.round(v * 3)]!, [0.0012, -0.002, -0.012, -0.018][Math.round(v * 3)]!), undefined, { loop: true, flip: k > 0 }), dark, grip);

  b.of('tela');
  if (short) {
    tube(0.515, 1.0, paint, 26);
    turnUp(0.515);
    hoop(0.532);
  } else {
    if (zipOff) {
      tube(0.165, 0.572, low, 28);
      tube(0.572, 1.0, paint, 24);
      hoop(0.572, dark, 0.004);
      hoop(0.572, '#c9ccc4', 0.0019);
    } else tube(0.165, 1.0, paint, 42);
    turnUp(0.165);
    hoop(0.186);
    // Rodilla preformada, con sus pinzas.
    stitch([[-0.95, 0.525], [-0.45, 0.545], [0, 0.55], [0.45, 0.545], [0.95, 0.525]]);
    stitch([[-0.95, 0.385], [-0.45, 0.372], [0, 0.368], [0.45, 0.372], [0.95, 0.385]]);
  }
  // Costura de fuera, bolsillo de fuelle con tapa y bolsillo de atrás.
  stitch(Array.from({ length: 13 }, (_, i) => [Math.PI / 2, lerp(short ? 0.53 : 0.18, 0.95, i / 12)] as const));
  b.add(patch(on, [1.12, 2.2], [0.625, 0.742], 0.0105, 12, 9, 0.14, k < 0), low === paint ? shade(paint, -0.1) : paint, grip);
  b.add(patch(on, [1.07, 2.25], [0.716, 0.758], 0.0145, 12, 5, 0.26, k < 0), dark, grip);
  { const [x, y, z] = on(1.66, 0.73, 0.0155); b.ball(0.0056, BRASS, grip as never, { at: [x, y, z], scale: [0.5, 1, 1], stuff: 'metal' }, 8); }
  b.add(patch(on, [2.35, 3.35], [0.845, 0.93], 0.0035, 8, 7, 0.16, k < 0), shade(paint, -0.12), grip);

  if (short) {
    b.of('piel');
    const bare = (a: number, y: number): Vec3 => {
      const r = track([[0.2, 0.0385], [0.27, 0.05], [0.345, 0.0575], [0.42, 0.0505], [KNEE_Y, 0.0545], [0.53, 0.0605], [0.62, 0.068]], y) * w;
      return [k * (HIP_X + Math.sin(a) * r), y, Math.cos(a) * r - track([[0.2, 0.002], [0.345, 0.012], [0.42, 0.001], [0.62, -0.004]], y) + 0.007 * g(a, 0.6) * g(y - KNEE_Y, 0.022)];
    };
    b.add(grid(20, 26, (u, v) => bare((u - 0.5) * TAU, lerp(0.2, 0.62, v)), (u, v) => blend(skin, '#c4503c', 0.16 * g((u - 0.5) * TAU, 0.7) * g(lerp(0.2, 0.62, v) - KNEE_Y, 0.03)), { loop: true, flip: k < 0 }), '#ffffff', grip);
  }
  // Calcetín de lana, con su acanalado y su raya.
  const tall = short ? 0.292 : 0.222;
  const thick = short ? 0.0545 : 0.049;
  b.of('tela').add(grid(28, 9, (u, v) => {
    const a = (u - 0.5) * TAU;
    const y = lerp(0.14, tall, clamp(v * 9 / 8, 0, 1));
    const r = v > 0.95 ? thick * w - 0.014 : (lerp(0.045, thick, smooth(0.15, 0.2, y)) * w + 0.0012 * Math.cos(a * 14) + 0.002 * Math.sin(y * 170) * smooth(0.26, 0.2, y));
    return [k * HIP_X + k * Math.sin(a) * r, y, Math.cos(a) * r - 0.006];
  }, (_u, v) => (v > 0.62 && v < 0.78 ? '#c04a32' : '#efe6d2'), { loop: true, flip: k < 0 }), '#ffffff', grip);

  boot(b, k, foot, toe, boots);
}

/** Bota de monte: suela con tacos, puntera de goma, lengüeta, cordones y caña acolchada. */
function boot(b: Body<Joint>, k: 1 | -1, foot: Joint, toe: Joint, paint: string): void {
  const at: Vec3 = [k * HIP_X, 0, 0];
  const mid = shade(paint, -0.22);
  const light = shade(paint, 0.2);
  const rubber = '#33302f';
  const step = (z: number): Grip<Joint> => { const t = smooth(0.08, 0.15, z); return [[foot, 1 - t], [toe, t]]; };
  const byStep = (p: THREE.Vector3) => step(p.z);
  const part = (z: number, rx: number, ry: number, y: number, color: string, square = 2.4): Ring<Joint> => ({ at: z, r: [rx, ry], off: [0, y], paint: color, square, grip: step(z) });

  // Caña: acolchada en rollos, más alta por detrás.
  b.loft([
    { at: 0.05, r: [0.046, 0.056], off: [0, 0.002], paint, grip: foot }, { at: 0.1, r: [0.047, 0.056], off: [0, 0.002] }, { at: 0.132, r: [0.0485, 0.0565], off: [0, 0] }, { at: 0.15, r: [0.0535, 0.0615], off: [0, -0.002], paint: mid }, { at: 0.166, r: [0.0505, 0.0585], off: [0, -0.003] },
    { at: 0.182, r: [0.0565, 0.0645], off: [0, -0.004] }, { at: 0.197, r: [0.0545, 0.0625], off: [0, -0.005] }, { at: 0.2, r: [0.046, 0.053], off: [0, -0.005] }, { at: 0.186, r: [0.04, 0.045], off: [0, -0.004], paint: shade(paint, -0.5) },
  ], { at, sides: 16, detail: 1, stuff: 'cuero', open: true, shape: (p) => { if (p.y > 0.12) p.y -= (p.z + 0.01) * 0.2 * smooth(0.12, 0.2, p.y); } });
  // Empeine, con la arruga donde dobla el pie.
  b.loft([
    part(-0.084, 0.004, 0.004, 0.056, paint), part(-0.077, 0.034, 0.036, 0.058, paint), part(-0.045, 0.0465, 0.05, 0.064, paint), part(0, 0.0475, 0.054, 0.07, paint), part(0.045, 0.0475, 0.047, 0.064, paint), part(0.085, 0.0495, 0.0385, 0.055, paint),
    part(0.13, 0.0525, 0.0335, 0.049, paint), part(0.165, 0.048, 0.031, 0.046, paint), part(0.188, 0.034, 0.024, 0.041, paint), part(0.2, 0.004, 0.004, 0.036, paint),
  ], {
    axis: 'z', at, sides: 18, detail: 2, stuff: 'cuero',
    shape: (p) => { if (p.y > 0.05) p.y -= 0.0024 * Math.sin((p.z - 0.1) * 210) * g(p.z - 0.112, 0.022); },
    // Refuerzos cosidos: puntera, talón y la cinta que baja del cordón.
    dye: (p, c) => {
      const x = Math.abs(p.x - k * HIP_X);
      if (p.z > 0.142 + x * 0.35 || p.z < -0.048 + (p.y - 0.03) * 0.25) c.set(mid);
      else if (p.y < 0.04) c.set(shade(paint, -0.34));
      else c.lerp(new THREE.Color(light), smooth(0.07, 0.1, p.y) * 0.35);
    },
  });
  // Tira de goma y suela: el dibujo se marca por debajo y por el canto.
  b.loft([
    part(-0.09, 0.004, 0.012, 0.018, rubber, 5), part(-0.085, 0.036, 0.015, 0.018, rubber, 5), part(-0.045, 0.0495, 0.0165, 0.019, rubber, 5), part(0.02, 0.0455, 0.015, 0.02, rubber, 5), part(0.09, 0.055, 0.0155, 0.019, rubber, 5),
    part(0.15, 0.054, 0.0165, 0.02, rubber, 5), part(0.19, 0.037, 0.0165, 0.023, rubber, 4), part(0.208, 0.004, 0.01, 0.027, rubber, 4),
  ], {
    axis: 'z', at, sides: 14, detail: 4, stuff: 'liso',
    shape: (p) => { const cut = Math.sin(p.z * 210) > 0.25 || Math.abs(p.z + 0.012) < 0.012; if (cut && p.y < 0.012) p.y += 0.0075; },
  });
  b.loft([
    part(-0.088, 0.004, 0.0035, 0.034, '#dccba4', 3), part(-0.083, 0.036, 0.004, 0.034, '#dccba4', 3), part(-0.045, 0.0505, 0.0042, 0.035, '#dccba4', 3), part(0.02, 0.0482, 0.0042, 0.0355, '#dccba4', 3), part(0.09, 0.0555, 0.0042, 0.035, '#dccba4', 3),
    part(0.15, 0.0545, 0.0042, 0.0365, '#dccba4', 3), part(0.19, 0.037, 0.004, 0.039, '#dccba4', 3), part(0.2065, 0.004, 0.003, 0.04, '#dccba4', 3),
  ], { axis: 'z', at, sides: 12, detail: 1, stuff: 'cuero' });
  const s = new Sculpt(4).of('cuero');
  const x = k * HIP_X;
  // Lengüeta, tirador del talón y pespuntes.
  s.limb([[x, 0.1, 0.066], [x, 0.142, 0.052], [x, 0.18, 0.05], [x, 0.214, 0.057]], [0.012, 0.013, 0.013, 0.007], light, { sides: 8, steps: 3, scale: [1, 1, 1] });
  s.limb([[x, 0.178, -0.067], [x, 0.208, -0.078], [x, 0.21, -0.067]], [0.005, 0.0045, 0.005], mid, { sides: 6, steps: 3 });
  // Cordones cruzados por seis pares de ojales, y la lazada.
  const holes = [[0.0905, 0.112], [0.1, 0.094], [0.1125, 0.078], [0.1275, 0.066], [0.148, 0.0605], [0.168, 0.0595]] as const;
  s.of('tela');
  holes.forEach(([y, z], i) => {
    const wide = 0.017 + i * 0.0011;
    for (const q of [-1, 1]) {
      s.ball(0.0038, BRASS, { at: [x + q * (wide + 0.003), y - 0.002, z - 0.003], stuff: 'metal' }, 5);
      const next = holes[i + 1];
      if (next) s.limb([[x + q * wide, y, z], [x, (y + next[0]) / 2 + 0.005, (z + next[1]) / 2 + 0.006], [x - q * (wide + 0.001), next[0], next[1]]], [0.0027, 0.0027, 0.0027], '#e9d9ad', { sides: 4, steps: 1 });
    }
  });
  for (const q of [-1, 1]) {
    s.limb([[x, 0.17, 0.066], [x + q * 0.017, 0.177, 0.073], [x + q * 0.03, 0.163, 0.069], [x + q * 0.016, 0.158, 0.069], [x, 0.169, 0.067]], [0.0025, 0.0025, 0.0025, 0.0025, 0.0025], '#e9d9ad', { sides: 5, steps: 3 });
    s.limb([[x, 0.168, 0.067], [x + q * 0.012, 0.15, 0.074], [x + q * 0.019, 0.132, 0.073]], [0.0024, 0.0024, 0.0022], '#e9d9ad', { sides: 5, steps: 2 });
  }
  join(b, s, byStep);
}

/* ------------------------------------------------------------------ */
/* Cabeza                                                               */
/* ------------------------------------------------------------------ */

/** Por encima de la frente la cabeza es media esfera; por debajo se estrecha hasta la barbilla. */
const CROWN = 1.655;
const RISE = 0.15;
const CHIN = 1.46;
const JAW: readonly (readonly [y: number, rx: number, rz: number, z: number])[] = [
  [CHIN, 0.01, 0.012, 0.05], [1.468, 0.044, 0.045, 0.045], [1.485, 0.07, 0.078, 0.034], [1.515, 0.094, 0.106, 0.02], [1.555, 0.112, 0.127, 0.009], [1.6, 0.1225, 0.1365, 0.002], [CROWN, 0.128, 0.142, -0.002],
];
const JAW_X = column(JAW, 1);
const JAW_Z = column(JAW, 2);
const JAW_O = column(JAW, 3);
interface Slice { h: number; rx: number; rz: number; z: number }
/** Corte de la cabeza: `v` es 0 en la frente, sube hasta la coronilla en π/2 y baja en negativo. */
function slice(v: number): Slice {
  if (v >= 0) return { h: CROWN + RISE * Math.sin(v), rx: 0.128 * Math.cos(v), rz: 0.142 * Math.cos(v), z: -0.002 - 0.006 * Math.sin(v) };
  const h = Math.max(CHIN, CROWN + RISE * v);
  return { h, rx: track(JAW_X, h), rz: track(JAW_Z, h), z: track(JAW_O, h) };
}
const level = (h: number) => (h > CROWN ? Math.asin(Math.min(1, (h - CROWN) / RISE)) : (h - CROWN) / RISE);

const NOSE: Keys = [[1.57, 0], [1.58, 0.0075], [1.591, 0.0205], [1.602, 0.0235], [1.613, 0.017], [1.629, 0.0075], [1.648, 0.0025], [1.672, 0]];
const NOSE_WIDE: Keys = [[1.572, 0.0155], [1.592, 0.0172], [1.604, 0.0168], [1.622, 0.013], [1.66, 0.014]];
/** Lo que se aparta la cara de la forma básica: nariz, cuencas, pómulos, labios y barbilla. */
function relief(x: number, h: number, front: number): number {
  if (front <= 0) return 0;
  const at = (cx: number, cy: number, sx: number, sy: number) => g(Math.abs(x) - cx, sx) * g(h - cy, sy);
  const wide = track(NOSE_WIDE, h);
  let d = (h > 1.57 && h < 1.672 ? track(NOSE, h) : 0) * Math.exp(-((Math.abs(x) / wide) ** 2.5) * 0.85);
  d += 0.0036 * at(0.0145, 1.592, 0.0066, 0.0075);
  d -= 0.0034 * at(0.048, 1.632, 0.023, 0.017);
  d += 0.0022 * at(0.046, 1.662, 0.03, 0.01);
  d += 0.0068 * at(0.064, 1.583, 0.022, 0.018);
  d += 0.0036 * at(0, 1.552, 0.024, 0.012) + 0.0022 * at(0, 1.5385, 0.016, 0.0048);
  d += 0.0062 * at(0, 1.486, 0.02, 0.014);
  return d * smooth(0, 0.4, front);
}
/** Un punto separado `t` de la piel, a `a` radianes del frente. */
function onHead(a: number, v: number, t: number, fall = 0): Vec3 {
  const s = slice(v);
  const e = slice(v + 0.04);
  const slope = Math.atan2(s.rx - e.rx, e.h - s.h);
  const [out, up] = [Math.cos(slope) * t, Math.sin(slope) * t];
  // El pelo largo no sigue la mandíbula: cae a plomo desde la sien.
  const rx = v < 0 ? s.rx + (0.128 - s.rx) * fall : s.rx;
  const rz = v < 0 ? s.rz + (0.142 - s.rz) * fall : s.rz;
  return [Math.sin(a) * (rx + out), s.h + up * (1 - fall * 0.9), s.z * (1 - fall) + Math.cos(a) * (rz + out)];
}
/** Punto de la cara a `x` del centro y altura `h`, con su relieve. */
function onFace(x: number, h: number, t: number): Vec3 {
  const { rx, rz, z } = slice(level(h));
  const a = Math.asin(clamp(x / rx, -1, 1));
  return [x + Math.sin(a) * t, h, z + Math.cos(a) * (rz + t + relief(x, h, Math.cos(a)))];
}

/** Capa sobre la cabeza entre dos alturas que cambian al dar la vuelta, con el borde metido hacia dentro. */
function shell(from: (a: number) => number, to: (a: number) => number, thick: (a: number, v: number) => number, paint: (a: number, v: number, f: number) => THREE.ColorRepresentation, { around = Math.PI, columns = 56, rows = 14, fall = 0 } = {}): THREE.BufferGeometry {
  const spot = (u: number, w: number) => {
    const a = (u * 2 - 1) * around;
    const [v0, v1] = [level(from(a)), level(to(a))];
    const closed = v1 > 1.5;
    const r = Math.round(w * rows);
    const f = clamp((r - 1) / (rows - (closed ? 1 : 2)), 0, 1);
    return { a, v: v0 + (v1 - v0) * f, f, closed, buried: r === 0 || (!closed && r === rows) };
  };
  return grid(columns, rows, (u, w) => {
    const { a, v, f, closed, buried } = spot(u, w);
    const edge = Math.min(1, 0.55 + f * 6, closed ? 1 : 0.55 + (1 - f) * 6);
    return onHead(a, v, buried ? -0.02 : thick(a, v) * edge, fall);
  }, (u, w) => { const { a, v, f } = spot(u, w); return paint(a, v, f); }, { loop: around === Math.PI });
}

/** Hacia fuera de la cabeza. */
const outward = (p: Vec3): Vec3 => [p[0] / 0.016, (p[1] - 1.63) / 0.024, (p[2] + 0.004) / 0.02];

function head(b: Body<Joint>, look: Look, skin: string, hair: string): void {
  const rosy = hex(new THREE.Color(skin).lerp(new THREE.Color('#c4503c'), 0.42));
  const deep = shade(skin, -0.2);
  const ink = shade(skin, -0.62);
  const brow = shade(hair, look.hairColor > 3 ? -0.34 : -0.05);
  b.of('piel');
  b.loft([
    { at: 1.375, r: [0.07, 0.066], paint: deep, grip: 'chest' }, { at: 1.42, r: [0.055, 0.056], off: [0, -0.002], grip: 'neck' }, { at: 1.465, r: [0.05, 0.054], off: [0, 0], paint: deep, grip: 'neck' }, { at: 1.53, r: 0.056, off: [0, -0.012], paint: skin, grip: 'head' },
  ], { sides: 18, stuff: 'piel' });

  // Más puntos por delante, donde está la cara.
  const turn = (u: number) => { const x = u * 2 - 1; return Math.PI * (x * 0.42 + Math.sign(x) * Math.abs(x) ** 2.6 * 0.58); };
  const low = level(CHIN);
  const rise = (w: number) => (w < 0.72 ? lerp(low, 0.06, w / 0.72) : lerp(0.06, Math.PI / 2, (w - 0.72) / 0.28));
  const face = (u: number, w: number): Vec3 => {
    const [a, v] = [turn(u), rise(w)];
    const s = slice(v);
    const x = Math.sin(a) * s.rx;
    const d = relief(x, s.h, Math.cos(a));
    return [x + Math.sin(a) * d * 0.4, s.h, s.z + Math.cos(a) * s.rz + d];
  };
  b.add(grid(56, 56, face, (u, w) => {
    const [x, h, z] = face(u, w);
    const near = z > 0 ? 1 : 0;
    const cheek = g(Math.abs(x) - 0.07, 0.02) * g(h - 1.582, 0.015);
    const nose = g(x, 0.014) * g(h - 1.6, 0.011);
    const lip = g(x, 0.017) * g(h - 1.5395, 0.0042);
    const hollow = g(Math.abs(x) - 0.047, 0.019) * g(h - 1.644, 0.009);
    const under = smooth(1.5, 1.468, h);
    let c = blend(skin, rosy, near * (cheek * 0.85 + nose * 0.6 + lip * 0.7));
    c = blend(c, deep, near * hollow * 0.18 + under * 0.6);
    return c;
  }, { loop: true }), '#ffffff', 'head');

  for (const k of [-1, 1]) {
    // Oreja: cuenco, borde y lóbulo.
    const ear = new Sculpt(3).of('piel');
    ear.ball(0.024, blend(skin, rosy, 0.45), { scale: [0.34, 1.12, 0.74] }, 10)
      .limb([[k * 0.003, -0.026, 0.006], [k * 0.007, -0.014, -0.012], [k * 0.011, 0.008, -0.02], [k * 0.011, 0.028, -0.012], [k * 0.007, 0.032, 0.006], [k * 0.002, 0.02, 0.016]], [0.0085, 0.0065, 0.006, 0.006, 0.0055, 0.003], skin, { sides: 7, steps: 3 })
      .limb([[k * 0.004, -0.02, 0.012], [k * 0.007, -0.002, 0.012], [k * 0.004, 0.008, 0.016]], [0.005, 0.0045, 0.003], skin, { sides: 6, steps: 3 });
    b.add(ear.build({ shade: false }), skin, 'head', { at: [k * 0.1255, 1.604, -0.008], rot: [0.08, k * -0.32, k * -0.1] });

    // Ojo: globo hundido, iris, brillo y la línea de las pestañas.
    const cx = k * 0.0475;
    const eye = (r0: number, r1: number, dx: number, dy: number, lift: number) => grid(14, 4, (u, v) => {
      const a = u * TAU;
      const r = 1 - v;
      const y = Math.sin(a) * r1 * r;
      return onFace(cx + dx + Math.cos(a) * r0 * r, EYE_Y + dy + y * (y > 0 ? 1 : 0.86), lift + 0.0022 * (1 - r * r));
    }, undefined, { loop: true });
    b.of('liso');
    b.add(eye(0.0192, 0.0192, 0, 0, 0.0002), '#f7efe0', 'eyes');
    b.add(eye(0.0134, 0.0155, -k * 0.0014, 0, 0.0014), '#2a2220', 'gaze');
    b.add(eye(0.0092, 0.009, -k * 0.0014, -0.0044, 0.0022), '#5f3d29', 'gaze');
    b.add(eye(0.0066, 0.0082, -k * 0.0014, -0.0006, 0.003), '#17181c', 'gaze');
    b.add(eye(0.0038, 0.0043, 0.0036, 0.0066, 0.0044), '#ffffff', 'gaze', { stuff: 'luz' });
    const lash = [-1, -0.62, -0.2, 0.25, 0.7, 1.12].map((t) => {
      const x = cx + k * t * 0.0197;
      return onFace(x, EYE_Y + 0.0192 * Math.sqrt(Math.max(0, 1 - Math.min(1, Math.abs(t)) ** 2.3)) + (t > 1 ? 0.0028 : 0.0008), 0.0018);
    });
    b.cord(lash, 0.0024, '#2a2220', 'eyes', 1, {}, 5);
    // Ojos cerrados de gusto: escondidos bajo la piel hasta que hacen falta.
    b.cord([-1, -0.5, 0, 0.5, 1].map((t) => onFace(cx + t * 0.0175, EYE_Y - 0.004 + 0.0125 * (1 - t * t), 0.002)), 0.0026, '#2a2220', 'lids', 1, {}, 6);
    // Ceja con cuerpo: gruesa por dentro, afilada por fuera.
    b.of('pelo');
    const arch = [-1, -0.45, 0.15, 0.6, 1.05].map((t) => onFace(cx + k * t * 0.021 + k * 0.002, 1.6635 + 0.0052 * (1 - (t + 0.12) ** 2), 0.0014));
    b.add(lock(arch, (p) => [p[0] * 4, 0.1, p[2] * 8], 0.0112, 0.006, 0.75), brow, k > 0 ? 'browL' : 'browR');
  }

  // Sonrisa cerrada, con la comisura izquierda un poco más alta, y la boca abierta que la sustituye al reír o comer.
  b.of('liso');
  const mouthAt = (t: number) => { const x = t * 0.0285; return onFace(x, MOUTH_Y + t * t * 0.0088 + t * 0.0014 - 0.0018, 0.0008); };
  b.cord([-1, -0.72, -0.36, 0, 0.36, 0.72, 1.04].map(mouthAt), 0.0019, ink, 'smile', 1, {}, 6);
  for (const t of [-1, 1.04]) { const p = mouthAt(t); b.ball(0.0027, ink, 'smile', { at: [p[0], p[1] + 0.0006, p[2] - 0.0005], scale: [0.7, 1.15, 0.6] }, 6); }
  const open = (w: number, top: number, bottom: number, lift: number, y: number) => grid(18, 4, (u, v) => {
    const a = u * TAU;
    const r = 1 - v;
    const dy = Math.sin(a);
    return onFace(Math.cos(a) * w * r, y + dy * r * (dy > 0 ? top : bottom), lift);
  }, undefined, { loop: true });
  b.add(open(0.0225, 0.0055, 0.0225, 0.0012, MOUTH_Y + 0.001), '#4a1f22', 'mouth');
  b.add(open(0.0135, 0.007, 0.0065, 0.0022, MOUTH_Y - 0.0135), '#c9655a', 'mouth');
  b.add(open(0.0165, 0.0022, 0.0042, 0.0024, MOUTH_Y + 0.0022), '#f7efe0', 'mouth');
}

/** Cuánto se vencen hacia atrás gorros y cintas: dejan la frente a la vista. */
const tilt = (p: THREE.Vector3) => { p.y += (p.z + 0.005) * 0.15; };

function hairdo(b: Body<Joint>, look: Look, paint: string): void {
  const { hair, hat } = look;
  if (hair === 'cero') return;
  b.of('pelo');
  const light = shade(paint, 0.2);
  const dark = shade(paint, -0.26);
  // Bajo un gorro el pelo se aplasta.
  const crown = hat === 'no' || hat === 'cinta';
  const lid = (a: number) => level((hat === 'gorro' ? 1.694 : 1.712) + Math.cos(a) * 0.02);
  const press = (a: number, v: number, t: number) => (crown ? t : t * smooth(lid(a) + 0.1, lid(a) - 0.1, v) + 0.002);
  const top = () => CROWN + RISE;
  /** Vetas: mechones más claros y más oscuros que siguen la caída. */
  const strands = (a: number, v: number) => 0.5 + 0.5 * Math.sin(a * 17 + Math.sin(v * 3 + a * 2) * 1.6) * (0.6 + 0.4 * Math.sin(a * 41 + v * 5));
  const tint = (a: number, v: number, f: number) => blend(blend(paint, dark, 0.5 * smooth(0.3, 0, f)), light, 0.1 + 0.5 * strands(a, v) * smooth(-0.4, 1.0, v));
  const groove = (a: number, v: number) => 0.0042 * (strands(a, v) - 0.5);
  /** La línea del pelo: frente, sien, patilla, por encima de la oreja y nuca. */
  const line = (keys: Keys) => (a: number) => track(keys, Math.abs(a)) - Math.sin(a) * 0.012 * smooth(1, 0.4, Math.abs(a));
  const tress = (path: readonly (readonly [a: number, h: number, t: number])[], width: number, thick: number, color: string = paint, root = 0.5) => {
    b.add(lock(path.map(([a, h, t]) => onHead(a, level(h), press(a, level(h), t))), outward, width, thick, root), color, 'head', { top: light });
  };

  if (hair === 'melena') {
    b.add(shell(
      line([[0, 1.735], [0.5, 1.73], [0.82, 1.7], [1.05, 1.6], [1.22, 1.485], [1.6, 1.462], [Math.PI, 1.45]]), top,
      (a, v) => press(a, v, 0.021 + 0.016 * smooth(0.2, -0.8, v) - 0.014 * smooth(-1.1, -1.36, v)) + groove(a, v) * 1.5, tint, { fall: 1, rows: 20 },
    ), '#ffffff', 'head');
    // Puntas sueltas y dos mechones que enmarcan la cara.
    for (let i = 0; i < 13; i++) {
      const a = lerp(1.35, TAU - 1.35, i / 12);
      const s = Math.sin(a) * 0.15;
      const c = Math.cos(a) * 0.162;
      b.add(lock([[s, 1.52, c], [s * 1.03, 1.475, c * 1.03], [s * 0.99, 1.428 + 0.008 * Math.sin(i * 2.1), c * 0.99], [s * 0.88, 1.408 + 0.01 * Math.sin(i * 1.7), c * 0.9]], (p) => [p[0], 0, p[2]], 0.062, 0.017, 0.7), i % 3 ? paint : light, 'head', { top: paint });
    }
    for (const k of [-1, 1]) tress([[k * 0.3, 1.8, 0.012], [k * 0.5, 1.778, 0.022], [k * 0.86, 1.725, 0.026], [k * 1.08, 1.63, 0.028], [k * 1.1, 1.53, 0.026]], 0.06, 0.013, paint, 0.3);
  } else {
    const nape = { corto: 1.535, rizos: 1.535, coleta: 1.555, mono: 1.56, trenzas: 1.555 }[hair];
    const tight = hair === 'coleta' || hair === 'mono' || hair === 'trenzas';
    const thick = hair === 'corto' ? 0.014 : hair === 'rizos' ? 0.02 : 0.011;
    b.add(shell(
      line([[0, 1.74], [0.55, 1.742], [0.88, 1.718], [1.1, 1.645], [1.27, tight ? 1.632 : 1.592], [1.44, 1.626], [1.72, 1.64], [1.98, 1.6], [2.35, nape + 0.008], [Math.PI, nape]]), top,
      (a, v) => press(a, v, thick) + groove(a, v) * (tight ? 0.7 : 1), tint, { rows: 17 },
    ), '#ffffff', 'head');
    if (tight) {
      // Pelillos sueltos en la sien.
      for (const k of [-1, 1]) tress([[k * 0.95, 1.716, 0.01], [k * 1.1, 1.676, 0.014], [k * 1.2, 1.632, 0.016], [k * 1.14, 1.598, 0.014]], 0.013, 0.005);
    }
  }

  if (hair === 'corto') {
    if (crown) {
      // Un tupé con intención, a mechones vencidos hacia un lado.
      for (let i = 0; i < 8; i++) {
        const t = i / 7;
        const a0 = lerp(-0.86, 0.72, t);
        const lift = 0.024 + 0.022 * Math.sin(t * Math.PI);
        tress([[a0 - 0.16, 1.788 - Math.abs(t - 0.5) * 0.03, 0.012], [a0 - 0.02, 1.776 - Math.abs(t - 0.5) * 0.03, lift + 0.004], [a0 + 0.16, 1.757 - Math.abs(t - 0.5) * 0.02, lift], [a0 + 0.34, 1.737 + 0.004 * Math.sin(i * 2.3), 0.016 + 0.006 * Math.sin(i * 1.3)]], 0.05, 0.014, i % 3 === 1 ? dark : paint, 0.75);
      }
      for (let i = 0; i < 9; i++) {
        const a = i * 0.72 + 0.5;
        tress([[a, 1.797, 0.012], [a + 0.24, 1.786, 0.02], [a + 0.44, 1.762, 0.021], [a + 0.56, 1.735, 0.014]], 0.044, 0.01, i % 2 ? paint : dark, 0.8);
      }
    }
    for (const k of [-1, 1]) {
      tress([[k * 0.86, 1.74, 0.013], [k * 1.05, 1.69, 0.016], [k * 1.2, 1.635, 0.014], [k * 1.25, 1.588, 0.006]], 0.034, 0.008);
      for (let i = 0; i < 4; i++) tress([[k * (2 + i * 0.32), 1.645, 0.006], [k * (2.04 + i * 0.32), 1.585, 0.016], [k * (2.02 + i * 0.32), 1.55, 0.013], [k * (1.98 + i * 0.32), 1.524, 0.005]], 0.042, 0.008, i % 2 ? dark : paint, 0.8);
    }
  }
  if (hair === 'rizos') {
    for (let i = 0; i < 128; i++) {
      const v = Math.asin(1 - (i / 127) * 1.62);
      const a = ((i * 2.399963) % TAU) - Math.PI;
      const h = slice(v).h;
      const away = Math.abs(a);
      if (h < track([[0, 1.758], [0.9, 1.742], [1.2, 1.655], [1.6, 1.658], [2.1, 1.59], [Math.PI, 1.55]], away) || (!crown && v > lid(a) - 0.12)) continue;
      // Cada rizo es un muelle corto: una vuelta y media hacia fuera.
      const r = 0.0098 + (i % 5) * 0.0012;
      const twist = i % 2 ? 1 : -1;
      const c = onHead(a, v, 0.018);
      const n = new THREE.Vector3(...outward(c)).normalize();
      const s = new THREE.Vector3(0, 1, 0).cross(n).normalize();
      const t = new THREE.Vector3().crossVectors(n, s);
      const curl = Array.from({ length: 7 }, (_, j) => {
        const q = i + (j / 6) * TAU * 1.5 * twist;
        const wide = r * (1.05 - j * 0.07);
        return [0, 1, 2].map((m) => c[m]! + s.getComponent(m) * Math.cos(q) * wide + t.getComponent(m) * Math.sin(q) * wide + n.getComponent(m) * (j * 0.0042 - 0.004)) as unknown as Vec3;
      });
      const one = new Sculpt(i + 1).of('pelo').limb(curl, [0.0125, 0.0135, 0.012, 0.0065], i % 3 === 0 ? light : i % 3 === 1 ? paint : blend(paint, dark, 0.5), { sides: 5, steps: 3 });
      b.add(one.build({ shade: false }), paint, 'head');
    }
  }
  if (hair === 'coleta') {
    b.ring(0.023, 0.0095, CLOTHS[look.hatColor]!, 'tail', { at: [0, 1.704, -0.152], rot: [0.6, 0, 0], stuff: 'tela' });
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * TAU;
      const [x, z] = [Math.cos(a), Math.sin(a)];
      b.add(lock([[x * 0.012, 1.712, -0.15 + z * 0.01], [x * 0.027, 1.7, -0.184 + z * 0.018], [x * 0.033, 1.62, -0.203 + z * 0.024], [x * 0.03, 1.53, -0.209 + z * 0.02], [x * 0.013 + 0.004 * Math.sin(i * 2), 1.42 + 0.014 * Math.sin(i * 1.9), -0.199 + z * 0.01]], (p) => [p[0] + x * 0.01, 0, p[2] + 0.2 + z * 0.01], 0.05, 0.016, 0.6), i % 3 ? paint : light, 'tail', { top: i % 2 ? light : dark });
    }
  }
  if (hair === 'mono') {
    const [y, z] = crown ? [1.835, -0.05] : [1.66, -0.172];
    // Vueltas de pelo recogido, una sobre otra.
    b.ball(0.044, dark, 'head', { at: [0, y, z] }, 14);
    for (let i = 0; i < 5; i++) {
      const o = i * 1.27;
      const loop = Array.from({ length: 9 }, (_, j) => { const q = o + (j / 8) * TAU * 0.86; const r = 0.036 + 0.006 * Math.sin(j); return [Math.cos(q) * r, (i - 2) * 0.0095 + 0.011 * Math.sin(q + i * 2), Math.sin(q) * r] as Vec3; });
      const coil = new Sculpt(i + 1).of('pelo').limb(loop, [0.008, 0.017, 0.019, 0.017, 0.007], i % 2 ? paint : light, { sides: 8, steps: 3 });
      b.add(coil.build({ shade: false }), paint, 'head', { at: [0, y, z] });
    }
    b.ring(0.034, 0.0095, CLOTHS[look.hatColor]!, 'head', { at: [0, y - 0.036, z + (crown ? 0.006 : 0.03)], rot: [Math.PI / 2 - 0.25, 0, 0], stuff: 'tela' });
  }
  if (hair === 'trenzas') {
    for (const [bone, k] of [['braidL', 1], ['braidR', -1]] as const) {
      // Tres cabos que se cruzan.
      for (let c = 0; c < 3; c++) {
        const strand = Array.from({ length: 17 }, (_, i) => {
          const t = i / 16;
          const q = t * TAU * 2.5 + (c / 3) * TAU;
          const w = 0.0125 * (1 - t * 0.35);
          return [k * (0.118 + t * 0.022) + Math.sin(q) * w, 1.598 - t * 0.27, -0.016 + t * 0.09 + Math.sin(q * 2) * w * 0.55] as Vec3;
        });
        const piece = new Sculpt(c + 1).of('pelo').limb(strand, [0.0125, 0.0165, 0.0155, 0.013], [paint, light, blend(paint, dark, 0.4)][c]!, { sides: 7, steps: 2 });
        b.add(piece.build({ shade: false }), paint, bone);
      }
      b.ring(0.0125, 0.007, CLOTHS[look.hatColor]!, bone, { at: [k * 0.14, 1.322, 0.074], rot: [Math.PI / 2 + 0.3, 0, 0], stuff: 'tela' });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        b.add(lock([[k * 0.14 + Math.cos(a) * 0.006, 1.325, 0.074 + Math.sin(a) * 0.006], [k * 0.1405 + Math.cos(a) * 0.0135, 1.3, 0.08 + Math.sin(a) * 0.013], [k * 0.141 + Math.cos(a) * 0.006, 1.268, 0.086 + Math.sin(a) * 0.006]], () => [Math.cos(a), 0, Math.sin(a)], 0.018, 0.007, 0.6), i % 2 ? paint : light, bone);
      }
    }
  }
}

function beard(b: Body<Joint>, look: Look, paint: string): void {
  b.of('pelo');
  const light = shade(paint, 0.17);
  const dark = shade(paint, -0.22);
  const facing = (p: Vec3): Vec3 => [p[0] * 5, 0, 1];
  if (look.beard !== 'corta') {
    for (const k of [-1, 1]) {
      const path = [[0.002, 1.5705], [0.013, 1.5695], [0.026, 1.5625], [0.036, 1.5635], [0.0415, 1.57]].map(([x, h], i) => onFace(k * x!, h!, 0.003 + (i < 3 ? 0.002 : 0)));
      b.add(lock(path, facing, 0.019, 0.0105, 0.7), paint, 'head', { top: light });
      b.add(lock(path.map(([x, y, z]) => [x * 0.86, y + 0.003, z + 0.003] as Vec3), facing, 0.01, 0.007, 0.7), light, 'head');
    }
    if (look.beard === 'bigote') return;
  }
  const strands = (a: number, v: number) => 0.5 + 0.5 * Math.sin(a * 26 + Math.sin(v * 5) * 1.2) * (0.6 + 0.4 * Math.sin(a * 53 + v * 9));
  const jaw = shell(
    () => 1.462,
    (a) => track([[0, 1.531], [0.12, 1.533], [0.2, 1.548], [0.32, 1.565], [0.62, 1.562], [0.95, 1.572], [1.25, 1.606], [1.42, 1.634], [1.62, 1.634]], Math.abs(a)),
    (a, v) => 0.0145 * smooth(1.62, 1.3, Math.abs(a)) - 0.004 * smooth(1.45, 1.62, Math.abs(a)) + 0.004 * (strands(a, v) - 0.5) + relief(Math.sin(a) * slice(v).rx, slice(v).h, Math.cos(a)) * 0.8,
    (a, v, f) => blend(blend(paint, dark, 0.45 * smooth(0.35, 0, f)), light, 0.12 + 0.45 * strands(a, v)),
    { around: 1.62, columns: 64, rows: 14 },
  );
  b.add(jaw, '#ffffff', 'head');
  if (look.beard === 'corta') {
    // El bigote fino que la remata, dejando ver la boca.
    for (const k of [-1, 1]) b.add(lock([[0.003, 1.5695], [0.017, 1.569], [0.031, 1.561], [0.036, 1.547], [0.034, 1.535]].map(([x, h]) => onFace(k * x!, h!, 0.0034)), facing, 0.0115, 0.007, 0.8), paint, 'head', { top: light });
  }
  if (look.beard === 'larga') {
    // Capas de mechones que caen hasta el pecho.
    for (const [row, n, y0, y1, r, z] of [[0, 9, 1.515, 1.395, 0.08, 0.06], [1, 7, 1.52, 1.365, 0.062, 0.078], [2, 5, 1.522, 1.335, 0.036, 0.092]] as const) {
      for (let i = 0; i < n; i++) {
        const t = n > 1 ? (i / (n - 1)) * 2 - 1 : 0;
        const x = t * r;
        const zz = z + 0.042 * (1 - t * t);
        const end = y1 + Math.abs(t) * 0.055 + 0.008 * Math.sin(i * 2.7 + row);
        b.add(lock([[x * 1.05, y0 + Math.abs(t) * 0.016, zz - 0.014], [x * 1.1, lerp(y0, end, 0.35), zz + 0.006], [x * 0.92, lerp(y0, end, 0.7), zz + 0.005], [x * 0.6, end, zz - 0.002]], (p) => [p[0] * 6, 0.05, 1], 0.036, 0.016, 0.7), (i + row) % 3 ? paint : light, 'head', { top: (i + row) % 2 ? paint : dark });
      }
    }
  }
}

function glasses(b: Body<Joint>, look: Look): void {
  const sun = look.glasses === 'sol';
  const frame = sun ? '#26282b' : '#9a6538';
  b.of(sun ? 'liso' : 'metal');
  for (const k of [-1, 1]) {
    // Aro que envuelve un poco la cara: su plano gira hacia la sien.
    const rim = (t: number, r = 1): Vec3 => {
      const c = Math.cos(t);
      const s = Math.sin(t);
      const [w, h] = sun ? [0.0345, 0.0275] : [0.0305, 0.0305];
      const power = sun ? 0.72 : 1;
      const x = Math.sign(c) * Math.abs(c) ** power * w * r;
      const y = Math.sign(s) * Math.abs(s) ** power * h * r * (sun && s < 0 ? 1.06 - k * c * 0.12 : 1);
      return [k * 0.0495 + x * 0.95, EYE_Y + 0.001 + y, 0.156 - Math.max(0, k * x + 0.01) * 0.36 - y * 0.06];
    };
    b.cord(Array.from({ length: 21 }, (_, i) => rim((i / 20) * TAU)), sun ? 0.0036 : 0.0024, frame, 'head', 1, {}, 6);
    if (sun) {
      b.add(grid(20, 5, (u, v) => { const p = rim(u * TAU, 1 - v); return [p[0], p[1], p[2] + 0.004 * Math.sin(v * Math.PI / 2)]; }, (u, v) => blend('#2a4350', '#8fb3b4', smooth(-0.2, 1, Math.sin(u * TAU) * (1 - v)) * 0.75), { loop: true }), '#ffffff', 'head', { stuff: 'luz' });
      b.add(lock([[k * 0.0495 - 0.017, EYE_Y + 0.004, 0.1605], [k * 0.0495 - 0.012, EYE_Y + 0.012, 0.16], [k * 0.0495 - 0.003, EYE_Y + 0.0165, 0.159]], () => [0, 0, 1], 0.005, 0.0012, 0.4), '#e9f0ea', 'head', { stuff: 'luz' });
    }
    // Bisagra y patilla hasta detrás de la oreja.
    b.cord([[k * 0.081, EYE_Y + 0.009, 0.1445], [k * 0.111, EYE_Y + 0.011, 0.107], [k * 0.13, EYE_Y + 0.009, 0.04], [k * 0.138, EYE_Y + 0.004, -0.012], [k * 0.137, EYE_Y - 0.018, -0.036]], sun ? 0.0036 : 0.0023, frame, 'head', 1, {}, 6);
    b.ball(0.0042, BRASS, 'head', { at: [k * 0.081, EYE_Y + 0.009, 0.1445], scale: [1, 1.1, 0.8], stuff: 'metal' }, 7);
    b.cord([[k * 0.0205, EYE_Y - 0.004, 0.1575], [k * 0.0165, EYE_Y - 0.009, 0.1525], [k * 0.0135, EYE_Y - 0.0135, 0.152]], 0.0014, frame, 'head', 1, {}, 4);
  }
  b.cord([[-0.02, EYE_Y + 0.007, 0.1585], [-0.007, EYE_Y + 0.0125, 0.1625], [0.007, EYE_Y + 0.0125, 0.1625], [0.02, EYE_Y + 0.007, 0.1585]], sun ? 0.0036 : 0.0024, frame, 'head', 1, {}, 6);
}

function hat(b: Body<Joint>, look: Look, paint: string): void {
  const dark = shade(paint, -0.28);
  const light = shade(paint, 0.25);
  const h = 'head' as const;
  /** Copa que da la vuelta a la cabeza: perfil de alturas y radios, con el dibujo que se le ponga encima. */
  const cap = (rows: readonly (readonly [y: number, rx: number, rz: number, z: number])[], nu: number, nv: number, bump: (a: number, f: number) => number, color: (a: number, f: number) => THREE.ColorRepresentation, lean = true) => {
    const keys = (k: number): Keys => rows.map((r, i) => [i, r[k]!] as const);
    const [ky, kx, kz, ko] = [keys(0), keys(1), keys(2), keys(3)];
    const p = new THREE.Vector3();
    return grid(nu, nv, (u, v) => {
      const a = (u - 0.5) * TAU;
      const t = v * (rows.length - 1);
      const d = bump(a, v);
      p.set(Math.sin(a) * (track(kx, t) + d), track(ky, t), track(ko, t) + Math.cos(a) * (track(kz, t) + d));
      if (lean) tilt(p);
      return [p.x, p.y, p.z];
    }, (u, v) => color((u - 0.5) * TAU, v), { loop: true });
  };
  switch (look.hat) {
    case 'gorro': {
      b.of('punto');
      // Trenzas de punto en relieve, que se cierran hacia la coronilla.
      const cable = (a: number, f: number) => { const q = ((a * 8) / TAU + 100) % 1; const w = Math.sin(f * 42 + Math.floor((a * 8) / TAU + 100) * 1.7); return Math.max(g(q - 0.5 - w * 0.13, 0.085), g(q - 0.5 + w * 0.13, 0.085)); };
      b.add(cap([[1.694, 0.137, 0.15, -0.006], [1.735, 0.1415, 0.1535, -0.01], [1.778, 0.131, 0.143, -0.015], [1.815, 0.105, 0.115, -0.021], [1.843, 0.066, 0.073, -0.026], [1.858, 0.024, 0.027, -0.029], [1.861, 0.001, 0.001, -0.03]], 72, 18,
        (a, f) => (0.0072 * cable(a, f) + 0.0012 * Math.cos(a * 24)) * smooth(1, 0.8, f), (a, f) => blend(blend(paint, light, 0.3 * f), light, 0.55 * cable(a, f) * smooth(1, 0.7, f)), true), '#ffffff', h);
      // Vuelta acanalada, doblada sobre sí misma.
      b.add(cap([[1.679, 0.131, 0.1445, -0.003], [1.672, 0.14, 0.1535, -0.003], [1.678, 0.1505, 0.1645, -0.0035], [1.7, 0.153, 0.167, -0.005], [1.722, 0.1515, 0.165, -0.007], [1.732, 0.1455, 0.159, -0.008], [1.731, 0.136, 0.149, -0.008]], 100, 7,
        (a, f) => 0.0028 * Math.cos(a * 25) * smooth(0.02, 0.25, f) * smooth(1, 0.85, f), (a) => blend(dark, paint, 0.35 + 0.35 * Math.cos(a * 25))), '#ffffff', h);
      // Etiqueta cosida.
      b.of('cuero').add(grid(5, 4, (u, v) => { const a = 0.62 + (u - 0.5) * 0.24; const y = 1.69 + v * 0.026; const p = new THREE.Vector3(Math.sin(a) * 0.1575, y, -0.005 + Math.cos(a) * 0.1715); tilt(p); return [p.x, p.y, p.z]; }), '#8a5a3a', h);
      // Borla de hilos sueltos.
      const pom = new Sculpt(9).of('tela');
      pom.ball(0.026, dark, {}, 8);
      for (let i = 0; i < 74; i++) {
        const y = 1 - ((i + 0.5) / 74) * 2;
        const a = i * 2.399963;
        const r = Math.sqrt(1 - y * y);
        const n = [Math.cos(a) * r, y, Math.sin(a) * r] as const;
        const long = 0.037 + pom.random() * 0.007;
        pom.limb([[n[0] * 0.016, n[1] * 0.016, n[2] * 0.016], [n[0] * long * 0.75, n[1] * long * 0.75 + 0.001, n[2] * long * 0.75], [n[0] * long * 1.02, n[1] * long - 0.004, n[2] * long * 1.02]], [0.0056, 0.0066, 0.0038], i % 3 === 0 ? CREAM : i % 3 === 1 ? light : paint, { sides: 4, steps: 1 });
      }
      b.add(pom.build({ cells: 20, ground: false }), paint, h, { at: [0, 1.884, -0.034] });
      break;
    }
    case 'gorra': {
      b.of('tela');
      const panel = (a: number) => Math.abs(((a / TAU) * 6 + 100.5) % 1 - 0.5) * 2;
      b.add(cap([[1.692, 0.135, 0.149, -0.005], [1.696, 0.1405, 0.1545, -0.005], [1.735, 0.1405, 0.154, -0.006], [1.775, 0.13, 0.1425, -0.009], [1.808, 0.1, 0.111, -0.011], [1.831, 0.056, 0.063, -0.012], [1.838, 0.001, 0.001, -0.012]], 60, 22,
        (a, f) => -0.0028 * g(1 - panel(a), 0.09) * smooth(0.05, 0.2, f) * smooth(1, 0.9, f), (a, f) => (Math.abs(a) < 0.52 && f < 0.62 ? blend(CREAM, paint, 0.12) : blend(paint, light, f * 0.25))), '#ffffff', h);
      for (let i = 0; i < 6; i++) {
        const a = ((i + 0.5) / 6) * TAU;
        const path = [[1.7, 1.002], [1.74, 1], [1.785, 0.885], [1.815, 0.64], [1.836, 0.1]].map(([y, k]) => { const p = new THREE.Vector3(Math.sin(a) * 0.141 * k!, y!, -0.008 + Math.cos(a) * 0.1545 * k!); tilt(p); return [p.x, p.y, p.z] as Vec3; });
        b.cord(path, 0.0014, dark, h, 1, {}, 4);
      }
      // Una cumbre bordada en el frente.
      for (const [x, w, top] of [[-0.012, 0.03, 0.03], [0.016, 0.022, 0.021]] as const) {
        b.add(grid(6, 5, (u, v) => { const xx = x + (u - 0.5) * 2 * w * (1 - v) * 0.8; const y = 1.722 + v * top; const p = new THREE.Vector3(xx, y, -0.006 + Math.sqrt(Math.max(0, 1 - (xx / 0.143) ** 2)) * (0.1585 - (y - 1.722) * 0.16)); tilt(p); return [p.x, p.y, p.z]; }), dark, h);
      }
      b.ball(0.0085, dark, h, { at: [0, 1.838, -0.012], scale: [1, 0.55, 1] }, 9);
      // Visera curvada, con pespuntes.
      const peak = (u: number, v: number, y: number): Vec3 => {
        const a = (u - 0.5) * 2.15;
        const r = lerp(0.147, 0.147 + 0.098 * Math.cos(a * 0.72) ** 0.7, v);
        const x = Math.sin(a) * r * 0.92;
        return [x, 1.712 - v * 0.012 - x * x * 2.1 + y, 0.004 + Math.cos(a) * r];
      };
      b.add(grid(22, 6, (u, v) => peak(u, 1 - v, 0.004)), dark, h).add(grid(22, 6, (u, v) => peak(u, v, -0.001)), shade(paint, -0.45), h);
      b.cord(Array.from({ length: 19 }, (_, i) => peak(i / 18, 1, 0.0015)), 0.0032, dark, h, 1, {}, 6);
      for (const v of [0.45, 0.72]) b.cord(Array.from({ length: 15 }, (_, i) => peak(0.04 + (i / 14) * 0.92, v, 0.0046)), 0.0008, light, h, 1, {}, 4);
      break;
    }
    case 'sombrero': {
      b.of('cuero');
      const dent = (a: number, f: number) => -0.02 * g(f - 0.62, 0.17) * (Math.abs(Math.sin(a)) ** 3) * smooth(-0.6, 0.5, Math.cos(a));
      b.add(cap([[1.7, 0.139, 0.152, -0.005], [1.745, 0.1375, 0.15, -0.006], [1.79, 0.131, 0.142, -0.008], [1.828, 0.121, 0.131, -0.009], [1.848, 0.1, 0.109, -0.009], [1.847, 0.06, 0.07, -0.009], [1.838, 0.001, 0.001, -0.009]], 48, 24, dent, (_a, f) => blend(paint, light, 0.3 * f - 0.05)), '#ffffff', h);
      // Ala, algo levantada por los lados, con el canto ribeteado.
      const brim = (a: number, t: number, y = 0): Vec3 => {
        const r = lerp(1, 1.86, t);
        const [x, z] = [Math.sin(a) * 0.138 * r, Math.cos(a) * 0.151 * r];
        const p = new THREE.Vector3(x, 1.71 - 0.02 * t + 0.052 * t * t * Math.sin(a) ** 2 - 0.012 * t * Math.max(0, Math.cos(a)) + 0.004 * Math.sin(a * 3 + 1) * t + y, z - 0.005);
        tilt(p);
        return [p.x, p.y, p.z];
      };
      b.add(grid(56, 7, (u, v) => brim((u - 0.5) * TAU, 1 - v, 0.002), (_u, v) => blend(paint, light, 0.2 * (1 - v)), { loop: true }), '#ffffff', h);
      b.add(grid(56, 7, (u, v) => brim((u - 0.5) * TAU, v, -0.002), undefined, { loop: true }), shade(paint, -0.34), h);
      b.cord(Array.from({ length: 41 }, (_, i) => brim((i / 40) * TAU, 1)), 0.0036, dark, h, 1, {}, 6);
      b.of('tela').add(cap([[1.704, 0.143, 0.156, -0.005], [1.728, 0.1425, 0.155, -0.0055], [1.745, 0.1395, 0.152, -0.006]], 40, 3, () => 0, () => shade(paint, -0.5)), '#ffffff', h);
      // Una pluma en la cinta.
      const quill = [[0.139, 1.71, 0.02], [0.148, 1.755, 0.002], [0.152, 1.81, -0.024], [0.147, 1.86, -0.058]] as const;
      b.add(lock(quill, (p) => [p[0], 0.1, 0.02], 0.026, 0.004, 0.5), '#e8dcc0', h, { top: '#8fb3bf' });
      b.cord(quill.map(([x, y, z]) => [x + 0.0025, y, z] as Vec3), 0.0011, '#f7efe0', h, 1, {}, 4);
      break;
    }
    case 'boina': {
      b.of('tela');
      b.add(cap([[1.69, 0.134, 0.148, -0.004], [1.694, 0.1395, 0.1525, -0.005], [1.714, 0.14, 0.153, -0.005]], 40, 3, () => 0, () => dark), '#ffffff', h);
      const p = new THREE.Vector3();
      const rows: Keys[] = [1, 2, 3].map((k) => ([[1.712, 0.139, -0.005], [1.728, 0.168, -0.01], [1.752, 0.186, -0.014], [1.782, 0.172, -0.018], [1.806, 0.118, -0.016], [1.818, 0.05, -0.014], [1.82, 0.001, -0.014]] as const).map((r, i) => [i, r[k - 1]!] as const));
      b.add(grid(44, 24, (u, v) => {
        const a = (u - 0.5) * TAU;
        const t = v * 6;
        const r = track(rows[1]!, t) + 0.0035 * Math.sin(a * 7 + 1) * g(t - 1.6, 0.9);
        // Cae hacia un lado con todo su peso.
        p.set(Math.sin(a) * r + 0.016 * smooth(0, 2, t), track(rows[0]!, t), Math.cos(a) * r * 1.03 + track(rows[2]!, t));
        p.y -= Math.max(0, p.x) * 0.3 * smooth(0, 2, t) - 0.012 * g(p.x + 0.03, 0.05) * smooth(2, 4, t);
        tilt(p);
        return [p.x, p.y, p.z];
      }, (u, v) => blend(paint, light, 0.3 * v + 0.1 * Math.sin(u * 40)), { loop: true }), '#ffffff', h);
      b.cord([[0.012, 1.812, -0.016], [0.013, 1.83, -0.018], [0.02, 1.846, -0.02]], 0.0052, dark, h, 1, {}, 7);
      break;
    }
    case 'cinta': {
      b.of('punto');
      b.add(cap([[1.684, 0.129, 0.143, 0], [1.681, 0.143, 0.157, 0], [1.688, 0.1495, 0.1635, -0.001], [1.707, 0.1505, 0.1645, -0.002], [1.726, 0.1475, 0.1615, -0.004], [1.731, 0.141, 0.155, -0.004], [1.728, 0.128, 0.142, -0.004]], 96, 10,
        (a, f) => 0.0014 * Math.cos(a * 32) * smooth(0.05, 0.3, f) * smooth(0.95, 0.7, f), (_a, f) => (f > 0.44 && f < 0.58 ? light : paint)), '#ffffff', h);
      // Nudo y dos cabos por detrás.
      const knot = new THREE.Vector3(0, 1.706, -0.166);
      tilt(knot);
      b.of('tela').ball(0.016, dark, h, { at: [0, knot.y, knot.z], scale: [1.2, 0.9, 0.8] }, 10);
      for (const k of [-1, 1]) b.add(lock([[0, knot.y, knot.z - 0.004], [k * 0.014, knot.y - 0.035, knot.z - 0.014], [k * 0.02, knot.y - 0.075, knot.z - 0.008]], () => [0, 0, -1], 0.026, 0.005, 0.8), paint, h);
      break;
    }
    case 'tomate': {
      // Sin color elegible: los tomates son rojos.
      b.of('liso');
      const lobe = (a: number) => Math.abs(Math.sin(a * 2.5 + 0.4)) ** 0.5;
      b.add(cap([[1.692, 0.13, 0.144, -0.004], [1.686, 0.142, 0.156, -0.004], [1.7, 0.163, 0.174, -0.005], [1.74, 0.181, 0.19, -0.008], [1.785, 0.178, 0.186, -0.01], [1.825, 0.148, 0.154, -0.01], [1.848, 0.096, 0.1, -0.01], [1.85, 0.045, 0.047, -0.01], [1.838, 0.001, 0.001, -0.01]], 80, 30,
        (a, f) => -0.013 * (1 - lobe(a)) * smooth(0.05, 0.4, f) * smooth(1, 0.8, f), (a, f) => blend(blend('#b8391f', '#dd5a35', smooth(0.05, 0.75, f)), '#e8904a', 0.4 * smooth(0.72, 0.95, f) + 0.08 * lobe(a))), '#ffffff', h);
      const p = new THREE.Vector3();
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU + 0.3;
        const leaf = [[0.004, 1.85], [0.04, 1.861], [0.08, 1.862], [0.112, 1.846 + 0.008 * Math.sin(i * 2)], [0.13, 1.856]].map(([r, y]) => { p.set(Math.sin(a + r! * 1.2) * r!, y!, -0.01 + Math.cos(a + r! * 1.2) * r!); tilt(p); return [p.x, p.y, p.z] as Vec3; });
        b.add(lock(leaf, () => [0, 1, 0], 0.034, 0.006, 0.6), '#3f6b4a', h, { top: '#6f9a5c' });
      }
      const stalk = new Sculpt(1).of('corteza').limb([[0, 1.842, -0.012], [0.003, 1.872, -0.014], [0.016, 1.905, -0.022], [0.03, 1.918, -0.026]], [0.0125, 0.0075, 0.007, 0.0095], '#5d8a55', { sides: 7, steps: 3 });
      join(b, stalk, h);
      break;
    }
  }
}

/* ------------------------------------------------------------------ */
/* Equipo                                                               */
/* ------------------------------------------------------------------ */

const WEBBING = '#2b3138';
const STEEL = '#c9ced0';

/** Saco de tela: secciones casi cuadradas que se abomban y se arrugan. */
const sack = (rows: readonly (readonly [y: number, rx: number, rz: number, z: number])[], square: number, folds: number, nu = 40, nv = 24) => {
  const [kx, kz, ko] = [column(rows, 1), column(rows, 2), column(rows, 3)];
  const [y0, y1] = [rows[0]![0], rows.at(-1)![0]];
  return grid(nu, nv, (u, v) => {
    const a = (u - 0.5) * TAU;
    const y = lerp(y0, y1, v);
    const [s, c] = [Math.sin(a), Math.cos(a)];
    const p = 2 / square;
    const d = folds * (0.6 * Math.sin(y * 46 + a * 2.2) * g(Math.abs(s) - 0.72, 0.25) + 0.5 * noise(a * 3 + 9, y * 11));
    return [Math.sign(s) * Math.abs(s) ** p * (track(kx, y) + d), y, track(ko, y) + Math.sign(c) * Math.abs(c) ** p * (track(kz, y) + d)];
  }, undefined, { loop: true });
};

/** Origen en la base de la espalda, con la mochila hacia -z. */
function pack(look: Look, paint: string): THREE.BufferGeometry {
  const dark = shade(paint, -0.28);
  const light = shade(paint, 0.22);
  const s = new Sculpt(7).of('tela');
  const buckle = (at: Vec3, rot: Vec3 = [0, 0, 0], size = 1) => s.soft([0.03 * size, 0.02 * size, 0.01], 0.003, '#3a4148', { at, rot, stuff: 'liso' }).soft([0.013 * size, 0.013 * size, 0.013], 0.003, BRASS, { at, rot, stuff: 'metal' });
  const strap = (path: readonly { p: Vec3; n: Vec3 }[], wide = 0.02, color = WEBBING) => s.add(band(path, wide, 0.003), color);
  const big = look.pack === 'travesia';
  const back = (y: number) => (big ? track([[0.02, -0.19], [0.2, -0.222], [0.42, -0.214], [0.5, -0.2]], y) : track([[0.1, -0.165], [0.24, -0.19], [0.4, -0.172], [0.5, -0.12]], y));

  if (big) {
    s.add(sack([[0.0, 0.1, 0.06, -0.1], [0.012, 0.142, 0.088, -0.1], [0.06, 0.163, 0.1, -0.104], [0.2, 0.17, 0.108, -0.112], [0.36, 0.168, 0.106, -0.108], [0.45, 0.158, 0.1, -0.104], [0.5, 0.14, 0.088, -0.102], [0.53, 0.1, 0.06, -0.1]], 3.2, 0.007, 48, 30), paint, { top: light });
    // Tapa: bolsillo propio, cremallera y vuelo por los cantos.
    s.add(sack([[0.478, 0.166, 0.112, -0.112], [0.486, 0.182, 0.13, -0.114], [0.52, 0.188, 0.136, -0.116], [0.556, 0.178, 0.126, -0.114], [0.578, 0.14, 0.096, -0.112], [0.586, 0.06, 0.04, -0.11], [0.587, 0.002, 0.002, -0.11]], 3, 0.006, 48, 18), dark, { top: paint });
    const lid = [-1, -0.8, -0.4, 0, 0.4, 0.8, 1].map((t) => ({ p: [t * 0.175, 0.518, -0.116 - 0.137 * (1 - Math.abs(t) ** 3.4) ** 0.35] as Vec3, n: [t ** 5, 0.1, -1 + Math.abs(t) ** 5] as Vec3 }));
    strap(lid, 0.012, shade(paint, -0.5));
    s.limb([[0.1, 0.519, -0.252], [0.107, 0.506, -0.257], [0.108, 0.49, -0.255]], [0.0028, 0.0034, 0.0022], BRASS, { sides: 6, steps: 2 });
    // Bolsillo elástico del frente, con el mapa asomando.
    s.add(sack([[0.05, 0.1, 0.03, -0.188], [0.07, 0.122, 0.052, -0.19], [0.18, 0.126, 0.066, -0.2], [0.29, 0.121, 0.06, -0.2], [0.315, 0.117, 0.052, -0.2]], 3, 0.005, 36, 14), dark, { top: shade(paint, -0.12) });
    s.limb([[-0.112, 0.316, -0.222], [-0.06, 0.312, -0.249], [0, 0.309, -0.254], [0.06, 0.312, -0.249], [0.112, 0.316, -0.222]], [0.006, 0.006, 0.006], WEBBING, { sides: 6, steps: 4 });
for (const [dx, tone, turnIt] of [[0, '#efe3c4', 0.16], [0.006, '#d8c28e', 0.05]] as const) s.slab([0.088, 0.12, 0.006], tone, { at: [-0.03 + dx, 0.335, -0.226 + dx], rot: [0.06, 0, turnIt], stuff: 'liso' }, 0.002);
    for (const [y, w, c] of [[0.374, 0.05, '#c04a32'], [0.362, 0.062, '#7f8f55'], [0.35, 0.03, '#2f7183']] as const) s.slab([w, 0.006, 0.002], c, { at: [-0.036 + (0.05 - w) * 0.3, y, -0.2315], rot: [0.06, 0, 0.16], stuff: 'liso' }, 0.0008);
    // Correas que bajan de la tapa, con sus hebillas y el cabo suelto.
    for (const x of [-0.088, 0.088]) {
      strap([[0.5, -0.252, -0.12], [0.465, -0.229, -0.1], [0.4, -0.224, 0], [0.34, back(0.3) - 0.01, 0], [0.3, -0.262, 0.2]].map(([y, z, up]) => ({ p: [x, y!, z!] as Vec3, n: [0, up!, -1] as Vec3 })), 0.021);
      buckle([x, 0.425, -0.231], [0.03, 0, 0]);
      s.limb([[x, 0.412, -0.232], [x + 0.004, 0.378, -0.24], [x - 0.002, 0.35, -0.235]], [0.004, 0.0045, 0.004], WEBBING, { sides: 5, steps: 2 });
    }
    // Compresión lateral en zigzag.
    for (const k of [-1, 1]) {
      for (const [y, d] of [[0.3, 0.03], [0.41, -0.03]] as const) strap([[0.155, y - d, -0.04], [0.177, y, -0.105], [0.153, y + d, -0.18], [0.118, y + d * 1.2, -0.2045]].map(([x, yy, z], i) => ({ p: [k * x!, yy!, z!] as Vec3, n: [i > 2 ? k * 0.3 : k, 0, i > 2 ? -1 : (z! + 0.105) * 6] as Vec3 })), 0.015);
      // Bolsillos de red a los lados.
      s.add(sack([[0.02, 0.026, 0.05, -0.1], [0.04, 0.041, 0.062, -0.1], [0.15, 0.044, 0.066, -0.1], [0.185, 0.04, 0.062, -0.1]], 2.6, 0.003, 20, 8), dark, { at: [k * 0.166, 0, 0] });
      s.ring(0.05, 0.005, WEBBING, { at: [k * 0.166, 0.185, -0.1], rot: [Math.PI / 2, 0, 0], scale: [0.76, 1.28, 1] });
    }
    // Esterilla enrollada: se ven las vueltas en los extremos.
    s.of('tela');
    s.tube(0.07, 0.07, 0.42, '#d8c39a', { at: [0, -0.008, -0.13], rot: [0, 0, Math.PI / 2] }, 22);
    for (const k of [-1, 1]) {
      const spiral = Array.from({ length: 30 }, (_, i) => { const t = i / 29; const a = t * TAU * 3.1; const r = lerp(0.066, 0.008, t); return [k * 0.2115, -0.008 + Math.sin(a) * r, -0.13 + Math.cos(a) * r] as Vec3; });
      s.tube(0.066, 0.066, 0.004, '#a88f63', { at: [k * 0.21, -0.008, -0.13], rot: [0, 0, Math.PI / 2] }, 20);
      s.limb(spiral, [0.0046, 0.0046], '#e6d5b0', { sides: 5, steps: 1 });
      const x = k * 0.115;
      strap(Array.from({ length: 11 }, (_, i) => { const a = (i / 10) * TAU; return { p: [x, -0.008 + Math.sin(a) * 0.0715, -0.13 + Math.cos(a) * 0.0715] as Vec3, n: [0, Math.sin(a), Math.cos(a)] as Vec3 }; }), 0.022);
      buckle([x, -0.012, -0.206], [0, 0, 0], 0.9);
    }
    // Tirador, lazo del piolet y un vaso de hierro colgando de un mosquetón.
    s.limb([[-0.03, 0.482, -0.012], [-0.022, 0.525, 0.006], [0.022, 0.525, 0.006], [0.03, 0.482, -0.012]], [0.0062, 0.0062, 0.0062], WEBBING, { sides: 7, steps: 4 });
    s.ring(0.019, 0.0028, STEEL, { at: [-0.187, 0.255, -0.17], rot: [0.2, 0.5, 0], scale: [0.7, 1.15, 1], stuff: 'metal' });
    s.turned([[0, -0.028], [0.026, -0.028], [0.029, -0.024], [0.0305, 0.026], [0.033, 0.029], [0.0285, 0.028], [0.027, -0.02], [0, -0.021]], '#2f7183', { at: [-0.204, 0.196, -0.186], rot: [0.35, 0, 0.5], stuff: 'liso' }, 16);
    s.ring(0.0165, 0.003, '#2f7183', { at: [-0.191, 0.224, -0.176], rot: [0.3, 0.4, 0.5], stuff: 'liso' });
  } else {
    s.add(sack([[0.105, 0.09, 0.05, -0.085], [0.12, 0.126, 0.074, -0.086], [0.17, 0.143, 0.086, -0.09], [0.27, 0.147, 0.09, -0.094], [0.38, 0.141, 0.084, -0.09], [0.455, 0.12, 0.068, -0.08], [0.5, 0.08, 0.044, -0.07], [0.516, 0.002, 0.002, -0.064]], 2.7, 0.006, 44, 30), paint, { top: light });
    s.add(sack([[0.135, 0.076, 0.03, -0.155], [0.15, 0.103, 0.046, -0.158], [0.21, 0.108, 0.054, -0.163], [0.28, 0.104, 0.048, -0.163], [0.315, 0.09, 0.034, -0.158], [0.326, 0.07, 0.012, -0.152]], 2.8, 0.004, 32, 14), dark, { top: shade(paint, -0.1) });
    // Cremallera grande en arco y la del bolsillo.
    const arc = Array.from({ length: 13 }, (_, i) => { const a = lerp(-1.55, 1.55, i / 12); const [x, y] = [Math.sin(a) * 0.124, 0.33 + Math.cos(a) * 0.135]; return { p: [x, y, back(y) + 0.012 + (Math.abs(x) / 0.147) ** 4 * 0.1] as Vec3, n: [x * 5, (y - 0.33) * 2.5, -1] as Vec3 }; });
    strap(arc, 0.012, shade(paint, -0.5));
    strap([-1, -0.5, 0, 0.5, 1].map((t) => ({ p: [t * 0.082, 0.302 - 0.012 * t * t, -0.2115 + 0.018 * t ** 4] as Vec3, n: [t * 0.3, 0.3, -1] as Vec3 })), 0.01, shade(paint, -0.5));
    s.limb([[-0.06, 0.298, -0.212], [-0.066, 0.282, -0.217], [-0.064, 0.266, -0.216]], [0.0028, 0.0034, 0.0022], BRASS, { sides: 6, steps: 2 });
    s.soft([0.05, 0.032, 0.008], 0.003, '#8a5a3a', { at: [0, 0.375, -0.184], rot: [0.1, 0, 0], stuff: 'cuero' });
    s.limb([[-0.03, 0.49, -0.036], [-0.022, 0.535, -0.028], [0.022, 0.535, -0.028], [0.03, 0.49, -0.036]], [0.006, 0.006, 0.006], WEBBING, { sides: 7, steps: 4 });
    for (const k of [-1, 1]) {
      s.add(sack([[0.13, 0.024, 0.045, -0.09], [0.15, 0.04, 0.056, -0.09], [0.24, 0.042, 0.058, -0.09], [0.262, 0.038, 0.054, -0.09]], 2.6, 0.003, 20, 8), dark, { at: [k * 0.14, 0, 0] });
      s.ring(0.045, 0.0045, WEBBING, { at: [k * 0.14, 0.262, -0.09], rot: [Math.PI / 2, 0, 0], scale: [0.76, 1.24, 1] });
      strap([[0.135, 0.37, -0.03], [0.149, 0.36, -0.09], [0.13, 0.35, -0.15]].map(([x, y, z]) => ({ p: [k * x!, y!, z!] as Vec3, n: [k, 0, (z! + 0.09) * 8] as Vec3 })), 0.014);
    }
  }
  if (look.pack === 'pan') {
    // La barra de pan asoma, y lleva un pellizco.
    s.of('paja');
    s.limb([[0.05, 0.36, -0.08], [0.066, 0.52, -0.086], [0.098, 0.7, -0.1], [0.128, 0.84, -0.118], [0.134, 0.866, -0.121]], [0.03, 0.0355, 0.0365, 0.031, 0.012], '#c07f3c', { sides: 14, steps: 5, rough: 0.06, top: '#d9a25a' });
    for (let i = 0; i < 5; i++) {
      const t = i / 4;
      const c = [0.075 + t * 0.05, 0.575 + t * 0.215, -0.09 - t * 0.022] as const;
      s.limb([[c[0] - 0.026, c[1] + 0.026, c[2] - 0.016], [c[0], c[1], c[2] - 0.0305], [c[0] + 0.027, c[1] - 0.022, c[2] - 0.015]], [0.003, 0.0085, 0.003], '#f0d9a8', { sides: 6, steps: 3 });
    }
    s.of('tela').limb([[0.0, 0.485, -0.105], [0.05, 0.5, -0.055], [0.108, 0.49, -0.08], [0.1, 0.475, -0.135], [0.03, 0.478, -0.142], [0.0, 0.485, -0.105]], [0.014, 0.015, 0.015, 0.015, 0.014], CREAM, { sides: 7, steps: 3, rough: 0.2 });
  }
  // Botella de aluminio con su tapón y su anilla.
  const x = big ? 0.17 : 0.143;
  const y = big ? 0.07 : 0.17;
  s.turned([[0, 0], [0.026, 0], [0.031, 0.006], [0.031, 0.142], [0.027, 0.16], [0.0155, 0.174], [0.0155, 0.184], [0, 0.184]], '#b7c4c6', { at: [x, y, -0.1], stuff: 'metal' }, 18)
    .turned([[0, 0.182], [0.019, 0.182], [0.0195, 0.205], [0.016, 0.209], [0, 0.209]], WEBBING, { at: [x, y, -0.1], stuff: 'liso' }, 14)
    .ring(0.0125, 0.0025, WEBBING, { at: [x, y + 0.217, -0.1], stuff: 'liso' })
    .turned([[0.0315, 0.07], [0.0315, 0.1]], '#c04a32', { at: [x, y, -0.1], stuff: 'liso' }, 18);
  return s.build({ ground: false, cells: 56, reach: 0.8 });
}

/** Tirantes acolchados y cierre del pecho, en las coordenadas del pecho. */
function straps(paint: string, on: Surface, big: boolean): THREE.BufferGeometry {
  const dark = shade(paint, -0.4);
  const s = new Sculpt(2).of('tela');
  const local = ([x, y, z]: Vec3): Vec3 => [x, y - 1.21, z];
  const front = (a: number, y: number, lift = 0.005) => ({ p: local(on(a, y, lift)), n: [Math.sin(a), 0.1, Math.cos(a)] as Vec3 });
  for (const k of [-1, 1]) {
    const path = [
      { p: local([k * 0.085, 1.372, -0.122]), n: [k * 0.1, 0.6, -0.8] as Vec3 }, { p: local([k * 0.097, 1.432, -0.07]), n: [0, 1, -0.35] as Vec3 }, { p: local([k * 0.107, 1.4475, -0.012]), n: [k * 0.1, 1, 0.05] as Vec3 },
      { p: local([k * 0.112, 1.42, 0.054]), n: [k * 0.2, 0.75, 0.66] as Vec3 }, front(k * 0.72, 1.365), front(k * 0.7, 1.28), front(k * 0.76, 1.2), ...(big ? [front(k * 0.98, 1.125), front(k * 1.4, 1.08), front(k * 1.95, 1.055)] : [front(k * 1.02, 1.165), front(k * 1.45, 1.15), front(k * 2.2, 1.155)]),
    ];
    s.add(band(path, (t) => 0.05 - 0.028 * smooth(0.62, 0.78, t), 0.009, 44), dark);
    s.add(band(path.slice(1, 7).map(({ p, n }) => ({ p: [p[0] + n[0] * 0.007, p[1] + n[1] * 0.007, p[2] + n[2] * 0.007] as Vec3, n })), 0.02, 0.0045, 30), WEBBING);
    // Hebilla de ajuste y cabo suelto.
    const c = front(k * 0.86, 1.158, 0.013);
    s.soft([0.034, 0.024, 0.012], 0.004, '#3a4148', { at: c.p, rot: [0, k * 0.86, k * 0.35], stuff: 'liso' });
    s.limb([c.p, front(k * 0.83, 1.125, 0.014).p, front(k * 0.85, 1.085, 0.008).p], [0.0036, 0.0042, 0.0034], WEBBING, { sides: 5, steps: 3 });
  }
  const chest = [-0.68, -0.34, 0, 0.34, 0.68].map((a) => front(a, 1.285, 0.012));
  s.add(band(chest, 0.014, 0.0032, 20), WEBBING);
  const m = front(0, 1.285, 0.017).p;
  s.soft([0.036, 0.024, 0.011], 0.004, '#3a4148', { at: m, stuff: 'liso' }).soft([0.015, 0.015, 0.014], 0.003, BRASS, { at: m, stuff: 'metal' });
  return s.build({ ground: false, cells: 40 });
}

/** Cinturón de la mochila, en las coordenadas de la cadera. */
function belt(paint: string, on: Surface): THREE.BufferGeometry {
  const s = new Sculpt(3).of('tela');
  const y0 = HIP_Y + 0.03;
  const at = (a: number, y: number, lift: number) => { const [x, y1, z] = on(a, y, lift); return { p: [x, y1 - y0, z] as Vec3, n: [Math.sin(a), 0, Math.cos(a)] as Vec3 }; };
  for (const k of [-1, 1]) {
    const wing = [2.75, 2.2, 1.65, 1.2, 0.86].map((a) => at(k * a, 1.045 - (1.65 - Math.min(a, 1.65)) * 0.012, 0.004));
    s.add(band(wing, (t) => 0.066 - 0.03 * smooth(0.55, 1, t), 0.012, 26), shade(paint, -0.4));
    // Bolsillito del cinturón.
    s.add(patch((a, y, lift = 0) => { const { p } = at(a, y, lift); return p; }, [k * 1.55 - 0.3, k * 1.55 + 0.3], [1.016, 1.068], 0.024, 10, 7, 0.24), shade(paint, -0.16));
    const web = [1.0, 0.7, 0.4, 0.1].map((a) => at(k * a, 1.036, 0.013));
    s.add(band(web, 0.022, 0.003, 14), WEBBING);
  }
  const m = at(0, 1.036, 0.018).p;
  s.soft([0.05, 0.034, 0.013], 0.005, '#3a4148', { at: m, stuff: 'liso' }).soft([0.02, 0.02, 0.016], 0.004, BRASS, { at: m, stuff: 'metal' });
  return s.build({ ground: false, cells: 40 });
}

/** Origen en el puño; la punta queda en -y. */
export const STICK = { uno: 1.12, dos: 1.12, vara: 1.02 } as const;

function stick(look: Look): THREE.BufferGeometry {
  const s = new Sculpt(4);
  if (look.sticks === 'vara') {
    // Una rama de avellano pulida por el uso, con sus nudos y una cinta de cuero.
    s.of('corteza')
      .limb([[0, -1.02, 0], [0.006, -0.72, 0.004], [-0.007, -0.38, -0.004], [0, -0.05, 0], [0.007, 0.18, 0.004], [0.002, 0.33, -0.004], [0.022, 0.4, -0.002]], [0.0115, 0.0145, 0.0165, 0.0165, 0.017, 0.02, 0.014], '#8a6544', { sides: 9, steps: 5, rough: 0.16, top: '#a47c56' })
      .limb([[0.003, 0.32, -0.002], [-0.018, 0.375, 0.006], [-0.03, 0.42, 0.012]], [0.015, 0.0125, 0.0095], '#96704c', { sides: 7, steps: 3 });
    for (const [x, y, z] of [[0.014, -0.58, 0.006], [-0.015, -0.24, 0], [0.013, 0.22, 0.01]] as const) s.ball(0.0115, '#7a5638', { at: [x, y, z], scale: [0.8, 1.15, 0.8] }, 7);
    s.tube(0.0095, 0.0125, 0.045, '#8f979a', { at: [0, -1.0, 0], stuff: 'metal' }, 9);
    s.of('cuero');
    for (let i = 0; i < 9; i++) s.ring(0.0178, 0.0048, i % 2 ? '#a8432c' : '#c04a32', { at: [0.002, -0.045 + i * 0.0125, 0], rot: [Math.PI / 2 + 0.12, 0, 0] });
    s.limb([[0.016, 0.045, 0.004], [0.036, 0.01, 0.006], [0.036, -0.07, 0.008]], [0.003, 0.003, 0.0024], '#c04a32', { sides: 5, steps: 3 }).ball(0.0072, BRASS, { at: [0.036, -0.075, 0.008] }, 7);
    return s.build({ shade: false });
  }
  const steel = (r0: number, r1: number, from: number, to: number, paint: string) => s.tube(r1, r0, to - from, paint, { at: [0, (from + to) / 2, 0], stuff: 'metal' }, 10);
  steel(0.0062, 0.007, -1.075, -0.72, STEEL);
  steel(0.0078, 0.0082, -0.72, -0.34, STEEL);
  steel(0.009, 0.0092, -0.34, -0.05, STEEL);
  // Tramos de color y cierres de rosca.
  s.tube(0.0095, 0.0093, 0.12, '#c04a32', { at: [0, -0.2, 0], stuff: 'liso' }, 10).tube(0.0085, 0.0083, 0.1, '#c04a32', { at: [0, -0.58, 0], stuff: 'liso' }, 10);
  for (const y of [-0.34, -0.72]) s.turned([[0.0085, -0.022], [0.0125, -0.018], [0.013, 0.008], [0.0095, 0.014]], WEBBING, { at: [0, y, 0], stuff: 'liso' }, 10);
  // Punta de widia y cesta.
  s.turned([[0, -1.122], [0.0028, -1.12], [0.0045, -1.096], [0.0085, -1.066], [0.0085, -1.04]], WEBBING, { stuff: 'liso' }, 9);
  s.turned([[0.008, -1.042], [0.02, -1.046], [0.034, -1.04], [0.0345, -1.036], [0.02, -1.04], [0.0085, -1.03]], WEBBING, { stuff: 'liso' }, 14);
  // Puño de corcho con la forma de los dedos y su dragonera.
  s.turned([[0.0095, -0.075], [0.0145, -0.07], [0.0165, -0.052], [0.0148, -0.036], [0.0168, -0.02], [0.0152, -0.004], [0.0168, 0.012], [0.0158, 0.03], [0.018, 0.048], [0.0165, 0.058]], '#b98a5a', { stuff: 'corteza' }, 12);
  s.turned([[0.016, 0.054], [0.0225, 0.06], [0.0235, 0.07], [0.0185, 0.08], [0, 0.083]], WEBBING, { stuff: 'liso', scale: [1, 1, 1.15] }, 12);
  s.of('tela').limb([[0, 0.062, -0.016], [0.012, 0.03, -0.045], [0.016, -0.045, -0.046], [0.006, -0.1, -0.024], [-0.008, -0.06, -0.03], [-0.004, 0.01, -0.034], [0, 0.06, -0.016]], [0.0042, 0.005, 0.0062, 0.0062, 0.0062, 0.005, 0.0042], '#3a4148', { sides: 5, steps: 4 });
  return s.build({ shade: false });
}

/** Taza de hierro esmaltado, con sus desconchones y el borde azul. */
export const mugGeometry = (): THREE.BufferGeometry => {
  const s = new Sculpt(6).of('liso');
  s.turned([[0, -0.042], [0.034, -0.042], [0.0385, -0.037], [0.0405, -0.02], [0.0415, 0.036], [0.0445, 0.0425]], '#ece5d3', {}, 24)
    .turned([[0.0385, 0.041], [0.0365, 0.026], [0, 0.026]], '#ddd5c2', {}, 24)
    .turned([[0.0372, 0.0285], [0, 0.0288]].reverse() as [number, number][], '#5a3a28', {}, 20)
    .ring(0.0432, 0.0027, '#2f7183', { at: [0, 0.0425, 0], rot: [Math.PI / 2, 0, 0] })
    .limb([[0.039, 0.024, 0], [0.058, 0.027, 0], [0.069, 0.008, 0], [0.06, -0.017, 0], [0.039, -0.021, 0]], [0.0052, 0.0058, 0.0058, 0.0058, 0.0052], '#ece5d3', { sides: 7, steps: 4 });
  for (const [a, y, r] of [[0.8, -0.028, 0.0045], [2.6, 0.022, 0.0035], [4.4, -0.034, 0.004]] as const) s.ball(r, '#33414a', { at: [Math.cos(a) * 0.0405, y, Math.sin(a) * 0.0405], scale: [1, 0.8, 1], rot: [0, -a, 0] }, 6);
  return s.build({ shade: false });
};

export const tomatoGeometry = (): THREE.BufferGeometry => {
  const s = new Sculpt(8).of('liso');
  s.add(grid(40, 14, (u, v) => {
    const a = u * TAU;
    const b = (v - 0.5) * Math.PI;
    const r = 0.044 * Math.cos(b) * (1 - 0.07 * (1 - Math.abs(Math.sin(a * 2.5)) ** 0.5) * Math.cos(b));
    return [Math.sin(a) * r, Math.sin(b) * 0.036 - 0.007 * g(r, 0.014) * Math.max(0, Math.sin(b)), Math.cos(a) * r];
  }, (_u, v) => blend('#b8391f', '#de5e38', v), { loop: true }), '#ffffff');
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * TAU + 0.2;
    const [x, z] = [Math.sin(a), Math.cos(a)];
    s.add(lock([[0, 0.031, 0], [x * 0.015, 0.0385, z * 0.015], [x * 0.03, 0.033, z * 0.03], [x * 0.037, 0.035, z * 0.037]], () => [0, 1, 0], 0.013, 0.003, 0.6), '#4a7a4c');
  }
  return s.limb([[0, 0.029, 0], [0.001, 0.042, 0], [0.005, 0.052, 0.002]], [0.0042, 0.003, 0.0036], '#5d8a55', { sides: 6, steps: 2 }).build({ shade: false });
};
