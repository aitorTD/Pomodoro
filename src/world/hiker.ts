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
const GRIP = 47;      // por mano: cuánto se cierran los dedos y el pulgar
const FACE = 51;      // mirada x e y, cejas, ojos risueños, boca abierta y sonrisa
const LEAN = 57;      // por bastón: cuánto se recuesta hacia atrás al soltarlo
const SIZE = 59;
type Stance = Float32Array;

/** Lo que retrocede la cadera al sentarse: los pies se quedan donde estaban. */
export const SEAT_BACK = 0.42;
/** En un borde es al revés: se sienta más adelante. */
export const seatBack = (dangle = false) => (dangle ? -0.16 : SEAT_BACK);
/** Segundos que tarda en sentarse, y en quitarse o ponerse la mochila. */
const SETTLE = 1.15;
export const HAUL = 1.05;

/** Cosas que hace al andar para no ir siempre igual, y cuánto duran. */
const GESTURES = { tirantes: 10, frente: 2.8, colocar: 1.7, paisaje: 4.6 } as const;
type Gesture = keyof typeof GESTURES;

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
  /** De 0, a la espalda, a 1, en el suelo. */
  private packAway = 0;
  private packGoal = 0;
  private ground: { parent: THREE.Object3D; position: THREE.Vector3; yaw: number } | null = null;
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
  private readonly sway = { y: 0, v: 0, last: 0, swing: 0, sv: 0 };
  /** Adónde mira: la cabeza sigue a los ojos con algo de retraso. */
  private readonly focus = { yaw: 0, pitch: 0, headYaw: 0, headPitch: 0, eyeYaw: 0, eyePitch: 0, next: 1.5, dog: false };
  /** Qué parte de la zancada usa: al girar en el sitio da pasitos. */
  private pace = 1;
  private settled = 0;
  private gesture: Gesture | null = null;
  private gestureAt = 0;
  private gestureNext = 6 + Math.random() * 6;
  private pet = 0;
  private bite = 0;
  private readonly browRest: number;
  /** Dónde está la cabeza del perro, en el mundo, para mirarlo y acariciarlo. */
  friend: THREE.Vector3 | null = null;
  /** Altura del asiento respecto al suelo. */
  seatHeight = 0.48;
  /** Sentado en un borde, con los pies colgando. */
  dangle = false;

  constructor(look: Look = DEFAULT_LOOK) {
    this.root.add(this.figure);
    this.rig = skeleton(HIKER_RIG, this.figure);
    this.rig.chest.add(this.pack, this.worn);
    this.rig.hips.add(this.belt);
    this.browRest = this.rig.browL.position.y;
    this.rig.lids.scale.setScalar(0.88);
    this.rig.mouth.scale.setScalar(0.88);
    this.sticks = [new THREE.Group(), new THREE.Group()];
    this.figure.add(...this.sticks);
    this.mug = drawn(mugGeometry(), 0.5);
    this.tomato = drawn(tomatoGeometry(), 0.5);
    this.mug.position.set(-0.004, -0.062, 0.052);
    this.tomato.position.set(0.046, -0.078, 0.014);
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
    const dress = (geo: THREE.BufferGeometry | null, parent: THREE.Object3D) => {
      if (!geo) return;
      const mesh = drawn(geo, 0.5);
      mesh.receiveShadow = false;
      parent.add(mesh);
    };
    dress(made.pack, this.pack);
    dress(made.straps, this.worn);
    dress(made.belt, this.belt);
    this.sticks.forEach((stick, i) => {
      const used = look.sticks === 'dos' || (look.sticks !== 'no' && i === 1);
      if (used) dress(made.stick, stick);
      stick.userData.used = used;
    });
    made.pack?.computeBoundingBox();
    this.packLift = made.pack ? -made.pack.boundingBox!.min.y : 0;
    this.girth = { menuda: 0.9, media: 1, grande: 1.17 }[look.build];
    // La talla cambia la estatura; las piernas siguen llegando al suelo porque todo escala a la vez.
    this.figure.scale.setScalar({ menuda: 0.93, media: 1, grande: 1.05 }[look.build]);
    this.stow();
  }

  /** Si ya está sentado y a lo suyo, mimando al perro. */
  get petting(): number {
    return this.pet;
  }

  /** Si tiene el tomate en la mano. */
  get snacking(): boolean {
    return this.tomato.visible;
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
    this.packGoal = on || !ground ? 0 : 1;
    if (!ground) return;
    this.ground ??= { parent: ground.parent, position: new THREE.Vector3(), yaw: 0 };
    this.ground.parent = ground.parent;
    this.ground.position.copy(ground.position);
    this.ground.yaw = ground.yaw;
  }

  /** Coloca la mochila donde toque: espalda, suelo o a medio camino entre los dos. */
  private stow(): void {
    const { pack, rig, ground, packAway: t } = this;
    this.worn.visible = this.belt.visible = t < 0.12;
    const back = put.set(0, -0.2, -0.118 * this.girth);
    if (t === 0 || !ground) {
      if (pack.parent !== rig.chest) rig.chest.add(pack);
      pack.position.copy(back);
      pack.rotation.set(0, 0, 0);
      pack.scale.setScalar(1);
      return;
    }
    if (pack.parent !== ground.parent) ground.parent.add(pack);
    const size = this.root.scale.x * this.figure.scale.x;
    pack.scale.setScalar(size);
    pack.position.copy(ground.position);
    pack.position.y += this.packLift * size;
    pack.rotation.set(-0.12, ground.yaw, 0);
    if (t >= 1) return;
    // Sale por el lado en el que se va a quedar, colgando de una mano.
    this.root.updateWorldMatrix(true, true);
    ground.parent.updateWorldMatrix(true, false);
    hold.copy(ground.parent.matrixWorld).invert().multiply(rig.chest.matrixWorld);
    turn.setFromRotationMatrix(hold);
    const e = smooth(0, 1, t);
    back.applyMatrix4(hold);
    const side = this.packSide();
    const out = joint.set(side * 0.3, -0.02, 0.12).applyQuaternion(turn).multiplyScalar(size * Math.sin(e * Math.PI));
    pack.position.lerpVectors(back, pack.position, e).add(out);
    pack.quaternion.slerpQuaternions(turn, upper.copy(pack.quaternion), e);
  }

  /** A qué lado queda el sitio de la mochila: 1, el suyo izquierdo; -1, el derecho. */
  private packSide(): number {
    if (!this.ground) return -1;
    const { position } = this.ground;
    const { rotation, position: at } = this.root;
    return Math.cos(rotation.y) * (position.x - at.x) - Math.sin(rotation.y) * (position.z - at.z) >= 0 ? 1 : -1;
  }

  snap(pose: Pose): void {
    for (const key of POSES) this.weights[key] = key === pose ? 1 : 0;
    this.settled = pose === 'sit' ? 1 : 0;
    if (pose === 'sit') this.weights.stand = 1;
    this.packAway = this.packGoal;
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
    if (dt > 0) this.pace = damp(this.pace, clamp(moved / size / dt / 0.7, 0.3, 1), 7, dt);
    this.phase = (this.phase + moved / size / (STRIDE * this.pace)) % 1;
    this.grade = damp(this.grade, clamp(grade, -0.5, 0.5), 8, dt);
    this.packAway = clamp(this.packAway + (this.packGoal > this.packAway ? dt : -dt) / HAUL, Math.min(this.packGoal, this.packAway), Math.max(this.packGoal, this.packAway));
    this.attend(dt);
    this.fidget(dt);

    // Sentarse es un gesto con principio y final; lo demás se funde.
    const w = this.weights;
    this.settled = clamp(this.settled + (pose === 'sit' ? dt : -dt) / SETTLE, 0, 1);
    w.sit = smooth(0, 1, this.settled);
    for (const key of POSES) if (key !== 'sit') w[key] = damp(w[key], key === (pose === 'sit' ? 'stand' : pose) ? 1 : 0, key === 'walk' || pose === 'walk' ? 7 : 5, dt);

    const { stance, part } = this;
    stance.fill(0);
    const others = w.walk + w.stand + w.cheer || 1;
    this.pet = this.bite = this.sip = 0;
    for (const key of POSES) {
      const k = key === 'sit' ? w.sit : (w[key] / others) * (1 - w.sit);
      if (k < 0.002) continue;
      part.fill(0);
      part[FACE + 5] = 1;
      this[key](part);
      for (let i = 0; i < SIZE; i++) stance[i]! += part[i]! * k;
    }
    this.overlay(stance);
    this.apply(stance, dt);
    this.stow();
  }

  /** Elige a qué prestar atención: el camino, el paisaje, el cielo o el perro. */
  private attend(dt: number): void {
    const { focus } = this;
    focus.next -= dt;
    if (focus.next < 0) {
      const pick = Math.random();
      const moving = this.pose === 'walk';
      focus.dog = !!this.friend && pick > (moving ? 0.8 : 0.66);
      const ahead = pick < (moving ? 0.5 : 0.22);
      const side = Math.random() < 0.5 ? -1 : 1;
      focus.yaw = ahead ? (Math.random() - 0.5) * 0.12 : side * (0.35 + Math.random() * 0.6);
      focus.pitch = ahead ? 0.04 : -Math.random() * 0.24 + 0.04;
      focus.next = ahead ? 2 + Math.random() * 4 : 1.6 + Math.random() * 2.6;
    }
    if (focus.dog && this.friend) {
      const { rotation, position } = this.root;
      const [dx, dy, dz] = [this.friend.x - position.x, this.friend.y - position.y, this.friend.z - position.z];
      const x = Math.cos(rotation.y) * dx - Math.sin(rotation.y) * dz;
      const z = Math.sin(rotation.y) * dx + Math.cos(rotation.y) * dz;
      const eye = lerp(1.6, this.seatHeight + 0.75, this.weights.sit) * this.root.scale.x;
      if (z > -0.4) {
        focus.yaw = clamp(Math.atan2(x, Math.max(0.1, z)), -1.1, 1.1);
        focus.pitch = clamp(Math.atan2(eye - dy, Math.hypot(x, z)), -0.2, 0.75);
      } else focus.dog = false;
    }
    focus.headYaw = damp(focus.headYaw, focus.yaw * 0.78, 3.6, dt);
    focus.headPitch = damp(focus.headPitch, focus.pitch * 0.8, 3.6, dt);
    // Los ojos llegan antes que la cabeza y vuelven a su sitio cuando esta llega.
    focus.eyeYaw = damp(focus.eyeYaw, clamp((focus.yaw - focus.headYaw) * 1.5, -1, 1), 18, dt);
    focus.eyePitch = damp(focus.eyePitch, clamp((focus.pitch - focus.headPitch) * 2, -1, 1), 18, dt);
  }

  /** Mientras anda, de vez en cuando se le ocurre algo. */
  private fidget(dt: number): void {
    if (this.gesture) {
      this.gestureAt += dt;
      if (this.gestureAt > GESTURES[this.gesture] || (this.pose !== 'walk' && this.gestureAt > 0.4)) {
        // Si se para, termina el gesto con calma en vez de cortarlo.
        if (this.pose !== 'walk') this.gestureAt = Math.max(this.gestureAt, GESTURES[this.gesture] - 0.45);
        if (this.gestureAt > GESTURES[this.gesture]) this.gesture = null;
      }
      return;
    }
    if (this.pose !== 'walk' || this.weights.walk < 0.9) return;
    this.gestureNext -= dt;
    if (this.gestureNext > 0) return;
    const pack = this.pack.children.length > 0;
    const pool: Gesture[] = pack ? ['tirantes', 'tirantes', 'colocar', 'frente', 'paisaje'] : ['frente', 'paisaje', 'paisaje'];
    this.play(pool[Math.floor(Math.random() * pool.length)]!);
  }

  /** Empieza un gesto. */
  play(gesture: Gesture): void {
    this.gesture = gesture;
    this.gestureAt = 0;
    this.gestureNext = 7 + Math.random() * 12;
    if (gesture === 'paisaje') Object.assign(this.focus, { yaw: this.free(1) ? -0.85 : 0.85, pitch: -0.08, next: GESTURES.paisaje - 0.8, dog: false });
  }

  /** Si esa mano no lleva bastón. */
  private free(i: number): boolean {
    return !this.sticks[i]!.userData.used;
  }

  /** Lleva una mano a otro sitio, con sus dedos, sin tocar el resto de la postura. */
  private lead(s: Stance, i: number, k: number, to: readonly number[], fingers: number, thumb = fingers): void {
    if (k <= 0 || !this.free(i)) return;
    for (let j = 0; j < 7; j++) s[HANDS + i * 7 + j] = lerp(s[HANDS + i * 7 + j]!, to[j]!, k);
    s[GRIP + i * 2] = lerp(s[GRIP + i * 2]!, fingers, k);
    s[GRIP + i * 2 + 1] = lerp(s[GRIP + i * 2 + 1]!, thumb, k);
  }

  /** Lo que se suma a la postura: gestos, la mochila y el esfuerzo de sentarse o levantarse. */
  private overlay(s: Stance): void {
    const { weights: w, gestureAt: at } = this;
    if (this.gesture) {
      const end = GESTURES[this.gesture];
      const e = bump(at, 0, end, 0.55) * (1 - w.sit);
      if (this.gesture === 'tirantes' || this.gesture === 'colocar') for (let i = 0; i < 2; i++) this.lead(s, i, e, STRAP, 1, 0.5);
      if (this.gesture === 'colocar') {
        // Un tirón hacia arriba y la mochila vuelve a su sitio.
        const tug = bump(at, 0.5, 0.95, 0.2);
        s[HIP + 1]! += tug * 0.012;
        s[CHEST]! += tug * 0.1;
        for (let i = 0; i < 2; i++) s[HANDS + i * 7 + 1]! += tug * 0.05;
        s[FACE + 2]! += tug * 0.4;
      }
      if (this.gesture === 'frente') {
        const wipe = smooth(0.7, 1.9, at);
        this.lead(s, this.free(1) ? 1 : 0, bump(at, 0, end, 0.7), [-0.2 + wipe * 0.13, 0.25, 0.185, 1.5, -0.35, 0.4, 0.5], 0.3, 0.2);
        s[HEAD]! -= e * 0.05;
        s[FACE + 3] = Math.max(s[FACE + 3]!, bump(at, 0.7, 2, 0.15));
        s[FACE + 4]! += bump(at, 1.7, 2.6, 0.2) * 0.35;
      }
      if (this.gesture === 'paisaje') {
        const i = this.free(1) ? 1 : 0;
        const far = Math.sin(at * 1.6) * 0.03;
        this.lead(s, i, bump(at, 0.35, end - 0.5, 0.7), [0.21 + far, 0.045 + far * 0.4, 0.4, 0.35, -0.12, 0, -0.1], 0.08, 0.05);
        s[CHEST + 1]! += (i ? -1 : 1) * e * 0.14;
        s[FACE + 2]! += e * 0.8;
        s[FACE + 4]! += bump(at, 0.7, 2.4, 0.3) * 0.45;
      }
    }
    // Al sentarse y al levantarse se echa hacia delante y se apoya en las rodillas.
    const heave = 4 * w.sit * (1 - w.sit);
    if (heave > 0.01) {
      s[HIP + 3]! += heave * 0.26;
      s[SPINE]! += heave * 0.4;
      s[HEAD]! -= heave * 0.42;
      for (let i = 0; i < 2; i++) this.lead(s, i, heave * 0.9, [-0.05, -0.36, 0.33, 0.7, -0.5, 0, 0], 0.35);
    }
    // Al soltar la mochila acompaña el peso hasta el suelo.
    const haul = this.packAway > 0 && this.packAway < 1 ? this.packAway : 0;
    this.hauling = bump(haul, 0.04, 0.97, 0.14);
    if (haul) {
      const side = this.packSide();
      const stoop = bump(haul, 0.35, 1, 0.4) * (1 - w.sit);
      s[HIP + 1]! -= stoop * 0.09;
      s[HIP + 3]! += stoop * 0.22;
      s[SPINE]! += stoop * 0.38;
      s[SPINE + 2]! -= side * stoop * 0.3;
      s[CHEST + 1]! += side * this.hauling * 0.3;
      s[HEAD]! += stoop * 0.1;
      s[HEAD + 1]! += side * this.hauling * 0.45;
      const i = side > 0 ? 0 : 1;
      s[GRIP + i * 2] = lerp(s[GRIP + i * 2]!, 1, this.hauling);
    }
  }
  private hauling = 0;

  /* ---------------------------------------------------------------- */
  /* Posturas                                                          */
  /* ---------------------------------------------------------------- */

  private walk(s: Stance): void {
    const p = this.phase;
    const { grade } = this;
    const wave = (cycles: number, at: number) => Math.cos((p - at) * cycles * TAU);
    const { focus, pace } = this;
    const climb = Math.max(0, grade);
    // El cuerpo baja cuando los dos pies tocan el suelo y sube al pasar sobre uno.
    s.set([
      0.024 * wave(1, 0.31), PELVIS - 0.041 * pace - 0.019 * pace * wave(2, 0.055) - Math.abs(grade) * 0.09, 0.008 * wave(2, 0.42) + grade * 0.06,
      0.05 + grade * 0.22, -0.13 * wave(1, 0.02), 0.05 * wave(1, 0.29),
    ], HIP);
    s.set([0.045 + climb * 0.35, 0.09 * wave(1, 0.03), -0.045 * wave(1, 0.29)], SPINE);
    s.set([0.02 + 0.012 * wave(2, 0.2), 0.13 * wave(1, 0.05), -0.02 * wave(1, 0.31)], CHEST);
    // La cabeza compensa el vaivén: mira al frente mientras el resto se mueve.
    s.set([-0.07 - climb * 0.35 + 0.018 * wave(2, 0.15) + focus.headPitch, -0.09 * wave(1, 0.04) + focus.headYaw, 0.01 * wave(1, 0.3) - focus.headYaw * 0.06], HEAD);
    const puff = smooth(0.06, 0.16, grade) * (0.5 + 0.5 * Math.sin(this.time * 4.2));
    s.set([focus.eyeYaw, focus.eyePitch, climb * -1.2, 0, puff * 0.32, 1], FACE);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      const u = (p + i * 0.5) % 1;
      const f = gait(u);
      const flat = smooth(0, 0.08, u) * smooth(DUTY + 0.1, DUTY - 0.2, u);
      s.set([side * (HIP_X - 0.012), ANKLE + (f.y - ANKLE) * lerp(0.55, 1, pace) + grade * f.z * pace, f.z * pace, f.pitch * pace - Math.atan(grade) * (0.45 + flat * 0.55), side * 0.09, f.toe * pace], FEET + i * 6);
      // Cada brazo acompaña a la pierna contraria, con el codo algo más cerrado al ir hacia delante.
      const c = Math.cos((u - 0.03) * TAU);
      const go = -c * lerp(0.35, 1, pace);
      // La mano llega un poco después que el antebrazo.
      const late = Math.sin((u - 0.03) * TAU) * pace;
      s.set([
        0.05 - Math.max(0, go) * 0.07, -0.492 + go * go * 0.012 + Math.max(0, go) * 0.066, 0.045 + go * 0.215,
        0.2, -0.06 - Math.max(0, go) * 0.12 + late * 0.12, 0, 0.05,
      ], HANDS + i * 7);
      s.set([0.34 + go * 0.08, 0.3], GRIP + i * 2);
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
    const { focus } = this;
    const breath = Math.sin(t * 1.7);
    const shift = Math.sin(t * 0.42);
    const sticks = !this.free(0);
    // Parado también se entretiene: otea con la mano de visera, se pone en jarras, se estira.
    const at = this.held % 34;
    const scan = bump(at, 4.5, 9.4, 0.7) * (sticks && !this.free(1) ? 0 : 1);
    const sweep = Math.sin((at - 4.9) * 1.35) * 0.5;
    const proud = bump(at, 11, 19, 0.8);
    const reach = bump(at, 22.5, 27, 0.9) * (sticks || !this.free(1) ? 0 : 1);
    const lean = reach * Math.sin((at - 22.9) * 1.5) * 0.24;
    s.set([shift * 0.026 * (1 - reach), PELVIS - 0.012 + reach * 0.008, 0, -proud * 0.02, shift * 0.05, -shift * 0.045 * (1 - reach)], HIP);
    s.set([0.01 - reach * 0.12, 0, shift * 0.04 + lean * 0.6], SPINE);
    s.set([-0.015 + breath * 0.012 - proud * 0.05 - reach * 0.1, focus.headYaw * 0.25 * (1 - scan) + scan * sweep * 0.4, lean * 0.6], CHEST);
    s.set([-0.03 - scan * 0.02 - reach * 0.18 + focus.headPitch * (1 - scan), focus.headYaw * (1 - scan) * (1 - reach) + scan * sweep * 0.7, -shift * 0.02 - lean * 0.4], HEAD);
    s.set([focus.eyeYaw * (1 - scan) + scan * Math.cos((at - 4.9) * 1.35) * 0.5, focus.eyePitch * (1 - scan), scan * -0.5 + reach * 0.4, Math.max(reach, scan * 0.28), reach * 0.55 * bump(at, 23.4, 25.6, 0.5), 1 + proud * 0.12], FACE);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      s.set([side * 0.115, ANKLE, i ? 0.03 : -0.02, 0, side * 0.22, 0], FEET + i * 6);
      // Las manos descansan en los tirantes de la mochila.
      const strap = this.worn.visible && this.pack.children.length > 0;
      s.set(strap ? STRAP : [0.07, -0.485, 0.035, 0.2, -0.08, 0, 0.06], HANDS + i * 7);
      s.set(strap ? [1, 0.5] : [0.34, 0.3], GRIP + i * 2);
      if (strap) s[HANDS + i * 7 + 1]! += breath * 0.004;
      if (i === (this.free(1) ? 1 : 0)) this.lead(s, i, scan, [-0.085 - side * sweep * 0.07, 0.262, 0.175, 1.5, -0.2, 0.9, 0.55], 0.12, 0.05);
      this.lead(s, i, proud, AKIMBO, 0.55, 0.1);
      this.lead(s, i, reach, [-0.135 - side * lean * 0.25, 0.46, 0.03, 0.9, -0.2, 0, -0.35], 0.5, 0.3);
      const long = this.look!.sticks === 'no' ? 1 : STICK[this.look!.sticks];
      s.set([side * 0.36, 0, 0.27], TIPS + i * 3);
      this.lean[i]!.set(side * 0.3, long * 0.985, 0.19);
    }
  }
  private readonly lean = [new THREE.Vector3(), new THREE.Vector3()];

  private sit(s: Stance): void {
    const t = this.time;
    const { focus } = this;
    const breath = Math.sin(t * 1.5);
    // Un descanso con su rutina: suspiro, sorbo, tomate, cuello, perro, sol, estirarse y vuelta a empezar.
    const at = this.held % 74;
    const sigh = bump(this.held, 1.3, 3.2, 0.7);
    const sip = bump(at, 4, 7, 0.8) + bump(at, 22, 25.4, 0.8) + bump(at, 48, 51.4, 0.8);
    const fetch = bump(at, 7.9, 9.3, 0.45) + bump(at, 14.8, 16, 0.4);
    const bite = bump(at, 9.7, 11, 0.45) + bump(at, 12.1, 13.3, 0.45);
    const roll = smooth(16.4, 17.2, at) * smooth(21.8, 21, at) * Math.sin((at - 16.8) * 1.3);
    const rolling = bump(at, 16.4, 21.8, 0.6);
    const chewing = smooth(10.7, 11, at) * smooth(12, 11.8, at) + smooth(13, 13.3, at) * smooth(16, 15.4, at);
    const chew = chewing * Math.sin(t * 9);
    const pet = bump(at, 27, 35, 0.8) * (this.friend ? 1 : 0);
    const sun = bump(at, 37, 46.6, 1.1);
    const stretch = bump(at, 54, 58.6, 0.9);
    const view = bump(at, 61, 72.5, 1);
    const calm = (1 - sip) * (1 - bite) * (1 - rolling) * (1 - sun) * (1 - stretch);
    const low = this.dangle ? 0 : clamp((0.48 - this.seatHeight) / 0.3, 0, 1);
    s.set([0, this.seatHeight + 0.115, -0.05 + view * 0.03, -0.1 - low * 0.1 - sun * 0.12 + view * 0.12, 0, 0], HIP);
    s.set([0.1 + low * 0.12 - sun * 0.2 + view * 0.2 - stretch * 0.14 + pet * 0.16, focus.headYaw * 0.1 * calm, pet * 0.26], SPINE);
    s.set([0.05 + breath * 0.014 - sip * 0.07 - sigh * 0.1 - sun * 0.05 + view * 0.1 - stretch * 0.14 + pet * 0.08, focus.headYaw * 0.18 * calm - pet * 0.18, roll * 0.03 + pet * 0.1], CHEST);
    s.set([
      -0.02 - sip * 0.2 + bite * 0.05 + chew * 0.014 + sigh * 0.12 - sun * 0.2 - view * 0.36 - stretch * 0.16 + pet * 0.34 + focus.headPitch * calm * (1 - pet),
      focus.headYaw * calm * (1 - pet) - pet * 0.55, roll * 0.42 - pet * 0.12 + sun * Math.sin(t * 0.4) * 0.05,
    ], HEAD);
    const asleep = Math.max(sun, stretch * 0.9, rolling, sip * smooth(0.8, 1, sip), bump(at, 13.2, 14.6, 0.2) * 0.9, pet * bump(at, 30, 33, 0.3));
    s.set([focus.eyeYaw * calm * (1 - pet), focus.eyePitch * calm + bite * 0.5, sip * 0.5 + bite * 0.3 + sigh * 0.3 + stretch * 0.5, asleep,
      bite * smooth(0.95, 0.4, Math.abs(bite - 0.62) * 2.2) * 0.9 + Math.max(0, chew) * 0.14 + stretch * 0.8 * bump(at, 55, 57.6, 0.6) + sigh * 0.22, 1 + (pet + sun) * 0.16 - chewing * 0.25], FACE);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      // Un pie lleva el compás.
      const tap = i ? Math.max(0, Math.sin(t * 3.1)) * 0.2 * smooth(0.3, 0.7, Math.sin(t * 0.29)) * (1 - sun) : 0;
      const out = sun * 0.17;
      s.set([side * (0.125 + low * 0.03 - sun * 0.03), ANKLE + sun * 0.012, 0.375 + low * 0.14 + (i ? 0.035 : 0) + out, -sun * 0.34, side * (0.17 + sun * 0.12), tap], FEET + i * 6);
      // El bastón, apoyado fuera del sitio del perro.
      s.set([side * 0.96, 0, 0.36], TIPS + i * 3);
      s[LEAN + i] = 0.4;
      if (!this.dangle) continue;
      const swing = Math.sin(t * 1.25 + i * 2.4) * (0.5 + 0.5 * Math.sin(t * 0.21));
      const heave = 4 * this.weights.sit * (1 - this.weights.sit);
      s.set([side * 0.1, -0.2 + swing * 0.015 + heave * 0.3, 0.4 + swing * 0.09 + heave * 0.12, 0.34 - swing * 0.2, side * 0.12, 0], FEET + i * 6);
      s[TIPS + i * 3] = side * 0.62;
      s[TIPS + i * 3 + 2] = -0.45;
      s[LEAN + i] = 0;
    }
    const lift = low * 0.06;
    s.set([-0.02, -0.31 + lift, 0.29, 0.3, -0.25, 0, 0], HANDS);
    s.set([0, -0.34 + lift, 0.27, 0.35, -0.35, 0, 0], HANDS + 7);
    s.set([0.8, 0.45, 0.42, 0.3], GRIP);
    const hand = (i: number, k: number, to: readonly number[], fingers: number, thumb = fingers) => {
      for (let j = 0; j < 7; j++) s[HANDS + i * 7 + j] = lerp(s[HANDS + i * 7 + j]!, to[j]!, k);
      s[GRIP + i * 2] = lerp(s[GRIP + i * 2]!, fingers, k);
      s[GRIP + i * 2 + 1] = lerp(s[GRIP + i * 2 + 1]!, thumb, k);
    };
    // La izquierda no suelta la taza.
    hand(0, view, [-0.1, -0.22, 0.34, 0.5, -0.5, 0.2, 0.1], 0.8, 0.45);
    hand(0, stretch, [0.12, -0.3, 0.2, 0.5, -0.3, 0, 0], 0.8, 0.45);
    hand(0, sip, [-0.165, 0.085, 0.215, 0.6, -0.25, 0.2, -0.1], 0.8, 0.45);
    const snack = smooth(8.5, 8.7, at) * smooth(15.5, 15.3, at);
    hand(1, snack, [0.0, -0.3 + lift, 0.28, 0.35, -0.3, 0, 0], 0.72, 0.5);
    hand(1, fetch, [0.06, -0.47, -0.06, 0.3, 0.1, 0, 0], 0.6);
    hand(1, bite, [-0.105, 0.075, 0.235, 0.6, -0.3, 0.1, 0.05], 0.72, 0.5);
    hand(1, sun, [0.1, -0.45, -0.24, 0.1, 0.55, 0, 0], 0.05, 0);
    hand(1, stretch, [0.02, 0.48, -0.02, 0.8, -0.1, 0, -0.2], 0.4 + 0.3 * Math.sin(t * 2), 0.2);
    hand(1, view, [-0.09, -0.24, 0.33, 0.55, -0.5, 0.2, 0.1], 0.6, 0.3);
    hand(1, pet, [0.1, -0.42, 0.2, 0.5, -0.3, 0, 0.1], 0.22, 0.1);
    this.sip = sip;
    this.pet = pet * this.weights.sit;
    this.bite = snack;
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
    const again = (t - period * jumps) % 13;
    // Entre pose y pose, un saludo al que mira y el puño en alto.
    const hello = bump(again, 2.4, 5.4, 0.45) * calm;
    const pump = bump(again, 8, 10.6, 0.4) * calm;
    const { focus } = this;
    const [turnYaw, turnPitch] = [focus.headYaw * calm * (1 - hello), focus.headPitch * calm * (1 - hello)];
    s.set([0, PELVIS - 0.012 - crouch * 0.17 + up * 0.27, -crouch * 0.05, crouch * 0.32, 0, 0], HIP);
    s.set([crouch * 0.24 - up * 0.1, 0, 0], SPINE);
    s.set([-up * 0.16 - calm * 0.06 + breath * 0.014 * calm, turnYaw * 0.3, hello * 0.05], CHEST);
    s.set([-0.08 - up * 0.2 - crouch * 0.24 - calm * 0.04 + turnPitch, turnYaw, (jumping ? Math.sin(t * 4) * 0.06 : 0) + hello * 0.12], HEAD);
    const joy = Math.max(jumping ? 1 : 0, 1 - calm, hello, pump);
    s.set([focus.eyeYaw * calm, focus.eyePitch * calm, joy * 0.9, Math.max(jumping ? smooth(0.1, 0.4, u) : 0, hello * 0.9, pump), joy * (jumping ? 0.75 + up * 0.25 : 0.7), 1.12], FACE);
    for (let i = 0; i < 2; i++) {
      const side = i ? -1 : 1;
      s.set([side * (0.125 + up * 0.05), ANKLE + up * 0.36, -up * 0.12 - 0.01, up * 0.75, side * 0.24, -up * 0.2], FEET + i * 6);
      const high = Math.max(raise, i ? pump : 0);
      const low = [0.09, -0.45, -0.1, 0.4, 0, 0, 0].map((v, k) => lerp(v, AKIMBO[k]!, calm));
      const top = [0.17, 0.44 + (i ? Math.sin(t * 9) * 0.03 * pump : 0), 0.1, 0.5, 0, 0, 0.1];
      s.set(low.map((v, k) => lerp(v, top[k]!, high)), HANDS + i * 7);
      s.set([lerp(0.5, 1, high), lerp(0.2, 0.9, high)], GRIP + i * 2);
      if (i) {
        const sweep = Math.sin(t * 8.5);
        const to = [0.12 + sweep * 0.035, 0.2, 0.17, 0.7, -0.1, 0, 0.2 + sweep * 0.32];
        for (let j = 0; j < 7; j++) s[HANDS + 7 + j] = lerp(s[HANDS + 7 + j]!, to[j]!, hello);
        s[GRIP + 2] = lerp(s[GRIP + 2]!, 0.04, hello);
        s[GRIP + 3] = lerp(s[GRIP + 3]!, 0, hello);
      }
      s.set([side * 0.52, 0, 0.12], TIPS + i * 3);
    }
  }

  /* ---------------------------------------------------------------- */
  /* De la postura a los huesos                                        */
  /* ---------------------------------------------------------------- */

  private apply(s: Stance, dt: number): void {
    const { rig, weights: w } = this;
    this.figure.position.z = -seatBack(this.dangle) * w.sit * this.figure.scale.x;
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
      const busy = this.hauling * (this.packSide() === side ? 1 : 0);
      const holding = stick.userData.used ? smooth(0.1, 0.75, ((w.walk + w.stand) / (w.walk + w.stand + w.cheer || 1)) * (1 - w.sit)) * (1 - busy) : 0;
      if (holding > 0.001) {
        const total = w.walk + w.stand || 1;
        grip.copy(this.grab[i]!).multiplyScalar(w.walk / total).addScaledVector(this.lean[i]!, w.stand / total);
        target.lerp(grip, holding);
      }
      if (busy > 0.01) {
        // La mano va al asa.
        grip.set(0, 0.17, 0.02).applyQuaternion(this.pack.quaternion).multiplyScalar(this.pack.scale.x).add(this.pack.position);
        this.ground!.parent.localToWorld(grip);
        target.lerp(this.figure.worldToLocal(grip), busy);
      }
      if (i && this.pet > 0.01 && this.friend) {
        // Caricia: de la frente a la nuca, siempre por encima.
        const stroke = Math.sin(this.time * 3.4);
        grip.copy(this.friend);
        this.root.parent?.localToWorld(grip);
        this.figure.worldToLocal(grip);
        grip.y += 0.075 + Math.abs(stroke) * 0.012;
        grip.x += stroke * 0.05;
        if (grip.distanceTo(joint) < 1.05) target.lerp(grip, this.pet);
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
      const curl = lerp(s[GRIP + i * 2]!, 1, holding);
      const thumb = lerp(s[GRIP + i * 2 + 1]!, 0.9, holding);
      rig[`fingers${S}`].rotation.z = -side * lerp(0.03, 1.25, curl);
      rig[`tips${S}`].rotation.z = -side * lerp(0.05, 1.4, curl);
      rig[`thumb${S}`].rotation.set(lerp(-0.25, 0.25, thumb), 0, -side * lerp(-0.1, 0.75, thumb));
      hand.rotation.set(lerp(s[h + 4]!, -0.35, holding), side * s[h + 5]! * (1 - holding), side * s[h + 6]!, 'YXZ');

      // El bastón une el puño con el suelo; al soltarlo se queda clavado en la hierba.
      stick.visible = stick.userData.used;
      if (stick.visible) {
        // El centro del puño queda algo por debajo de la muñeca.
        hand.updateMatrix();
        fist.set(-side * 0.004, -0.058, 0.026).applyMatrix4(hand.matrix);
        elbow.set(0, -UPPER_ARM, 0).applyQuaternion(upper).add(joint);
        fist.applyQuaternion(lower).add(elbow);
        target.set(s[TIPS + i * 3]!, s[TIPS + i * 3 + 1]!, s[TIPS + i * 3 + 2]!);
        const long = STICK[this.look!.sticks as 'uno'];
        const back = 0.1 + s[LEAN + i]!;
        grip.set(target.x + side * 0.05, target.y + Math.sqrt(long * long - back * back) - 0.04, target.z - back);
        fist.lerp(grip, 1 - holding);
        stick.position.copy(fist);
        reach.subVectors(target, fist).normalize();
        stick.quaternion.setFromUnitVectors(minusY, reach);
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

    this.emote(s, dt);

    const out = smooth(0.7, 0.98, w.sit);
    for (const [prop, k] of [[this.mug, out], [this.tomato, out * this.bite]] as const) {
      prop.visible = k > 0.02;
      prop.scale.setScalar(Math.max(0.001, k));
    }
    if (this.mug.visible) {
      // La taza va derecha pase lo que pase con la muñeca, salvo al beber.
      this.level(rig.handL, this.mug, -this.sip * 0.75);
      this.level(rig.handR, this.tomato, 0);
    }
  }

  /** La cara: párpados, mirada, cejas y boca. */
  private emote(s: Stance, dt: number): void {
    const { rig } = this;
    this.blink -= dt;
    if (this.blink < 0) this.blink = Math.random() < 0.2 ? 0.34 : 2.2 + Math.random() * 3.4;
    const shut = smooth(0.14, 0.07, this.blink) * smooth(0, 0.05, this.blink);
    // Cerrados del todo, los ojos pasan a ser dos arcos.
    const happy = s[FACE + 3]!;
    const arcs = happy > 0.62;
    const open = Math.max(0.08, 1 - Math.max(shut, smooth(0.15, 0.62, happy)));
    if (arcs) rig.eyes.scale.setScalar(0.86);
    else rig.eyes.scale.set(1, open, 1);
    rig.lids.scale.setScalar(arcs ? 1 : 0.88);
    rig.gaze.position.x = clamp(s[FACE]!, -1, 1) * 0.0058;
    rig.gaze.position.y = clamp(-s[FACE + 1]!, -1, 1) * 0.0036;
    const brow = clamp(s[FACE + 2]!, -1, 1.2);
    rig.browL.position.y = rig.browR.position.y = this.browRest + brow * 0.0085 + (arcs ? 0.002 : 0);
    rig.browL.rotation.z = brow * 0.09;
    rig.browR.rotation.z = -brow * 0.09;
    const wide = clamp(s[FACE + 4]!, 0, 1);
    const said = wide > 0.07;
    if (said) rig.mouth.scale.set(lerp(0.62, 1.05, wide), lerp(0.3, 1.1, wide), 1);
    else rig.mouth.scale.setScalar(0.88);
    if (said) rig.smile.scale.setScalar(0.9);
    else rig.smile.scale.set(s[FACE + 5]!, 1, 1);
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

/** Mano en el tirante y mano en la cadera, respecto al hombro. */
const STRAP = [-0.03, -0.15, 0.13, 0.5, -0.3, -0.75, 0.05] as const;
const AKIMBO = [0.035, -0.345, 0.02, 1.4, 0, 0, -0.85] as const;

const put = new THREE.Vector3();
const hold = new THREE.Matrix4();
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
