/** El perro: conoce el camino mejor que nadie. Tres razas, un mismo esqueleto. */
import * as THREE from 'three';
import { CLOTHS, COATS, DEFAULT_LOOK } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import { Body, skeleton, skinned, solve } from './body.ts';
import type { Grip, Rig } from './body.ts';
import type { Vec3 } from './geo.ts';
import { clamp, damp, lerp, smooth, TAU, track } from './math.ts';

const INKY = '#1d2f38';

type Leg = 'FL' | 'FR' | 'HL' | 'HR';
const LEGS: readonly Leg[] = ['FL', 'FR', 'HL', 'HR'];
type Bone = 'body' | 'chest' | 'neck' | 'head' | 'earL' | 'earR' | 'tail1' | 'tail2' | 'tail3' | `${'up' | 'low' | 'paw'}${Leg}`;

interface Breed {
  /** Altura de la cruz, medio largo entre patas y grosor del pecho y la barriga. */
  high: number; long: number; chest: number; belly: number; wide: number;
  /** Pata: grosor. Cabeza: tamaño, y largo del hocico. */
  leg: number; head: number; muzzle: number;
  /** Cuánto se levanta el cuello. */
  neck: Vec3;
  ear: 'media' | 'larga' | 'caida';
  tail: number;
  stride: number;
}

const BREEDS: Record<Exclude<Look['dog'], 'no'>, Breed> = {
  ratonera: { high: 0.315, long: 0.165, chest: 0.122, belly: 0.096, wide: 0.068, leg: 0.03, head: 1.1, muzzle: 0.86, neck: [0, 0.105, 0.085], ear: 'media', tail: 0.17, stride: 0.56 },
  salchicha: { high: 0.21, long: 0.265, chest: 0.106, belly: 0.09, wide: 0.066, leg: 0.028, head: 0.92, muzzle: 1.32, neck: [0, 0.12, 0.09], ear: 'larga', tail: 0.23, stride: 0.42 },
  mastin: { high: 0.6, long: 0.3, chest: 0.205, belly: 0.17, wide: 0.115, leg: 0.05, head: 1.55, muzzle: 1.05, neck: [0, 0.15, 0.17], ear: 'caida', tail: 0.4, stride: 1.12 },
};

interface Build { breed: Breed; plan: (readonly [Bone, Bone | null, Vec3])[]; joints: Record<Leg, Vec3>; upper: number; lower: number; paw: number }

function measure(breed: Breed): Build {
  const { high, long, chest, wide } = breed;
  const root = high - 0.01;
  // La articulación queda dentro del cuerpo; la pata se ve de ahí para abajo.
  const hipY = high - chest * 0.25;
  const paw = Math.max(0.045, high * 0.17);
  const reachable = hipY - paw;
  const upper = reachable * 0.54;
  const lower = reachable * 0.56;
  const joints = { FL: [wide, hipY, long], FR: [-wide, hipY, long], HL: [wide * 0.95, hipY, -long], HR: [-wide * 0.95, hipY, -long] } as Record<Leg, Vec3>;
  const chestAt: Vec3 = [0, root, long * 0.35];
  const neckAt: Vec3 = [0, high + chest * 0.42, long + chest * 0.4];
  const headAt: Vec3 = [neckAt[0], neckAt[1] + breed.neck[1], neckAt[2] + breed.neck[2]];
  const h = breed.head;
  const tail: Vec3 = [0, high + chest * 0.52, -long - chest * 0.72];
  const t = breed.tail / 3;
  const plan: Build['plan'] = [
    ['body', null, [0, root, -long * 0.6]], ['chest', 'body', chestAt], ['neck', 'chest', neckAt], ['head', 'neck', headAt],
    ['earL', 'head', [headAt[0] + 0.062 * h, headAt[1] + 0.068 * h, headAt[2] - 0.012 * h]], ['earR', 'head', [headAt[0] - 0.062 * h, headAt[1] + 0.068 * h, headAt[2] - 0.012 * h]],
    ['tail1', 'body', tail], ['tail2', 'tail1', [0, tail[1] + t, tail[2]]], ['tail3', 'tail2', [0, tail[1] + t * 2, tail[2]]],
  ];
  for (const leg of LEGS) {
    const [x, y, z] = joints[leg];
    plan.push([`up${leg}`, leg[0] === 'F' ? 'chest' : 'body', [x, y, z]], [`low${leg}`, `up${leg}`, [x, y - upper, z]], [`paw${leg}`, `low${leg}`, [x, y - upper - lower, z]]);
  }
  return { breed, plan, joints, upper, lower, paw };
}

