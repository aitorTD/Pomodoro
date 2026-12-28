/** El perro: conoce el camino mejor que nadie. Aquí se mueve; su cuerpo está en `dog-body`. */
import * as THREE from 'three';
import { DEFAULT_LOOK } from '../../shared/look.ts';
import type { Look } from '../../shared/look.ts';
import { skeleton, skinned, solve } from './body.ts';
import type { Rig } from './body.ts';
import { BREEDS, dogGeometry, LEGS, measure } from './dog-body.ts';
import type { Bone, Build } from './dog-body.ts';
import { clamp, damp, lerp, smooth, TAU, track } from './math.ts';

/** Lo que está haciendo. Al andar o correr decide solo el paso según la velocidad. */
export type Mood = 'stand' | 'sit' | 'lie' | 'sniff' | 'scratch' | 'shake' | 'happy';
type Pose = Mood | 'go';
const POSES: readonly Pose[] = ['go', 'stand', 'sit', 'lie', 'sniff', 'scratch', 'shake', 'happy'];

/* Casillas de una postura. */
const BODY = 0;   // altura y avance respecto a la postura de pie, y giros x y z
const CHEST = 5;  // giros x y z
const NECK = 8;   // giro x en el mundo y giro y
const HEAD = 10;  // giro x en el mundo, giro y y ladeo
const FACE = 13;  // boca, lengua, párpados y orejas
const TAIL = 17;  // altura, amplitud y prisa
const FEET = 20;  // por pata: x, y, z, inclinación de la caña y de los dedos
const SIZE = 40;
type Stance = Float32Array;

/** Entra y sale con suavidad entre dos momentos. */
const bump = (t: number, from: number, to: number, ease = 0.3) => smooth(from, from + ease, t) * smooth(to, to - ease, t);

const step = { z: 0, y: 0, pitch: 0, toe: 0 };
/** Una pata en el momento `u` de su ciclo: apoya durante `duty` y después vuela hacia delante. */
function gait(u: number, duty: number, stride: number, lift: number, hind: boolean): typeof step {
  const back = (stride * duty) / 2;
  const [land, leave] = hind ? [-0.34, 0.72] : [-0.12, 0.6];
  if (u < duty) {
    const t = u / duty;
    step.z = back * (1 - 2 * t);
    step.y = 0;
    step.pitch = t < 0.55 ? lerp(land, 0.02, smooth(0, 0.55, t)) : lerp(0.02, leave, ((t - 0.55) / 0.45) ** 1.6);
    // Los dedos se quedan en el suelo mientras el talón se levanta.
    step.toe = Math.max(0, step.pitch) * 0.25;
    return step;
  }
  const t = (u - duty) / (1 - duty);
  step.z = track([[-0.1, -back - stride * 0.02], [0, -back], [0.5, back * 0.1], [0.86, back * 1.12], [1, back]], t);
  step.y = lift * Math.sin(Math.min(1, t * 1.04) * Math.PI) ** 0.85;
  step.pitch = track(hind ? [[0, leave], [0.32, 1.05], [0.72, 0.1], [1, land]] : [[0, leave], [0.35, 1.7], [0.74, 0.42], [1, land]], t);
  step.toe = track([[0, leave * 0.25], [0.3, 1.15], [0.8, 0.15], [1, -0.1]], t);
  return step;
}

const coats = new Map<string, THREE.BufferGeometry>();

export class Dog {
  readonly root = new THREE.Group();
  private readonly figure = new THREE.Group();
  private build: Build = measure(BREEDS.ratonera);
  private rig: Rig<Bone> | null = null;
  private mesh: THREE.SkinnedMesh | null = null;
  private scarf: THREE.SkinnedMesh | null = null;
  private key = '';
  private cloth = -1;
  private phase = 0;
  private time = Math.random() * 9;
  private pose: Pose = 'stand';
  /** Segundos que lleva en la postura actual. */
  private held = 0;
  private speed = 0;
  private wag = 0;
  private hurry = 6;
  private blink = 2;
  private readonly weights = Object.fromEntries(POSES.map((p) => [p, p === 'stand' ? 1 : 0])) as Record<Pose, number>;
  private readonly stance: Stance = new Float32Array(SIZE);
  private readonly part: Stance = new Float32Array(SIZE);
  private readonly ears = { y: 0, v: 0, swing: 0, yaw: 0 };
  /** Hacia dónde le tira la mirada, en radianes desde su frente, y cuánto. */
  readonly gaze = { yaw: 0, pitch: 0, pull: 0 };
  /** De 0 a 1, cuánto le están rascando la cabeza. */
  joy = 0;
  /** Si hoy hay perro. */
  present = true;

