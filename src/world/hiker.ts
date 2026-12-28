/**
 * El senderista en movimiento. Cada postura dice dónde van la cadera, los pies
 * y las manos; las posturas se mezclan y después rodillas y codos se resuelven
 * solos. Así, al andar, el pie que pisa se queda clavado en el suelo.
 */
import * as THREE from 'three';
import { DEFAULT_LOOK } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import { skeleton, skinned, solve } from './body.ts';
import type { Rig } from './body.ts';
import { ANKLE, FOREARM, HIKER_RIG, HIP_X, HIP_Y, hikerGeometry, mugGeometry, SHIN, STICK, THIGH, tomatoGeometry, UPPER_ARM } from './hiker-body.ts';
import type { HikerGeometry, Joint } from './hiker-body.ts';
import { clamp, damp, lerp, smooth, TAU, track } from './math.ts';
import { drawn } from './toon.ts';

export type Pose = 'walk' | 'stand' | 'sit' | 'cheer';
const POSES: readonly Pose[] = ['walk', 'stand', 'sit', 'cheer'];

/** Metros que avanza en un ciclo completo de dos pasos. */
const STRIDE = 1.3;
/** Parte del ciclo en que cada pie está en el suelo. */
const DUTY = 0.62;
/** Dónde cae el pie respecto a la cadera al empezar a pisar. */
const LANDING = 0.315;
const PELVIS = HIP_Y + 0.03;
/** Del tobillo al talón y a la bola del pie. */
const HEEL = -0.055;
const BALL = 0.115;

/* Casillas de una postura. */
const HIP = 0;        // x y z y giros x y z de la cadera
const SPINE = 6;      // giros de la cintura
const CHEST = 9;      // giros del pecho
const HEAD = 12;      // giros de la cabeza
const FEET = 15;      // por pie: x y z, cabeceo, giro y dedos
const HANDS = 27;     // por mano: x y z respecto al hombro, apertura del codo y giros de muñeca
const TIPS = 41;      // por bastón: x y z de la punta
const SIZE = 47;
type Stance = Float32Array;

const JOINTS = HIKER_RIG.map(([name]) => name);
const PLACES = HIKER_RIG.map(([, , at]) => at);
const PLACE = Object.fromEntries(HIKER_RIG.map(([name, , at]) => [name, at])) as Record<Joint, readonly [number, number, number]>;
const SHOULDER_X = PLACE.armL[0];

/** Sube y baja una vez entre `from` y `to`, con entrada y salida suaves. */
const bump = (t: number, from: number, to: number, ease = 0.35) => smooth(from, from + ease, t) * smooth(to, to - ease, t);

const foot = { y: 0, z: 0, pitch: 0, toe: 0 };
/** Giro del tobillo alrededor de un punto del suelo, talón o bola del pie. */
function pivot(z: number, offset: number, pitch: number): void {
  const cos = Math.cos(pitch);
  const sin = Math.sin(pitch);
  foot.y = ANKLE * cos + offset * sin;
  foot.z = z + offset + ANKLE * sin - offset * cos;
  foot.pitch = pitch;
}

/** Dónde está un pie en cada momento `u` de su ciclo: 0 es el talón tocando el suelo. */
function gait(u: number): typeof foot {
  if (u < DUTY) {
    // Apoyado: la huella se va quedando atrás al mismo ritmo que se avanza.
    const print = LANDING - STRIDE * u;
    if (u < 0.1) pivot(print, HEEL, -0.36 * (1 - smooth(0, 0.1, u)));
    else if (u < 0.34) pivot(print, HEEL, 0);
    else pivot(print, BALL, 1.0 * ((u - 0.34) / (DUTY - 0.34)) ** 1.7);
    foot.toe = foot.pitch > 0 ? -foot.pitch * 0.92 : 0;
    return foot;
  }
  // En el aire: el talón sube, la rodilla pasa por debajo y la puntera se levanta para aterrizar.
  const t = (u - DUTY) / (1 - DUTY);
  pivot(LANDING - STRIDE * DUTY, BALL, 1.0);
  const { y, z } = foot;
  pivot(LANDING, HEEL, -0.36);
  const { y: y1, z: z1 } = foot;
  foot.y = track([[0, y], [0.3, 0.262], [0.66, 0.142], [0.88, 0.15], [1, y1]], t);
  foot.z = track([[-0.12, z + 0.04], [0, z], [0.5, -0.02], [0.88, z1 + 0.022], [1, z1]], t);
  foot.pitch = track([[0, 1.0], [0.22, 0.86], [0.62, 0.02], [0.84, -0.32], [1, -0.36]], t);
  foot.toe = -0.92 * smooth(0.3, 0, t) + 0.12 * bump(t, 0.4, 1, 0.3);
  return foot;
}