function dogGeometry(look: Look, { breed, plan, joints, upper, lower, paw }: Build): THREE.BufferGeometry {
  const b = new Body<Bone>(plan.map(([name]) => name));
  const at = Object.fromEntries(plan.map(([name, , p]) => [name, p])) as Record<Bone, Vec3>;
  const { high, long, chest, belly, head: h } = breed;
  const [base, spots] = COATS[look.coat]!;
  // Los tricolores llevan el fuego en patas, morro y cejas; los demás, manchas sobre el pelaje.
  const points = look.coat === 1 || look.coat === 2 || look.coat === 4;
  const back = base;
  const accent = spots;
  const soft = (c: string, k: number) => `#${new THREE.Color(c).lerp(new THREE.Color(k < 0 ? '#1c2230' : '#fff6e6'), Math.abs(k)).getHexString()}`;
  const cy = high + chest * 0.02;
  const along = (z: number): Grip<Bone> => { const t = smooth(-long * 0.35, long * 0.55, z); return [['body', 1 - t], ['chest', t]]; };

  // Tronco: pecho hondo, cintura recogida.
  b.loft([
    { at: -long - chest * 0.86, r: 0.004, off: [0, cy + chest * 0.12], paint: back, grip: 'body' },
    { at: -long - chest * 0.74, r: [belly * 0.55, belly * 0.6], off: [0, cy + chest * 0.12], grip: 'body' },
    { at: -long - chest * 0.3, r: [belly * 0.96, belly * 1.02], off: [0, cy + chest * 0.08], grip: 'body' },
    { at: -long * 0.45, r: [belly * 0.92, belly * 0.94], off: [0, cy + chest * 0.12], grip: along(-long * 0.45) },
    { at: long * 0.2, r: [chest * 0.86, chest * 0.96], off: [0, cy + chest * 0.03], grip: along(long * 0.2) },
    { at: long * 0.75, r: [chest * 0.9, chest * 1.05], off: [0, cy - chest * 0.01], grip: 'chest' },
    { at: long + chest * 0.42, r: [chest * 0.7, chest * 0.82], off: [0, cy + chest * 0.06], grip: 'chest' },
    { at: long + chest * 0.78, r: [chest * 0.32, chest * 0.4], off: [0, cy + chest * 0.1], grip: 'chest' },
    { at: long + chest * 0.86, r: 0.004, off: [0, cy + chest * 0.1], grip: 'chest' },
  ], { axis: 'z', sides: 22, detail: 2 });
  if (!points) {
    b.ball(chest * 0.86, accent, along(-long * 0.2), { at: [chest * 0.18, cy + chest * 0.24, -long * 0.2], scale: [0.94, 0.86, 1.3] }, 16);
    b.ball(belly * 0.6, accent, 'body', { at: [-belly * 0.22, cy + chest * 0.44, -long - chest * 0.12], scale: [1.1, 0.9, 1.1] }, 14);
  } else {
    b.ball(chest * 0.62, accent, 'chest', { at: [0, cy - chest * 0.02, long + chest * 0.44], scale: [0.92, 1.02, 0.66] }, 14);
  }

  // Cuello: de la cruz a la nuca.
  const n = at.neck;
  const c = at.head;
  const slope = Math.atan2(c[2] - n[2], c[1] - n[1]);
  const neck = new THREE.CylinderGeometry(0.062 * h, chest * 0.66, Math.hypot(c[1] - n[1], c[2] - n[2]) + chest * 0.62, 18, 5, true);
  const axis = new THREE.Vector3(0, Math.cos(slope), Math.sin(slope));
  b.add(neck, back, (p) => {
    const t = clamp(((p.y - n[1]) * axis.y + (p.z - n[2]) * axis.z) / Math.hypot(c[1] - n[1], c[2] - n[2]), 0, 1);
    return t < 0.3 ? [['chest', 1 - t / 0.3], ['neck', t / 0.3]] : [['neck', 1 - (t - 0.3) / 0.7], ['head', (t - 0.3) / 0.7]];
  }, { at: [0, (n[1] + c[1]) / 2 - axis.y * chest * 0.22, (n[2] + c[2]) / 2 - axis.z * chest * 0.22], rot: [slope, 0, 0] });
  // Pañuelo, a juego con la ropa de quien lo pasea.
  const kerchief = CLOTHS[look.hatColor]!;
  const along2 = 0.36;
  const k: Vec3 = [0, n[1] + (c[1] - n[1]) * along2, n[2] + (c[2] - n[2]) * along2];
  const round = lerp(chest * 0.58, 0.066 * h, 0.55);
  b.ring(round, round * 0.2, kerchief, 'neck', { at: k, rot: [Math.PI / 2 + slope, 0, 0], scale: [1, 1, 1.4] });
  b.add(new THREE.ConeGeometry(round * 0.86, round * 1.5, 3), kerchief, 'neck', { at: [0, k[1] - round * 0.86, k[2] + round * 0.94], rot: [Math.PI - 0.32, 0, 0], scale: [1, 1, 0.24] });

  // Cabeza, modelada en el origen y llevada a su sitio.
  const put = (x: number, y: number, z: number): Vec3 => [c[0] + x * h, c[1] + y * h, c[2] + z * h];
  const m = breed.muzzle;
  const face = points ? accent : base;
  b.ball(0.088 * h, base, 'head', { at: put(0, 0.03, 0.012), scale: [0.96, 0.94, 1.02] }, 20);
  b.loft([
    { at: 0.03, r: [0.06, 0.056], off: [0, 0.008], paint: face, grip: 'head' }, { at: 0.075, r: [0.05, 0.045], off: [0, 0.004] }, { at: 0.075 + 0.05 * m, r: [0.038, 0.035], off: [0, -0.002] }, { at: 0.075 + 0.082 * m, r: [0.03, 0.028], off: [0, -0.001] }, { at: 0.075 + 0.094 * m, r: 0.004, off: [0, 0] },
  ].map((r) => ({ ...r, at: c[2] + r.at * h, r: Array.isArray(r.r) ? [r.r[0]! * h, r.r[1]! * h] as const : (r.r as number) * h, off: [0, c[1] + r.off[1]! * h] as const, grip: 'head' as const })), { axis: 'z', sides: 18, detail: 2 });
  const tip = 0.075 + 0.088 * m;
  b.ball(0.0165 * h, INKY, 'head', { at: put(0, 0.018, tip), scale: [1.2, 0.86, 0.9] }, 12);
  b.cord([put(0, 0.004, tip + 0.002), put(0, -0.014, tip - 0.004)], 0.003 * h, INKY, 'head');
  for (const s of [-1, 1]) b.cord([put(0, -0.014, tip - 0.004), put(s * 0.016, -0.021, tip - 0.016), put(s * 0.031, -0.012, tip - 0.044)], 0.003 * h, INKY, 'head');
  b.ball(0.014 * h, '#c9685c', 'head', { at: put(0.004, -0.031, tip - 0.018), scale: [0.95, 1.1, 0.5], rot: [0.2, 0, 0.1] }, 10);
  if (breed.ear === 'caida') for (const s of [-1, 1]) b.ball(0.03 * h, face, 'head', { at: put(s * 0.026, -0.016, tip - 0.044), scale: [0.72, 1, 1] }, 12);
  for (const s of [-1, 1]) {
    if (!points) b.ball(0.06 * h, accent, 'head', { at: put(s * 0.042, 0.05, 0.036), scale: [0.84, 1, 0.94] }, 18);
    if (points) b.ball(0.0115 * h, accent, 'head', { at: put(s * 0.03, 0.09, 0.075), scale: [1.1, 0.8, 0.6] }, 8);
    b.ball(0.0128 * h, INKY, 'head', { at: put(s * 0.04, 0.056, 0.09), scale: [0.9, 1.15, 0.6], rot: [0, s * 0.42, 0] }, 12);
    b.ball(0.0036 * h, '#ffffff', 'head', { at: put(s * 0.04 + 0.004, 0.062, 0.098) }, 6);
    const bone = s > 0 ? 'earL' : 'earR';
    const e = at[bone];
    const tint = points ? soft(back, -0.18) : accent;
    if (breed.ear === 'media') {
      // Media oreja levantada y la punta caída.
      b.add(new THREE.ConeGeometry(0.04 * h, 0.088 * h, 14), tint, bone, { at: [e[0] + s * 0.012 * h, e[1] + 0.026 * h, e[2] - 0.004 * h], scale: [1, 1, 0.42], rot: [0.1, s * 0.55, s * -0.36] });
      b.add(new THREE.ConeGeometry(0.03 * h, 0.062 * h, 14), soft(tint, -0.16), bone, { at: [e[0] + s * 0.026 * h, e[1] + 0.036 * h, e[2] + 0.017 * h], scale: [0.95, 1, 0.36], rot: [2.62, s * -0.35, s * 0.16] });
    } else {
      const drop = breed.ear === 'larga' ? 0.132 : 0.098;
      b.loft([
        { at: 0.008, r: [0.008, 0.014], off: [0, 0] }, { at: -0.002, r: [0.012, 0.026], off: [s * 0.012, 0] }, { at: -drop * 0.4, r: [0.01, 0.036], off: [s * 0.027, 0.004] }, { at: -drop * 0.8, r: [0.009, 0.034], off: [s * 0.03, 0.01] }, { at: -drop, r: [0.004, 0.012], off: [s * 0.029, 0.012] },
      ].map((r) => ({ at: e[1] + r.at * h, r: [r.r[0]! * h, r.r[1]! * h] as const, off: [e[0] + r.off[0]! * h, e[2] + r.off[1]! * h] as const, paint: tint, grip: bone as Bone })), { sides: 12, detail: 2 });
    }
  }

  // Cola en tres tramos.
  const t0 = at.tail1;
  const len = breed.tail;
  b.loft([0, 0.25, 0.5, 0.75, 1].map((f) => ({
    at: t0[1] - 0.01 + f * len, r: lerp(breed.leg * 0.95, breed.leg * (breed.ear === 'caida' ? 0.62 : 0.34), f), off: [0, t0[2]] as const,
    paint: f >= 0.75 && !points ? base : f >= 0.75 ? accent : points ? back : accent,
    grip: (f < 0.35 ? [['tail1', 1 - f], ['tail2', f]] : f < 0.7 ? [['tail2', 0.8], ['tail3', 0.2]] : 'tail3') as Grip<Bone>,
  })).concat([{ at: t0[1] + len + 0.008, r: 0.003, off: [0, t0[2]] as const, paint: points ? accent : base, grip: 'tail3' }]), { sides: 10, detail: 2 });

  // Patas.
  const w = breed.leg;
  const sock = points ? accent : soft(base, 0.2);
  for (const leg of LEGS) {
    const [x, y, z] = joints[leg];
    const hind = leg[0] === 'H';
    const knee = y - upper;
    const heel = knee - lower;
    const grip = (h2: number): Grip<Bone> => { const t = smooth(knee - w * 1.2, knee + w * 1.2, h2); return [[`low${leg}`, 1 - t], [`up${leg}`, t]]; };
    b.loft([
      { at: y + w * 1.7, r: 0.004, paint: back, grip: grip(y) }, { at: y + w * 1.4, r: [w * 1.1, w * 1.6], grip: grip(y) },
      { at: y, r: hind ? [w * 1.5, w * 2.5] : [w * 1.35, w * 1.8], grip: grip(y) }, { at: y - upper * 0.5, r: hind ? [w * 1.3, w * 2] : [w * 1.2, w * 1.4], grip: grip(y - upper * 0.5) },
      { at: knee, r: [w * 0.98, w * 1.08], paint: sock, grip: grip(knee) }, { at: knee - lower * 0.55, r: w * 0.78, grip: grip(knee - lower * 0.55) }, { at: heel, r: w * 0.76, grip: `low${leg}` }, { at: heel - w * 0.4, r: w * 0.5, grip: `low${leg}` },
    ], { at: [x, 0, z], sides: 14, detail: 2 });
    b.loft([
      { at: heel + w * 0.5, r: w * 0.6, paint: sock, grip: `paw${leg}` }, { at: heel, r: w * 0.78 }, { at: heel - paw * 0.55, r: [w * 0.86, w * 0.92], off: [0, w * 0.1] },
      { at: heel - paw * 0.85, r: [w * 1.12, w * 1.5], off: [0, w * 0.55] }, { at: heel - paw + 0.002, r: [w * 1.08, w * 1.42], off: [0, w * 0.55] }, { at: heel - paw, r: 0.004, off: [0, w * 0.5] },
    ], { at: [x, 0, z], sides: 14, detail: 1 });
  }
  return b.build();
}