  constructor(look: Look = DEFAULT_LOOK) {
    this.root.add(this.figure);
    this.wear(look);
  }

  wear(look: Look): void {
    const key = [look.dog, look.coat].join();
    if (key !== this.key) {
      this.dispose();
      this.key = key;
      this.present = look.dog !== 'no';
      if (look.dog === 'no') return;
      this.build = measure(BREEDS[look.dog]);
      this.rig = skeleton(this.build.plan, this.figure);
      let coat = coats.get(key);
      if (!coat) {
        // Modelar un perro cuesta: se guardan los últimos para no repetirlo en cada escena.
        if (coats.size > 3) coats.delete(coats.keys().next().value!);
        coats.set(key, (coat = dogGeometry(look, this.build)));
      }
      this.mesh = this.dress(coat);
      this.ears.y = 0;
      this.update(0, 0);
    }
    if (!this.mesh || this.cloth === look.hatColor) return;
    this.cloth = look.hatColor;
    if (this.scarf) this.strip(this.scarf);
    this.scarf = this.dress(dogGeometry(look, this.build, true));
  }

  private dress(geo: THREE.BufferGeometry): THREE.SkinnedMesh {
    const { plan } = this.build;
    const mesh = skinned(geo, this.rig!, plan.map(([name]) => name), plan.map(([, , at]) => at));
    this.figure.add(mesh);
    return mesh;
  }

  private strip(mesh: THREE.SkinnedMesh): void {
    // Libera la copia de la tarjeta gráfica; si otra escena usa la misma piel, se vuelve a subir sola.
    mesh.geometry.dispose();
    mesh.skeleton.dispose();
    mesh.removeFromParent();
  }

  dispose(): void {
    if (this.mesh) this.strip(this.mesh);
    if (this.scarf) this.strip(this.scarf);
    this.figure.clear();
    this.mesh = this.scarf = null;
    this.rig = null;
    this.key = '';
    this.cloth = -1;
  }

  /** Altura de la cruz, para que otros sepan dónde está su cabeza. */
  get tall(): number {
    return this.build.breed.high * this.root.scale.x;
  }

  /** Dónde tiene la cabeza, en el mundo. */
  crown(out: THREE.Vector3): THREE.Vector3 | null {
    if (!this.rig) return null;
    this.rig.head.getWorldPosition(out).y += 0.05 * this.build.breed.head;
    return out;
  }

  /** Coloca de golpe una postura, sin transición. */
  snap(mood: Mood): void {
    for (const key of POSES) this.weights[key] = key === mood ? 1 : 0;
    if (mood !== this.pose) this.held = 0;
    this.pose = mood;
  }