export class Hiker {
  readonly root = new THREE.Group();
  /** La mochila, para dejarla en el suelo durante los descansos. */
  readonly pack = new THREE.Group();
  private readonly figure = new THREE.Group();
  private readonly rig: Rig<Joint>;
  private readonly worn = new THREE.Group();
  private readonly belt = new THREE.Group();
  private readonly sticks: [THREE.Group, THREE.Group];
  private readonly mug: THREE.Mesh;
  private readonly tomato: THREE.Mesh;
  private body: THREE.SkinnedMesh | null = null;
  private geometry: HikerGeometry | null = null;
  private look: Look | null = null;
  private key = '';
  private packLift = 0;
  private girth = 1;

  private readonly weights: Record<Pose, number> = { walk: 0, stand: 1, sit: 0, cheer: 0 };
  private readonly stance: Stance = new Float32Array(SIZE);
  private readonly part: Stance = new Float32Array(SIZE);
  private phase = 0;
  private time = Math.random() * 10;
  /** Segundos que lleva en la postura actual. */
  private held = 0;
  private pose: Pose = 'stand';
  private blink = 2;
  private grade = 0;
  private readonly sway = { y: 0, v: 0, last: 0, swing: 0, sv: 0, yaw: 0 };
  /** Altura del asiento respecto al suelo. */
  seatHeight = 0.48;

  constructor(look: Look = DEFAULT_LOOK) {
    this.root.add(this.figure);
    this.rig = skeleton(HIKER_RIG, this.figure);
    this.rig.chest.add(this.pack, this.worn);
    this.rig.hips.add(this.belt);
    this.rig.lids.scale.setScalar(0.88);
    this.rig.mouth.scale.setScalar(0.88);
    this.sticks = [new THREE.Group(), new THREE.Group()];
    this.figure.add(...this.sticks);
    this.mug = drawn(mugGeometry(), 0.5);
    this.tomato = drawn(tomatoGeometry(), 0.5);
    this.mug.position.set(-0.004, -0.062, 0.052);
    this.tomato.position.set(0.012, -0.075, 0.055);
    this.rig.handL.add(this.mug);
    this.rig.handR.add(this.tomato);
    for (const prop of [this.mug, this.tomato]) prop.receiveShadow = false;
    this.wear(look);
  }

  /** Cambia de aspecto sin perder el paso. */
  wear(look: Look): void {
    const key = JSON.stringify(look);
    if (key === this.key) return;
    this.key = key;
    this.look = look;
    this.strip();
    const made = (this.geometry = hikerGeometry(look));
    this.body = skinned(made.body, this.rig, JOINTS, PLACES);
    this.figure.add(this.body);
    const put = (geo: THREE.BufferGeometry | null, parent: THREE.Object3D) => {
      if (!geo) return;
      const mesh = drawn(geo, 0.5);
      mesh.receiveShadow = false;
      parent.add(mesh);
    };
    put(made.pack, this.pack);
    put(made.straps, this.worn);
    put(made.belt, this.belt);
    this.sticks.forEach((stick, i) => {
      const used = look.sticks === 'dos' || (look.sticks !== 'no' && i === 1);
      if (used) put(made.stick, stick);
      stick.userData.used = used;
    });
    made.pack?.computeBoundingBox();
    this.packLift = made.pack ? -made.pack.boundingBox!.min.y : 0;
    this.girth = { menuda: 0.9, media: 1, grande: 1.17 }[look.build];
    // La talla cambia la estatura; las piernas siguen llegando al suelo porque todo escala a la vez.
    this.figure.scale.setScalar({ menuda: 0.93, media: 1, grande: 1.05 }[look.build]);
    if (this.pack.parent === this.rig.chest) this.pack.position.set(0, -0.2, -0.118 * this.girth);
  }