export class Dog {
  readonly root = new THREE.Group();
  private readonly figure = new THREE.Group();
  private build: Build = measure(BREEDS.ratonera);
  private rig: Rig<Bone> | null = null;
  private mesh: THREE.SkinnedMesh | null = null;
  private key = '';
  private phase = 0;
  private time = 3;
  private moving = 0;
  private sitting = 0;
  private hop = 0;
  /** Si hoy hay perro. */
  present = true;

  constructor(look: Look = DEFAULT_LOOK) {
    this.root.add(this.figure);
    this.wear(look);
  }

  wear(look: Look): void {
    const key = [look.dog, look.coat, look.hatColor].join();
    if (key === this.key) return;
    this.key = key;
    this.dispose();
    this.present = look.dog !== 'no';
    if (look.dog === 'no') return;
    this.build = measure(BREEDS[look.dog]);
    const { plan } = this.build;
    this.rig = skeleton(plan, this.figure);
    this.mesh = skinned(dogGeometry(look, this.build), this.rig, plan.map(([name]) => name), plan.map(([, , at]) => at));
    this.figure.add(this.mesh);
    this.update(0, 0, false);
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    this.mesh?.skeleton.dispose();
    this.figure.clear();
    this.mesh = null;
    this.rig = null;
  }

  update(dt: number, moved: number, sit: boolean, happy = false): void {
    const { rig, build } = this;
    if (!rig) return;
    const { breed, joints, upper, lower, paw } = build;
    const { high, long } = breed;
    this.time += dt;
    const speed = dt > 0 ? moved / dt : 0;
    const size = this.root.scale.x || 1;
    this.phase = (this.phase + moved / size / breed.stride) % 1;
    this.moving = damp(this.moving, Math.min(1, speed / 0.5), 9, dt);
    this.sitting = damp(this.sitting, sit && speed < 0.15 ? 1 : 0, 5, dt);
    this.hop = damp(this.hop, happy && speed < 0.3 ? 1 : 0, 6, dt);
    const m = this.moving;
    const s = this.sitting * (1 - m);
    const t = this.time;
    const p = this.phase;
    const jump = Math.abs(Math.sin(t * 5.4)) * high * 0.42 * this.hop * (1 - s);

    // Cuerpo: rebota dos veces por ciclo; sentado, la grupa baja y el pecho se levanta.
    const bounce = Math.cos((p - 0.12) * 2 * TAU) * high * 0.03 * m;
    const drop = s * (high * 0.52);
    const pitch = -s * Math.atan2(drop * 0.94, long * 2) - Math.sin(t * 5.4) * 0.1 * this.hop * (1 - s);
    rig.body.position.set(0, high - 0.01 - bounce - drop + jump, -long * 0.6 + s * long * 0.55);
    rig.body.rotation.set(pitch, Math.sin(p * TAU) * 0.05 * m, Math.cos(p * TAU) * 0.035 * m, 'YXZ');
    rig.chest.rotation.set(-s * 0.12, -Math.sin(p * TAU) * 0.08 * m, -Math.cos(p * TAU) * 0.03 * m, 'YXZ');
    const look = Math.sin(t * 0.6) * smooth(0, 0.5, Math.sin(t * 0.23 + 0.6)) * (1 - m * 0.7);
    const pant = Math.sin(t * 11) * 0.012 * (1 - s * 0.4);
    rig.neck.rotation.set(-pitch * 0.45 + 0.12 * m + Math.cos((p - 0.2) * 2 * TAU) * 0.045 * m, look * 0.4, 0, 'YXZ');
    // La cabeza ladeada, que siempre funciona.
    const tilt = s * smooth(0.55, 0.75, Math.sin(t * 0.41));
    rig.head.rotation.set(-pitch * 0.62 + pant - 0.06 * m, look * 0.6, tilt * 0.34, 'YXZ');
    const flap = Math.cos((p - 0.3) * 2 * TAU) * 0.22 * m + Math.sin(t * 10.8) * 0.25 * this.hop;
    rig.earL.rotation.set(0, 0, 0.06 + flap);
    rig.earR.rotation.set(0, 0, -0.06 - flap);
    const wag = Math.sin(t * lerp(7 + m * 5, 21, this.hop)) * (0.22 + 0.2 * m + 0.35 * this.hop);
    const curl = breed.ear === 'caida' ? -1.7 : -0.75;
    rig.tail1.rotation.set(curl - pitch * 0.8 - s * 0.35, 0, wag * 0.5);
    rig.tail2.rotation.set(0.38, 0, wag * 0.6);
    rig.tail3.rotation.set(0.42, 0, wag * 0.7);

    rig.body.updateMatrix();
    rig.chest.updateMatrix();
    trunk.copy(rig.body.matrix);
    fore.copy(trunk).multiply(rig.chest.matrix);
    for (const leg of LEGS) {
      const hind = leg[0] === 'H';
      const left = leg[1] === 'L';
      const [x, y, z] = joints[leg];
      const parent = hind ? trunk : fore;
      const from = hind ? build.plan[0]![2] : build.plan[1]![2];
      joint.set(x - from[0], y - from[1], z - from[2]).applyMatrix4(parent);
      turn.setFromRotationMatrix(parent);
      // Trote: cada mano va a la vez que el pie del otro lado.
      const u = (p + (hind === left ? 0.5 : 0) + (hind ? 0.03 : 0)) % 1;
      const reach2 = breed.stride * 0.25;
      let step: number;
      let lift = 0;
      let roll = 0;
      if (u < 0.5) {
        step = reach2 * (1 - 4 * u);
        roll = smooth(0.36, 0.5, u) * 0.7;
      } else {
        const v = (u - 0.5) * 2;
        step = track([[0, -reach2], [0.5, reach2 * 0.15], [0.85, reach2 * 1.08], [1, reach2]], v);
        lift = Math.sin(v * Math.PI) * high * (hind ? 0.2 : 0.25);
        roll = track([[0, 0.7], [0.35, 1.15], [0.8, 0.1], [1, -0.08]], v);
      }
      const stand = z + (hind ? -0.015 : 0.005) * (1 - s);
      const seatZ = hind ? z + long * 1.02 + high * 0.12 : z + s * long * 0.3;
      const height = paw * lerp(1, 0.98, m);
      const pawPitch = roll * m;
      target.set(x * lerp(1, 0.92, m) + s * (hind ? Math.sign(x) * breed.wide * 0.55 : 0), height * Math.cos(pawPitch) + lift * m + jump * (hind ? 0.55 : 1), lerp(stand + step * m, seatZ, s) - Math.sin(pawPitch) * height * 0.6);
      // La rodilla de atrás sale hacia delante; el codo, hacia atrás.
      if (hind) front.set(s * Math.sign(x) * 0.5, 0, 1);
      else front.set(0, 0, -1);
      solve(joint, target, upper, lower, front, hind ? 1 : -1, up, low);
      rig[`up${leg}`].quaternion.copy(turn).invert().multiply(up);
      rig[`low${leg}`].quaternion.copy(up).invert().multiply(low);
      paws.setFromAxisAngle(X, pawPitch);
      rig[`paw${leg}`].quaternion.copy(low).invert().multiply(paws);
    }
  }
}

const X = new THREE.Vector3(1, 0, 0);
const trunk = new THREE.Matrix4();
const fore = new THREE.Matrix4();
const joint = new THREE.Vector3();
const target = new THREE.Vector3();
const front = new THREE.Vector3();
const turn = new THREE.Quaternion();
const up = new THREE.Quaternion();
const low = new THREE.Quaternion();
const paws = new THREE.Quaternion();