  /** `moved` son los metros recorridos desde el fotograma anterior. */
  update(dt: number, moved: number, mood: Mood = 'stand'): void {
    if (!this.rig) return;
    const { breed } = this.build;
    this.time += dt;
    const size = this.root.scale.x || 1;
    this.speed = damp(this.speed, dt > 0 ? moved / dt / size : 0, 10, dt);
    // Lo que importa no es la velocidad, sino lo que supone para sus patas.
    const effort = this.speed / Math.sqrt(9.8 * breed.high);
    const pose: Pose = this.speed > 0.12 ? 'go' : mood;
    if (pose !== this.pose) {
      this.pose = pose;
      this.held = 0;
    } else this.held += dt;
    this.trot = damp(this.trot, smooth(0.42, 0.72, effort), 5, dt);
    this.run = damp(this.run, smooth(1.35, 1.85, effort), 5, dt);
    this.stride = breed.stride * lerp(lerp(0.75 + effort * 0.6, 1.22, this.trot), 2.3, this.run);
    this.phase = (this.phase + moved / size / this.stride) % 1;

    const w = this.weights;
    for (const key of POSES) {
      // Sentarse o echarse lleva su tiempo; arrancar, menos.
      const rate = pose === 'go' ? 9 : key === 'lie' || pose === 'lie' ? 3 : 5.5;
      w[key] = damp(w[key], key === pose ? 1 : 0, rate, dt);
    }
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
  private trot = 0;
  private run = 0;
  private stride = 0.6;

  /* ---------------------------------------------------------------- */
  /* Posturas                                                          */
  /* ---------------------------------------------------------------- */

  /** De pie, con las cuatro patas en su sitio. */
  private plant(s: Stance): void {
    const { breed, limbs } = this.build;
    LEGS.forEach((leg, i) => {
      const { at } = limbs[leg];
      const hind = leg[0] === 'H';
      s.set([at[0], 0, at[2] + (hind ? -breed.high * 0.17 : 0), hind ? -0.04 : -0.06, 0], FEET + i * 5);
    });
  }

  private go(s: Stance): void {
    const { breed, limbs } = this.build;
    const { trot, run, phase: p, stride } = this;
    const { high } = breed;
    const duty = lerp(lerp(0.64, 0.5, trot), 0.34, run);
    const wave = (cycles: number, at: number) => Math.cos((p - at) * cycles * TAU);
    const legs = { HL: 0, FL: lerp(lerp(0.25, 0.5, trot), 0.5, run), HR: lerp(0.5, 0.13, run), FR: lerp(lerp(0.75, 1, trot), 0.64, run) };
    LEGS.forEach((leg, i) => {
      const { at } = limbs[leg];
      const hind = leg[0] === 'H';
      const f = gait((p - legs[leg] + 2) % 1, duty, stride, high * lerp(lerp(0.13, 0.2, trot), 0.28, run) * (hind ? 0.85 : 1), hind);
      s.set([at[0] * lerp(0.94, 0.72, Math.max(trot * 0.5, run)), f.y, at[2] + (hind ? -high * 0.13 : high * 0.03) + f.z, f.pitch, f.toe], FEET + i * 5);
    });
    const bob = high * (0.012 * (1 - trot) * wave(2, 0.1) + 0.034 * trot * (1 - run) * wave(2, 0.36) + 0.085 * run * wave(1, 0.86));
    s.set([-high * lerp(0.025, 0.07, run) + bob, 0, -0.02 + run * 0.13 * wave(1, 0.62), 0.045 * wave(1, 0.1) * (1 - run), 0.05 * wave(1, 0.2) * (1 - trot * 0.6) * (1 - run)], BODY);
    s.set([run * 0.22 * wave(1, 0.12), -0.09 * wave(1, 0.1) * (1 - run), -0.05 * wave(1, 0.2) * (1 - run)], CHEST);
    const glance = this.glance() * (1 - trot * 0.6);
    s.set([lerp(0.16, 0.42, run) + 0.05 * wave(2, 0.3) * (1 - run), glance * 0.4], NECK);
    s.set([lerp(0.02, 0.1, run) + 0.03 * wave(2, 0.36), glance * 0.5, 0], HEAD);
    const pant = 0.5 + 0.5 * Math.sin(this.time * 14);
    s.set([(0.12 + 0.2 * trot + 0.12 * pant * trot) * (0.7 + run * 0.6), 0.3 * trot + 0.5 * run, 0, -run * 0.8], FACE);
    s.set([0.1 + trot * 0.12 - run * 0.5, 0.42 * (1 - run * 0.7), 8 + trot * 4], TAIL);
  }

  private stand(s: Stance): void {
    const t = this.time;
    const { high } = this.build.breed;
    const breath = Math.sin(t * 2.3);
    const glance = this.glance();
    const alert = smooth(0.2, 0.7, Math.sin(t * 0.33));
    this.plant(s);
    s.set([breath * high * 0.004, Math.sin(t * 0.5) * high * 0.02, 0, 0, Math.sin(t * 0.5) * 0.015], BODY);
    s.set([breath * 0.008, 0, 0], CHEST);
    s.set([0.05 - alert * 0.16, glance * 0.45], NECK);
    s.set([0.02 - alert * 0.05, glance * 0.6, glance * 0.12], HEAD);
    const pant = 0.5 + 0.5 * Math.sin(t * 12);
    const hot = smooth(0.1, 0.5, Math.sin(t * 0.21 + 2));
    s.set([hot * (0.16 + 0.1 * pant), hot * 0.8, 0, alert * 0.35], FACE);
    s.set([alert * 0.25, 0.32 + alert * 0.12, 7], TAIL);
  }

  /** Dónde queda el tronco con la grupa en el suelo y las manos rectas. */
  private squat(): { y: number; z: number; pitch: number } {
    const { breed, limbs } = this.build;
    const { long, high, leg } = breed;
    const front = limbs.FL.at[1] * 0.985;
    const hip = Math.max(leg * 2.5, breed.belly * 0.78);
    const rise = Math.min(front - hip, long * 1.62);
    const pitch = -Math.asin(clamp((rise - (limbs.FL.at[1] - limbs.HL.at[1])) / (2 * long), 0, 0.86));
    // El tronco gira alrededor del hombro, que no se mueve del sitio.
    const [dy, dz] = [high - 0.01 - limbs.FL.at[1], -long * 0.6 - long];
    const [cos, sin] = [Math.cos(pitch), Math.sin(pitch)];
    return { y: front + dy * cos - dz * sin - (high - 0.01), z: long - high * 0.02 + dy * sin + dz * cos + long * 0.6, pitch };
  }

  private sit(s: Stance): void {
    const t = this.time;
    const { breed, limbs } = this.build;
    const { high, leg: w, wide, long } = breed;
    const { y, z, pitch } = this.squat();
    const breath = Math.sin(t * 2.1);
    const glance = this.glance();
    // La cabeza ladeada, que siempre funciona.
    const at = this.held % 19;
    const tilt = bump(at, 4, 7.4, 0.35) - bump(at, 8.2, 10.6, 0.35);
    const yawn = bump(at, 13.4, 15.6, 0.6);
    s.set([y + breath * high * 0.003, z, pitch, 0, 0], BODY);
    s.set([-0.06 + breath * 0.01, 0, 0], CHEST);
    s.set([-0.06 - yawn * 0.2, glance * 0.4], NECK);
    s.set([0.02 - yawn * 0.42, glance * 0.55 * (1 - Math.abs(tilt)), tilt * 0.4], HEAD);
    const pant = 0.5 + 0.5 * Math.sin(t * 12.5);
    const hot = bump(at, 0.6, 3.8, 0.5) + bump(at, 10.8, 13.2, 0.4) + bump(at, 16, 19, 0.5);
    const { joy } = this;
    s.set([Math.max(joy * 0.16, hot * (0.2 + 0.12 * pant)) + yawn * 0.75, hot * 0.9 + yawn * 0.4, Math.max(yawn, joy * 0.72), Math.abs(tilt) * 0.6 - yawn * 0.5 - joy * 0.9], FACE);
    s.set([-0.3, 0.36 * (0.4 + 0.6 * Math.abs(tilt) + hot * 0.3 + joy * 0.9), 7.5 + joy * 7], TAIL);
    const hipZ = z - long * 0.6 + (-long + long * 0.6) * Math.cos(pitch);
    LEGS.forEach((leg, i) => {
      const { at: [x], lower, foot } = limbs[leg];
      if (leg[0] === 'F') s.set([x * 0.9, 0, long - high * 0.01, -0.06, 0], FEET + i * 5);
      // Los pies se abren a los lados, con la caña entera apoyada.
      else s.set([Math.sign(x) * (wide + w * 1.15), w * 0.25, hipZ + Math.min(foot * 0.95 + lower * 0.32, long * 1.25), -1.32, -0.06], FEET + i * 5);
    });
  }

  private lie(s: Stance): void {
    const t = this.time;
    const { breed, limbs } = this.build;
    const { high, chest, long, wide, leg: w } = breed;
    // Primero se echa como una esfinge; al rato, apoya la cabeza y se duerme.
    const nap = smooth(6, 9, this.held);
    const stir = bump(this.held % 23, 17, 21, 0.8) * nap;
    const deep = nap * (1 - stir);
    const breath = Math.sin(t * lerp(2.1, 1.35, nap));
    s.set([-(high - chest * 0.08 - chest * 1.06) + breath * high * 0.006, 0, -0.015, 0, 0.02 + nap * 0.03], BODY);
    s.set([0.02 + breath * 0.008, 0, nap * 0.04], CHEST);
    const glance = this.glance() * (1 - deep);
    s.set([0.1 + deep * 1.12, glance * 0.5 + deep * 0.16], NECK);
    s.set([0.04 + deep * 0.1, glance * 0.6 + deep * 0.12, deep * 0.1], HEAD);
    s.set([0, 0, deep, stir * 0.5 - deep * 0.2], FACE);
    s.set([-0.65, 0.2 * (1 - deep) + 0.12 * stir, 5], TAIL);
    LEGS.forEach((leg, i) => {
      const { at: [x], lower, foot, upper } = limbs[leg];
      if (leg[0] === 'F') s.set([x * 1.02 + Math.sign(x) * w * 0.2, w * 0.1, long + lower * 0.86 + foot * 0.8 - upper * 0.2, -1.36, -0.04], FEET + i * 5);
      else s.set([Math.sign(x) * (wide + w * 1.4), w * 0.25, -long + foot * 0.95 + lower * 0.3, -1.32, -0.06], FEET + i * 5);
    });
  }

  private sniff(s: Stance): void {
    const t = this.time;
    const { high, long } = this.build.breed;
    // Rastrea de lado a lado, con resoplidos cortos.
    const sweep = Math.sin(this.held * 1.7) * 0.42 + Math.sin(this.held * 0.63 + 1) * 0.2;
    const puff = Math.max(0, Math.sin(t * 19)) * smooth(-0.2, 0.4, Math.sin(t * 1.9));
    const lift = bump(this.held % 6.5, 4.6, 6.2, 0.5);
    this.plant(s);
    const low = 1 - lift;
    const pitch = low * Math.min(0.24, (high * 0.09) / long);
    s.set([-high * 0.1 * low, 0, pitch, 0, 0], BODY);
    s.set([0.12 * low, sweep * 0.12, 0], CHEST);
    s.set([1.62 * low + 0.02, sweep * 0.5], NECK);
    s.set([(0.62 + puff * 0.035) * low, sweep * 0.5, sweep * 0.2], HEAD);
    s.set([0, 0, 0, lift * 0.5 - low * 0.1], FACE);
    s.set([0.3, 0.5, 10], TAIL);
    for (let i = 0; i < 2; i++) s[FEET + i * 5 + 2]! += (i ? -1 : 1) * high * 0.06;
  }

  private scratch(s: Stance): void {
    this.sit(s);
    const { breed, limbs, plan } = this.build;
    const { high, head: h, long, wide, leg: w } = breed;
    // Con la pata de atrás, detrás de la oreja o hasta donde llegue, y cara de gusto.
    const on = bump(this.held, 0.35, 3.3, 0.35);
    const beat = Math.sin(this.time * 34) * on;
    const place = (bone: Bone) => plan.find(([name]) => name === bone)![2];
    const { pitch, z } = this.squat();
    const [neck, head, shoulder, { upper, lower, foot }] = [place('neck'), place('head'), limbs.FR.at, limbs.HR];
    const [dy, dz] = [neck[1] - shoulder[1], neck[2] - long];
    const earAt = [shoulder[1] + dy * Math.cos(pitch) - dz * Math.sin(pitch) + (head[1] - neck[1]) * 0.7, long + dy * Math.sin(pitch) + dz * Math.cos(pitch) + (head[2] - neck[2]) * 0.4 - 0.05 * h] as const;
    const hip = [Math.max(w * 2.5, breed.belly * 0.78), z - long * 0.6 - long * 0.4 * Math.cos(pitch)] as const;
    const far = Math.hypot(earAt[0] - hip[0], earAt[1] - hip[1]);
    const k = Math.min(1, ((upper + lower + foot * 0.7) * 0.86) / far);
    const ear = [-(wide + w * 1.9), hip[0] + (earAt[0] - hip[0]) * k, hip[1] + (earAt[1] - hip[1]) * k] as const;
    const f = FEET + LEGS.indexOf('HR') * 5;
    s[f] = lerp(s[f]!, ear[0], on);
    s[f + 1] = lerp(s[f + 1]!, ear[1] + beat * high * 0.055, on);
    s[f + 2] = lerp(s[f + 2]!, ear[2] + beat * high * 0.03, on);
    s[f + 3] = lerp(s[f + 3]!, -0.9 + beat * 0.12, on);
    s[f + 4] = lerp(s[f + 4]!, -0.2, on);
    s[BODY + 4]! += on * 0.16 + beat * 0.012;
    s[CHEST + 2]! += on * 0.1;
    s[NECK]! += on * 0.12;
    s[NECK + 1] = on * 0.3;
    s[HEAD + 1] = on * 0.25;
    s[HEAD + 2] = on * -0.5 + beat * 0.05;
    s[FACE] = on * 0.14;
    s[FACE + 1] = on * 0.5;
    s[FACE + 2] = on * 0.85;
  }

  private shake(s: Stance): void {
    this.plant(s);
    const t = this.held;
    const { high } = this.build.breed;
    // Empieza por la cabeza y acaba por la cola.
    const roll = (from: number, to: number, size: number, lag: number) => Math.sin((t - lag) * 38) * bump(t, from, to, 0.22) * size;
    s.set([-high * 0.06 * bump(t, 0, 1.5, 0.2), 0, 0, 0, roll(0.35, 1.35, 0.2, 0.08)], BODY);
    s.set([0, 0, roll(0.2, 1.15, 0.16, 0.05)], CHEST);
    s.set([0.42 * bump(t, 0, 1.2, 0.2), 0], NECK);
    s.set([0.1, 0, roll(0.05, 0.95, 0.62, 0)], HEAD);
    s.set([0.05, 0, bump(t, 0, 1.1, 0.12), roll(0.05, 1.05, 1.6, 0.05)], FACE);
    s.set([0.1, 0.25 + bump(t, 0.7, 1.7, 0.2) * 0.7, 18], TAIL);
    LEGS.forEach((_, i) => { s[FEET + i * 5]! *= 1.25; });
  }

  private happy(s: Stance): void {
    const { breed, limbs } = this.build;
    const { high, long } = breed;
    const at = this.held % 6.4;
    // Reverencia de juego, y luego a saltar.
    const bow = bump(at, 0.05, 1.5, 0.3);
    const hopping = smooth(1.35, 1.6, at) * smooth(6.4, 6.1, at);
    const u = (Math.max(0, at - 1.5) / 0.44) % 1;
    const air = Math.max(0, Math.sin(clamp((u - 0.22) / 0.78, 0, 1) * Math.PI)) * hopping;
    const dip = Math.sin(clamp(u / 0.22, 0, 1) * Math.PI) * hopping;
    const turnIt = Math.sin(at * 2.6) * hopping;
    this.plant(s);
    const drop = Math.min(limbs.FL.at[1] * 0.55, high * 0.42);
    const lean = Math.asin(clamp(drop / (long * 2.4), 0, 0.6));
    s.set([-bow * drop * 0.62 + air * high * 0.36 - dip * high * 0.09, -bow * long * 0.14, bow * lean - air * 0.24 + dip * 0.08, turnIt * 0.16, 0], BODY);
    s.set([bow * 0.06 - air * 0.12, turnIt * 0.12, 0], CHEST);
    s.set([-0.14 - air * 0.12 - bow * 0.1, turnIt * 0.3 + bow * Math.sin(at * 6) * 0.12], NECK);
    s.set([-0.06, turnIt * 0.2, turnIt * 0.16 + bow * Math.sin(at * 6) * 0.2], HEAD);
    const pant = 0.5 + 0.5 * Math.sin(this.time * 15);
    s.set([0.24 + 0.14 * pant, 0.9, 0, 0.3 - air * 0.9], FACE);
    s.set([0.4, 0.85, 21], TAIL);
    LEGS.forEach((leg, i) => {
      const f = FEET + i * 5;
      const hind = leg[0] === 'H';
      const { lower, foot } = limbs[leg];
      s[f + 1] = air * high * (hind ? 0.46 : 0.66);
      s[f + 3]! += air * (hind ? 0.7 : 1.1);
      s[f + 4]! += air * 0.6;
      if (hind) s[f + 2]! -= bow * high * 0.06 + air * high * 0.16;
      else {
        s[f + 2] = s[f + 2]! + bow * (lower * 0.72 + foot * 0.5) + air * high * 0.16;
        s[f + 3] = lerp(s[f + 3]!, -1.3, bow);
      }
    });
  }

  /** Cada tanto mira a los lados. */
  private glance(): number {
    const t = this.time;
    return Math.sin(t * 0.7) * smooth(0, 0.5, Math.sin(t * 0.27 + 0.6));
  }

  /* ---------------------------------------------------------------- */
  /* De la postura a los huesos                                        */
  /* ---------------------------------------------------------------- */

  private apply(s: Stance, dt: number): void {
    const rig = this.rig!;
    const { breed, limbs, plan } = this.build;
    const { high, long, leg: thick } = breed;
    const { gaze, ears } = this;
    rig.body.position.set(0, high - 0.01 + s[BODY]!, -long * 0.6 + s[BODY + 1]!);
    rig.body.rotation.set(s[BODY + 2]!, s[BODY + 3]!, s[BODY + 4]!, 'YXZ');
    rig.chest.rotation.set(s[CHEST]!, s[CHEST + 1]!, s[CHEST + 2]!, 'YXZ');
    // El cuello y la cabeza se piden en el mundo: lo que se incline el tronco se descuenta.
    const trunkPitch = s[BODY + 2]! + s[CHEST]!;
    const pull = gaze.pull * (1 - s[FACE + 2]!);
    const yaw = clamp(gaze.yaw, -1.5, 1.5) * pull;
    const neckPitch = s[NECK]! - pull * gaze.pitch * 0.3;
    rig.neck.rotation.set(neckPitch - trunkPitch, lerp(s[NECK + 1]!, 0, pull) + yaw * 0.45, 0, 'YXZ');
    rig.head.rotation.set(s[HEAD]! - s[NECK]! - pull * gaze.pitch * 0.7, lerp(s[HEAD + 1]!, 0, pull) + yaw * 0.5, s[HEAD + 2]!, 'YXZ');

    // Boca, lengua y párpados.
    this.blink -= dt;
    if (this.blink < 0) this.blink = 1.8 + Math.random() * 3.6;
    const shut = Math.max(smooth(0.15, 0.08, this.blink) * smooth(0, 0.05, this.blink), s[FACE + 2]!);
    rig.eyes.scale.y = Math.max(0.1, 1 - shut * 0.9);
    rig.jaw.rotation.x = s[FACE]! * 0.75;
    const out = smooth(0.1, 0.7, s[FACE + 1]!) * smooth(0.04, 0.16, s[FACE]!);
    rig.tongue.rotation.x = 0.1 + out * 0.5;
    rig.tongue.scale.set(1, 1, 0.55 + out * 0.6);

    // Las orejas, el pañuelo y lo que cuelga van con retraso.
    const h = Math.min(dt, 0.04);
    const height = s[BODY]! + s[HEAD]! * 0.05;
    if (h > 0) {
      ears.v += ((height - ears.y) * 260 - ears.v * 13) * h;
      ears.y += ears.v * h;
      if (Math.abs(ears.y - height) > high * 0.4) ears.y = height;
    }
    ears.swing = damp(ears.swing, clamp((ears.yaw - rig.neck.rotation.y) * 1.4, -0.4, 0.4), 6, dt);
    ears.yaw = damp(ears.yaw, rig.neck.rotation.y, 5, dt);
    const lag = clamp((height - ears.y) / high, -0.12, 0.12);
    const prick = s[FACE + 3]!;
    const loose = breed.ear === 'media' ? 1 : 2.4;
    const twitch = smooth(0.965, 1, Math.sin(this.time * 0.9)) * Math.sin(this.time * 26) * 0.12;
    for (const [side, k] of [['L', 1], ['R', -1]] as const) {
      rig[`ear${side}`].rotation.set(prick * (breed.ear === 'media' ? -0.12 : 0.1) + this.run * -0.5, 0, k * (-lag * loose * 1.4 + (breed.ear === 'media' ? -prick * 0.1 : prick * 0.18)) + (k > 0 ? twitch : 0) - s[HEAD + 2]! * 0.35, 'YXZ');
      rig[`tip${side}`].rotation.set(-lag * loose * 2.2 - this.run * 0.6, 0, k * -lag * loose * 1.8 - s[HEAD + 2]! * 0.4);
    }

    // Con el pecho levantado, el pico del pañuelo se apoya en él; con la cabeza baja, cae a plomo.
    const bend = neckPitch - trunkPitch;
    rig.scarf.rotation.set(clamp(-bend * 0.72, -1.25, 0.4) - Math.abs(lag) * 1.6 - this.run * 0.25, 0, -s[CHEST + 2]! * 0.8 + ears.swing);

    // La cola: cada tramo repite al anterior con un poco de retraso.
    this.hurry = damp(this.hurry, s[TAIL + 2]!, 4, dt);
    this.wag = (this.wag + this.hurry * dt) % (TAU * 20);
    const amp = s[TAIL + 1]!;
    const raise = breed.flag + s[TAIL]! * (breed.flag < -1.5 ? 1.6 : 1);
    rig.tail1.rotation.set(raise - s[BODY + 2]!, 0, Math.sin(this.wag) * amp * 0.62);
    rig.tail2.rotation.set(breed.flag < -1.5 ? 0.42 : 0.3, 0, Math.sin(this.wag - 0.7) * amp * 0.6);
    rig.tail3.rotation.set(breed.flag < -1.5 ? 0.6 : 0.34, 0, Math.sin(this.wag - 1.4) * amp * 0.6);
    // Sentado o echado, la cola barre el suelo en vez de atravesarlo.
    const seated = clamp(-s[TAIL]! * 2.2, 0, 1);
    if (seated > 0.01) {
      rig.tail1.rotation.x = lerp(rig.tail1.rotation.x, -1.52 - s[BODY + 2]!, seated);
      rig.tail2.rotation.x = lerp(rig.tail2.rotation.x, 0.06, seated);
      rig.tail3.rotation.x = lerp(rig.tail3.rotation.x, 0.08, seated);
      rig.tail1.rotation.y = 0;
      for (const [bone, k] of [[rig.tail1, 0.5], [rig.tail2, 0.55], [rig.tail3, 0.5]] as const) bone.rotation.z = lerp(bone.rotation.z, bone.rotation.z + 0.22 * k, seated);
    }

    rig.body.updateMatrix();
    rig.chest.updateMatrix();
    trunk.copy(rig.body.matrix);
    fore.copy(trunk).multiply(rig.chest.matrix);
    LEGS.forEach((leg, i) => {
      const hind = leg[0] === 'H';
      const { at: [x, y, z], upper, lower, foot } = limbs[leg];
      const parent = hind ? trunk : fore;
      const from = plan[hind ? 0 : 1]![2];
      joint.set(x - from[0], y - from[1], z - from[2]).applyMatrix4(parent);
      turn.setFromRotationMatrix(parent);
      const f = FEET + i * 5;
      const pitch = s[f + 3]!;
      const toe = s[f + 4]!;
      // El talón queda por encima de los dedos, según cómo se incline la caña.
      const shank = foot - thick * 0.85;
      target.set(s[f]!, s[f + 1]! + thick * 0.85 + Math.cos(pitch) * shank, s[f + 2]! + Math.sin(pitch) * shank);
      const splay = clamp((Math.abs(s[f]!) - Math.abs(x)) / (thick * 2), 0, 0.8) * Math.sign(x);
      // La rodilla sale hacia delante; el codo, hacia atrás.
      if (hind) front.set(splay * 0.9, 0.1, 1);
      else front.set(splay * 0.3, 0, -1);
      solve(joint, target, upper, lower, front, hind ? 1 : -1, up, low);
      rig[`up${leg}`].quaternion.copy(turn).invert().multiply(up);
      rig[`low${leg}`].quaternion.copy(up).invert().multiply(low);
      paws.setFromAxisAngle(X, pitch);
      rig[`paw${leg}`].quaternion.copy(low).invert().multiply(paws);
      rig[`toe${leg}`].rotation.x = toe - pitch;
    });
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