  /** De 0 a 1, cuánto se ha sentado ya. */
  get sitting(): number {
    return this.weights.sit;
  }

  private strip(): void {
    this.body?.removeFromParent();
    this.body?.skeleton.dispose();
    for (const group of [this.pack, this.worn, this.belt, ...this.sticks]) group.clear();
    const old = this.geometry;
    if (old) for (const geo of [old.body, old.pack, old.straps, old.belt, old.stick]) geo?.dispose();
    this.geometry = null;
  }

  dispose(): void {
    this.strip();
    this.mug.geometry.dispose();
    this.tomato.geometry.dispose();
  }

  /** Lleva la mochila puesta o la deja en `ground`, en coordenadas de su padre. */
  carry(on: boolean, ground?: { parent: THREE.Object3D; position: THREE.Vector3; yaw: number }): void {
    if (on) {
      if (this.pack.parent !== this.rig.chest) this.rig.chest.add(this.pack);
      this.pack.position.set(0, -0.2, -0.118 * this.girth);
      this.pack.rotation.set(0, 0, 0);
      this.pack.scale.setScalar(1);
    } else if (ground) {
      if (this.pack.parent !== ground.parent) ground.parent.add(this.pack);
      this.pack.position.copy(ground.position);
      const size = this.root.scale.x * this.figure.scale.x;
      this.pack.position.y += this.packLift * size;
      this.pack.rotation.set(-0.12, ground.yaw, 0);
      this.pack.scale.setScalar(size);
    }
    this.worn.visible = this.belt.visible = on;
  }

  snap(pose: Pose): void {
    for (const key of POSES) this.weights[key] = key === pose ? 1 : 0;
    if (pose !== this.pose) this.held = 0;
    this.pose = pose;
  }

  /**
   * `moved` son los metros recorridos desde el fotograma anterior, y `grade`
   * lo que sube el suelo por cada metro hacia delante.
   */
  update(dt: number, pose: Pose, moved: number, grade = 0): void {
    this.time += dt;
    if (pose !== this.pose) {
      this.pose = pose;
      this.held = 0;
    } else this.held += dt;
    const size = this.root.scale.x * this.figure.scale.x || 1;
    this.phase = (this.phase + moved / size / STRIDE) % 1;
    this.grade = damp(this.grade, clamp(grade, -0.5, 0.5), 8, dt);
    const w = this.weights;
    for (const key of POSES) w[key] = damp(w[key], key === pose ? 1 : 0, key === 'walk' || pose === 'walk' ? 7 : 5, dt);

    const { stance, part } = this;
    stance.fill(0);
    let sum = 0;
    for (const key of POSES) {
      const k = w[key];
      if (k < 0.002) continue;
      part.fill(0);
      this[key](part);
      for (let i = 0; i < SIZE; i++) stance[i]! += part[i]! * k;
      sum += k;
    }
    for (let i = 0; i < SIZE; i++) stance[i]! /= sum;
    this.apply(stance, dt);
  }

  /* ---------------------------------------------------------------- */
  /* Posturas                                                          */
  /* ---------------------------------------------------------------- */

  private walk(s: Stance): void {
    const p = this.phase;
    const { grade } = this;
    const wave = (cycles: number, at: number) => Math.cos((p - at) * cycles * TAU);
    const glance = this.glance();
    const climb = Math.max(0, grade);
    // El cuerpo baja cuando los dos pies tocan el suelo y sube al pasar sobre uno.
    s.set([
      0.024 * wave(1, 0.31), PELVIS - 0.041 - 0.019 * wave(2, 0.055) - Math.abs(grade) * 0.09, 0.008 * wave(2, 0.42) + grade * 0.06,
      0.05 + grade * 0.22, -0.13 * wave(1, 0.02), 0.05 * wave(1, 0.29),
    ], HIP);
    s.set([0.045 + climb * 0.35, 0.09 * wave(1, 0.03), -0.045 * wave(1, 0.29)], SPINE);
    s.set([0.02 + 0.012 * wave(2, 0.2), 0.13 * wave(1, 0.05), -0.02 * wave(1, 0.31)], CHEST);
    // La cabeza compensa el vaivén: mira al frente mientras el resto se mueve.
    s.set([-0.1 - climb * 0.35 + 0.018 * wave(2, 0.15), -0.09 * wave(1, 0.04) + glance * 0.5, 0.01 * wave(1, 0.3)], HEAD);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      const u = (p + i * 0.5) % 1;
      const f = gait(u);
      const flat = smooth(0, 0.08, u) * smooth(DUTY + 0.1, DUTY - 0.2, u);
      s.set([side * (HIP_X - 0.012), f.y + grade * f.z, f.z, f.pitch - Math.atan(grade) * (0.45 + flat * 0.55), side * 0.09, f.toe], FEET + i * 6);
      // Cada brazo acompaña a la pierna contraria, con el codo algo más cerrado al ir hacia delante.
      const c = Math.cos((u - 0.03) * TAU);
      const go = -c;
      s.set([
        0.05 - Math.max(0, go) * 0.07, -0.492 + go * go * 0.012 + Math.max(0, go) * 0.066, 0.045 + go * 0.215,
        0.2, -0.06 - Math.max(0, go) * 0.12, 0, 0.05,
      ], HANDS + i * 7);
    }
    // Los bastones pisan con el pie contrario y se quedan clavados mientras se avanza.
    for (let i = 0; i < 2; i++) {
      if (!this.sticks[i]!.userData.used) continue;
      const side = i ? -1 : 1;
      const v = (p + (i ? 0 : 0.5) + 0.03) % 1;
      const long = STICK[this.look!.sticks as 'uno'];
      let hand: number;
      let lean: number;
      let lift = 0;
      const plant = 0.56;
      const from = 0.31;
      const to = 0.06;
      const angle = (z: number, t: number) => Math.asin(clamp((z - (0.13 - STRIDE * t)) / long, -0.9, 0.9));
      if (v < plant) {
        const t = v / plant;
        hand = lerp(from, to, t * t * (3 - 2 * t) * 0.5 + t * 0.5);
        lean = angle(hand, v);
      } else {
        const t = (v - plant) / (1 - plant);
        const e = t * t * (3 - 2 * t);
        hand = lerp(to, from, e) - 0.03 * Math.sin(t * Math.PI);
        lean = track([[-0.2, 0.55], [0, angle(to, plant)], [0.45, 0.42], [0.8, 0.12], [1, angle(from, 0)]], t);
        lift = 0.075 * Math.sin(t * Math.PI) ** 0.8;
      }
      const z = hand - Math.sin(lean) * long;
      s.set([side * 0.31, Math.max(0, lift) + grade * z, z], TIPS + i * 3);
      // La mano va donde manda el bastón: se guarda ya en coordenadas del cuerpo.
      this.grab[i]!.set(side * 0.285, Math.cos(lean) * long + lift + grade * z, hand);
    }
  }
  private readonly grab = [new THREE.Vector3(), new THREE.Vector3()];

  private stand(s: Stance): void {
    const t = this.time;
    const breath = Math.sin(t * 1.7);
    const shift = Math.sin(t * 0.42);
    const glance = this.glance();
    // De vez en cuando mira la hora. Le puede la curiosidad.
    const watch = bump(this.held % 14, 4.5, 8, 0.7) * (this.sticks[0].userData.used ? 0 : 1);
    s.set([shift * 0.026, PELVIS - 0.012, 0, 0, shift * 0.05, -shift * 0.045], HIP);
    s.set([0.01, 0, shift * 0.04], SPINE);
    s.set([-0.015 + breath * 0.012, glance * 0.16, 0], CHEST);
    s.set([-0.03 + watch * 0.42, glance * 0.62 * (1 - watch) + watch * 0.3, -shift * 0.02], HEAD);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      s.set([side * 0.115, ANKLE, i ? 0.03 : -0.02, 0, side * 0.22, 0], FEET + i * 6);
      const look = i ? 0 : watch;
      // Las manos descansan en los tirantes de la mochila.
      const strap = this.worn.visible && this.pack.children.length > 0;
      const rest = strap ? [-0.075, -0.17 + breath * 0.004, 0.19, 0.3, -1.0, 0, 0.3] : [0.07, -0.485, 0.035, 0.2, -0.08, 0, 0.06];
      const wrist = [-0.13, -0.15, 0.31, 0.95, -0.2, 0.6, 0.1];
      s.set(rest.map((v, k) => lerp(v, wrist[k]!, look)), HANDS + i * 7);
      const long = this.look!.sticks === 'no' ? 1 : STICK[this.look!.sticks];
      s.set([side * 0.36, 0, 0.27], TIPS + i * 3);
      this.lean[i]!.set(side * 0.3, long * 0.985, 0.19);
    }
  }
  private readonly lean = [new THREE.Vector3(), new THREE.Vector3()];

  private sit(s: Stance): void {
    const t = this.time;
    const breath = Math.sin(t * 1.5);
    const glance = this.glance();
    // Un descanso con su rutina: sorbo, bocado, cuello a un lado y a otro, y vuelta a empezar.
    const at = this.held % 27;
    const sip = bump(at, 3, 6, 0.8) + bump(at, 21, 24.4, 0.8);
    const bite = bump(at, 8.4, 9.9, 0.55) + bump(at, 10.8, 12.2, 0.5);
    const roll = smooth(14, 14.8, at) * smooth(20, 19.2, at) * Math.sin((at - 14.4) * 1.18);
    const chew = (smooth(9.4, 9.9, at) * smooth(14, 13.4, at)) * Math.sin(t * 9) * 0.02;
    const low = clamp((0.48 - this.seatHeight) / 0.3, 0, 1);
    s.set([0, this.seatHeight + 0.115, -0.05, -0.1 - low * 0.1, 0, 0], HIP);
    s.set([0.1 + low * 0.12, glance * 0.06, 0], SPINE);
    s.set([0.05 + breath * 0.014 - sip * 0.07, glance * 0.12, roll * 0.03], CHEST);
    s.set([-0.02 - sip * 0.2 + bite * 0.06 + chew, glance * 0.65 * (1 - sip) * (1 - bite) * (1 - Math.abs(roll)), roll * 0.42], HEAD);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      // Un pie lleva el compás.
      const tap = i ? Math.max(0, Math.sin(t * 3.1)) * 0.2 * smooth(0.3, 0.7, Math.sin(t * 0.29)) : 0;
      s.set([side * (0.125 + low * 0.03), ANKLE, 0.375 + low * 0.14 + (i ? 0.035 : 0), 0, side * 0.17, tap], FEET + i * 6);
      const busy = i ? bite : sip;
      const lap = i ? [0.0, -0.34 + low * 0.06, 0.27, 0.35, -0.35, 0, 0] : [-0.02, -0.31 + low * 0.06, 0.29, 0.3, -0.25, 0, 0];
      const mouth = i ? [-0.17, 0.085, 0.245, 0.55, -0.5, 0.25, -0.2] : [-0.165, 0.085, 0.215, 0.6, -0.25, 0.2, -0.1];
      s.set(lap.map((v, k) => lerp(v, mouth[k]!, busy)), HANDS + i * 7);
      s.set([side * 0.4, 0, 0.3], TIPS + i * 3);
    }
    this.sip = sip;
  }
  private sip = 0;

  private cheer(s: Stance): void {
    const t = this.held;
    const period = 0.78;
    const jumps = 3;
    const jumping = t < period * jumps;
    const u = (t % period) / period;
    // Tres saltos con impulso y caída; después, brazos en jarras y a mirar el paisaje.
    const air = jumping ? clamp((u - 0.3) / 0.52, 0, 1) : 1;
    const up = jumping ? 4 * air * (1 - air) : 0;
    const crouch = jumping ? smooth(0, 0.16, u) * smooth(0.34, 0.2, u) + smooth(0.8, 0.9, u) * 0.7 : 0;
    const raise = jumping ? smooth(0.14, 0.42, u) * smooth(1.02, 0.8, u) : 0;
    const calm = smooth(period * jumps, period * jumps + 0.8, t);
    const breath = Math.sin(this.time * 1.8);
    const pump = bump((t - period * jumps) % 9, 3, 6, 0.4) * calm;
    const glance = this.glance() * calm;
    s.set([0, PELVIS - 0.012 - crouch * 0.17 + up * 0.27, -crouch * 0.05, crouch * 0.32, 0, 0], HIP);
    s.set([crouch * 0.24 - up * 0.1, 0, 0], SPINE);
    s.set([-up * 0.16 - calm * 0.06 + breath * 0.014 * calm, glance * 0.2, 0], CHEST);
    s.set([-0.08 - up * 0.2 - crouch * 0.24 - calm * 0.06, glance * 0.5, jumping ? Math.sin(t * 4) * 0.06 : 0], HEAD);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      s.set([side * (0.125 + up * 0.05), ANKLE + up * 0.36, -up * 0.12 - 0.01, up * 0.75, side * 0.24, -up * 0.2], FEET + i * 6);
      const high = Math.max(raise, i ? pump : 0);
      const wave = i ? Math.sin(t * 9) * 0.03 * pump : 0;
      const ready = lerp(0, 1, calm);
      const low = [lerp(0.09, 0.07, ready), lerp(-0.45, -0.335, ready), lerp(-0.1, 0.03, ready), lerp(0.4, 1.45, ready), 0, 0, lerp(0, -0.7, ready)];
      const top = [0.17 + wave, 0.44, 0.1, 0.5, 0, 0, 0.1];
      s.set(low.map((v, k) => lerp(v, top[k]!, high)), HANDS + i * 7);
      s.set([side * 0.4, 0, 0.3], TIPS + i * 3);
    }
  }

  /** Cada tanto mira a los lados. */
  private glance(): number {
    const t = this.time;
    return Math.sin(t * 0.45) * smooth(0, 0.6, Math.sin(t * 0.17 + 1));
  }

  /* ---------------------------------------------------------------- */
  /* De la postura a los huesos                                        */
  /* ---------------------------------------------------------------- */

  private apply(s: Stance, dt: number): void {
    const { rig, weights: w } = this;
    rig.hips.position.set(s[HIP]!, s[HIP + 1]!, s[HIP + 2]!);
    rig.hips.rotation.set(s[HIP + 3]!, s[HIP + 4]!, s[HIP + 5]!, 'YXZ');
    rig.spine.rotation.set(s[SPINE]!, s[SPINE + 1]!, s[SPINE + 2]!, 'YXZ');
    rig.chest.rotation.set(s[CHEST]!, s[CHEST + 1]!, s[CHEST + 2]!, 'YXZ');
    rig.neck.rotation.set(s[HEAD]! * 0.35, s[HEAD + 1]! * 0.35, s[HEAD + 2]! * 0.35, 'YXZ');
    rig.head.rotation.set(s[HEAD]! * 0.65, s[HEAD + 1]! * 0.65, s[HEAD + 2]! * 0.65, 'YXZ');

    // Matrices del tronco en coordenadas de la figura.
    rig.hips.updateMatrix();
    rig.spine.updateMatrix();
    rig.chest.updateMatrix();
    hips.copy(rig.hips.matrix);
    chest.copy(hips).multiply(rig.spine.matrix).multiply(rig.chest.matrix);
    hipsTurn.setFromRotationMatrix(hips);
    chestTurn.setFromRotationMatrix(chest);

    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      const S = i ? 'R' : 'L';
      // Pierna.
      const f = FEET + i * 6;
      joint.set(side * HIP_X, HIP_Y - PELVIS, 0).applyMatrix4(hips);
      target.set(s[f]!, s[f + 1]!, s[f + 2]!);
      const yaw = s[f + 4]!;
      front.set(Math.sin(yaw + s[HIP + 4]! * 0.5), 0.12, Math.cos(yaw + s[HIP + 4]! * 0.5));
      solve(joint, target, THIGH, SHIN, front, 1, upper, lower);
      rig[`thigh${S}`].quaternion.copy(hipsTurn).invert().multiply(upper);
      rig[`shin${S}`].quaternion.copy(upper).invert().multiply(lower);
      turn.setFromEuler(euler.set(s[f + 3]!, yaw, 0, 'YXZ'));
      rig[`foot${S}`].quaternion.copy(lower).invert().multiply(turn);
      rig[`toe${S}`].rotation.x = s[f + 5]!;

      // Brazo: lo que pida la postura o, si lleva bastón, donde esté el puño.
      const h = HANDS + i * 7;
      joint.set(side * SHOULDER_X, PLACE.armL[1] - PLACE.chest[1], 0).applyMatrix4(chest);
      target.set(side * (SHOULDER_X + s[h]!), PLACE.armL[1] - PLACE.chest[1] + s[h + 1]!, s[h + 2]!).applyMatrix4(chest);
      const stick = this.sticks[i]!;
      const holding = stick.userData.used ? clamp(w.walk + w.stand, 0, 1) : 0;
      if (holding > 0.001) {
        const total = w.walk + w.stand || 1;
        grip.copy(this.grab[i]!).multiplyScalar(w.walk / total).addScaledVector(this.lean[i]!, w.stand / total);
        target.lerp(grip, holding);
      }
      const open = lerp(s[h + 3]!, 0.14, holding);
      // El codo sale hacia atrás, y gira con el brazo cuando este sube.
      down.set(0, -1, 0).applyQuaternion(chestTurn);
      reach.subVectors(target, joint).normalize();
      front.set(side * Math.sin(open), 0, -Math.cos(open)).applyQuaternion(chestTurn);
      if (reach.dot(down) > -0.995) front.applyQuaternion(turn.setFromUnitVectors(down, reach));
      solve(joint, target, UPPER_ARM, FOREARM, front, -1, upper, lower);
      rig[`arm${S}`].quaternion.copy(chestTurn).invert().multiply(upper);
      rig[`fore${S}`].quaternion.copy(upper).invert().multiply(lower);
      const hand = rig[`hand${S}`];
      for (const [name, open, shut] of [['fingers', 0.35, 1.25], ['tips', 0.4, 1.35]] as const) rig[`${name}${S}`].rotation.z = -side * lerp(open, shut, holding);
      hand.rotation.set(lerp(s[h + 4]!, -0.35, holding), side * s[h + 5]! * (1 - holding), side * s[h + 6]!, 'YXZ');

      // El bastón une el puño con el suelo.
      const seen = smooth(0.35, 0.9, holding);
      stick.visible = seen > 0.01;
      if (stick.visible) {
        // El centro del puño queda algo por debajo de la muñeca.
        hand.updateMatrix();
        fist.set(-side * 0.004, -0.058, 0.026).applyMatrix4(hand.matrix);
        elbow.set(0, -UPPER_ARM, 0).applyQuaternion(upper).add(joint);
        fist.applyQuaternion(lower).add(elbow);
        stick.position.copy(fist);
        target.set(s[TIPS + i * 3]!, s[TIPS + i * 3 + 1]!, s[TIPS + i * 3 + 2]!);
        reach.subVectors(target, fist).normalize();
        stick.quaternion.setFromUnitVectors(minusY, reach);
        stick.scale.setScalar(seen);
      }
    }

    // Lo que cuelga se mueve con retraso: mochila, coleta y trenzas.
    const { sway } = this;
    const height = s[HIP + 1]!;
    const h = Math.min(dt, 0.04);
    if (h > 0) {
      const push = clamp((height - sway.last) / h, -1.5, 1.5);
      sway.v += ((height - sway.y) * 320 - sway.v * 15) * h;
      sway.y += sway.v * h;
      if (Math.abs(sway.y - height) > 0.2) sway.y = height;
      sway.sv += (-sway.swing * 60 - sway.sv * 5 + push * 5) * h;
      sway.swing = clamp(sway.swing + sway.sv * h, -0.6, 0.6);
    }
    sway.last = height;
    const lag = clamp(sway.y - height, -0.03, 0.03);
    if (this.pack.parent === rig.chest) {
      this.pack.position.y = -0.2 + lag * 0.6;
      this.pack.rotation.x = lag * 1.6;
    }
    const tilt = -(s[HEAD]! + s[HIP + 3]! + s[SPINE]! + s[CHEST]!);
    rig.tail.rotation.set(tilt * 0.7 + sway.swing * 0.8, 0, -s[HEAD + 2]! - s[CHEST + 1]! * 0.9);
    for (const bone of [rig.braidL, rig.braidR]) bone.rotation.set(tilt * 0.6 - sway.swing * 0.35, 0, -s[HEAD + 2]! * 0.8);

    // Parpadeo.
    this.blink -= dt;
    if (this.blink < 0) this.blink = 2.2 + Math.random() * 3.4;
    const shut = Math.max(smooth(0.14, 0.07, this.blink) * smooth(0, 0.05, this.blink), w.sit * this.sip * 0.9);
    rig.eyes.scale.y = Math.max(0.08, 1 - shut);

    const props = smooth(0.55, 0.95, w.sit);
    for (const prop of [this.mug, this.tomato]) {
      prop.visible = props > 0.01;
      prop.scale.setScalar(Math.max(0.001, props));
    }
    if (this.mug.visible) {
      // La taza va derecha pase lo que pase con la muñeca, salvo al beber.
      this.level(rig.handL, this.mug, -this.sip * 0.75);
      this.level(rig.handR, this.tomato, 0);
    }
  }

  /** Mantiene derecho lo que se lleva en la mano. */
  private level(hand: THREE.Bone, prop: THREE.Object3D, tip: number): void {
    const right = hand === this.rig.handR;
    const fore = right ? this.rig.foreR : this.rig.foreL;
    const arm = right ? this.rig.armR : this.rig.armL;
    turn.copy(chestTurn).multiply(arm.quaternion).multiply(fore.quaternion).multiply(hand.quaternion).invert();
    prop.quaternion.copy(turn).multiply(upper.setFromEuler(euler.set(tip, right ? 0 : -0.7, 0, 'XYZ')));
  }
}

const hips = new THREE.Matrix4();
const chest = new THREE.Matrix4();
const hipsTurn = new THREE.Quaternion();
const chestTurn = new THREE.Quaternion();
const upper = new THREE.Quaternion();
const lower = new THREE.Quaternion();
const turn = new THREE.Quaternion();
const euler = new THREE.Euler();
const joint = new THREE.Vector3();
const target = new THREE.Vector3();
const front = new THREE.Vector3();
const down = new THREE.Vector3();
const reach = new THREE.Vector3();
const elbow = new THREE.Vector3();
const fist = new THREE.Vector3();
const grip = new THREE.Vector3();
const minusY = new THREE.Vector3(0, -1, 0);
