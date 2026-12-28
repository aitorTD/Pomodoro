/** La cabeza del perro: decide adónde ir, qué oler y cuándo pedir un trozo de tomate. */
import * as THREE from 'three';
import type { Dog, Mood } from './dog.ts';
import type { Pose } from './hiker.ts';
import { angleDelta, clamp, damp, dampAngle } from './math.ts';
import type { Trail } from './terrain.ts';

/** Un sitio respecto al asiento: `x` hacia la izquierda de quien se sienta y `z` hacia delante. */
export interface Nook { at: THREE.Vector3; yaw: number }

export interface Outing {
  trail: Trail;
  /** Metros de ruta recorridos. */
  s: number;
  pose: Pose;
  /** Dónde está el senderista y hacia dónde mira. */
  feet: THREE.Vector3;
  yaw: number;
  /** En las paradas: el asiento, la mochila, su sitio para dormir y el de celebrar. */
  camp: { seat: Nook; pack: THREE.Vector3; bed: Nook; party: Nook; beg: readonly [x: number, z: number] } | null;
  /** Segundos que lleva la persona sentada. */
  seated: number;
  arrived: boolean;
  snack: boolean;
  fresh: boolean;
  /** Altura del suelo en un punto. */
  floor: (x: number, z: number) => number;
}

type Errand = 'ahead' | 'sniff' | 'wait' | 'dash' | 'shake';
/** El descanso de la persona se repite cada tantos segundos, y el perro se lo sabe. */
const ROUTINE = 74;

export class Companion {
  /** Posición absoluta. */
  readonly at = new THREE.Vector3();
  yaw = Math.PI;
  private readonly dog: Dog;
  private errand: Errand = 'ahead';
  private clock = 9;
  private readonly spot = { s: 0, u: 0 };
  private speed = 0;
  private idle = 0;
  private wasSeated = false;

  constructor(dog: Dog) {
    this.dog = dog;
  }

  update(dt: number, o: Outing): void {
    const goal = target;
    let face: number | null = null;
    let mood: Mood = 'stand';
    let fast = 4.4;
    /** Cuánto busca a la persona con la mirada. */
    let watch = 0;
    this.idle = o.pose === 'stand' && !o.camp ? this.idle + dt : 0;

    if (o.camp && o.pose !== 'walk') {
      const { camp } = o;
      const t = o.seated;
      const beat = t % ROUTINE;
      const begging = t < ROUTINE ? beat < 37 : beat > 19 && beat < 37;
      if (o.arrived) {
        goal.copy(camp.party.at);
        face = camp.party.yaw;
        mood = 'happy';
      } else if (o.pose === 'stand' && this.wasSeated) {
        // Toca irse: se despereza con una sacudida.
        goal.copy(this.at);
        face = this.yaw;
        mood = 'shake';
      } else if (o.pose === 'stand' || t < 4.5) {
        // Primero, ver qué hay en la mochila.
        goal.set(camp.pack.x + Math.sin(camp.seat.yaw) * 0.72, 0, camp.pack.z + Math.cos(camp.seat.yaw) * 0.72);
        this.detour(goal, camp.seat);
        face = Math.atan2(camp.pack.x - this.at.x, camp.pack.z - this.at.z);
        mood = 'sniff';
        fast = 2.2;
      } else if (begging) {
        this.place(camp.seat, camp.beg[0], camp.beg[1], goal);
        this.detour(goal, camp.seat);
        face = Math.atan2(camp.seat.at.x - goal.x, camp.seat.at.z - goal.z);
        mood = t < ROUTINE && beat > 17 && beat < 20.6 ? 'scratch' : 'sit';
        watch = o.snack ? 1 : 0.75;
        fast = 1.7;
      } else {
        goal.copy(camp.bed.at);
        this.detour(goal, camp.seat);
        face = camp.bed.yaw;
        mood = 'lie';
        fast = 1.1;
      }
      this.errand = 'ahead';
      this.clock = 5;
    } else if (o.camp) {
      // De camino al asiento o de vuelta, al lado.
      const side = Math.sign(Math.sin(this.yaw - o.yaw)) || 1;
      goal.set(o.feet.x + Math.sin(o.yaw + side * 0.95) * 1.15, 0, o.feet.z + Math.cos(o.yaw + side * 0.95) * 1.15);
    } else if (o.pose === 'stand') {
      // Pausa: vuelve, se sienta y, si la cosa se alarga, se echa.
      o.trail.point(o.s + 0.95, o.trail.biome.camSide * 0.8, goal);
      face = Math.atan2(o.feet.x - goal.x, o.feet.z - goal.z);
      mood = this.idle > 26 ? 'lie' : 'sit';
      watch = this.idle > 26 ? 0 : 0.9;
      fast = 2.6;
    } else {
      const errand = this.roam(dt, o, goal);
      ({ face, mood, fast, watch } = errand);
    }
    this.wasSeated = o.seated > 0 || (this.wasSeated && o.pose === 'stand' && !!o.camp);
    if (o.fresh || Math.hypot(this.at.x - goal.x, this.at.z - goal.z) > 26) {
      this.at.copy(goal);
      this.speed = 0;
      this.yaw = face ?? o.yaw;
      this.at.y = o.floor(goal.x, goal.z);
      if (o.fresh) this.dog.snap(mood);
    }
    this.travel(dt, o, goal, face, mood, fast);
    this.look(dt, o, watch);
  }

  /** Por el camino: delante casi siempre, con recados propios. */
  private roam(dt: number, o: Outing, goal: THREE.Vector3): { face: number | null; mood: Mood; fast: number; watch: number } {
    const { trail, s } = o;
    const { spot } = this;
    this.clock -= dt;
    const here = -this.at.z;
    const near = Math.hypot(this.at.x - (trail.cx(spot.s) + spot.u), here - spot.s) < 0.5;
    switch (this.errand) {
      case 'sniff':
        if (s > spot.s + 1.4 || this.clock < 0) this.back(9 + Math.random() * 9);
        trail.point(spot.s, spot.u, goal);
        return { face: Math.atan2(trail.cx(spot.s) + spot.u * 2 - this.at.x, -0.4), mood: 'sniff', fast: 3.6, watch: 0 };
      case 'wait':
        if (s > spot.s - 1.5) this.back(8 + Math.random() * 8);
        trail.point(spot.s, spot.u, goal);
        return { face: Math.atan2(o.feet.x - this.at.x, o.feet.z - this.at.z), mood: spot.s - s > 3.6 ? 'sit' : 'stand', fast: 4.2, watch: 0.9 };
      case 'dash':
        if (near || this.clock < 0) this.back(4 + Math.random() * 6);
        trail.point(spot.s, spot.u, goal);
        return { face: null, mood: 'stand', fast: 5.4, watch: 0 };
      case 'shake':
        if (this.clock < 0) this.back(7 + Math.random() * 8);
        goal.copy(this.at);
        return { face: this.yaw, mood: 'shake', fast: 1, watch: 0 };
      default: {
        if (this.clock < 0 && s < trail.length - 25 && Math.abs(trail.nearest(s).s - s) > 14) {
          const pick = Math.random();
          const side = Math.random() < 0.5 ? -1 : 1;
          if (pick < 0.46) this.go('sniff', s + 4 + Math.random() * 3, side * (1.25 + Math.random() * 0.5), 12);
          else if (pick < 0.72) this.go('wait', s + 6.5, side * 0.5, 20);
          else if (pick < 0.9) this.go('dash', s + 11, side * 0.9, 7);
          else this.go('shake', here, 0, 1.75);
        }
        const time = s * 0.13;
        // Al adelantar deja sitio a quien anda.
        const passing = Math.abs(here - s) < 1.7;
        const lane = this.at.x - trail.cx(here);
        const u = passing ? (lane < 0 ? -0.85 : 0.85) : 0.75 * Math.sin(time * 1.3 + 1);
        trail.point(Math.min(s + 3.1 + Math.sin(time * 3) * 1.1, Math.max(s + 1.4, here + 1.5)), u, goal);
        return { face: null, mood: 'stand', fast: 4.4, watch: Math.max(0, Math.sin(time * 5.1) - 0.72) * 3 };
      }
    }
  }

  private go(errand: Errand, s: number, u: number, clock: number): void {
    this.errand = errand;
    this.spot.s = s;
    this.spot.u = u;
    this.clock = clock;
  }

  private back(clock: number): void {
    this.errand = 'ahead';
    this.clock = clock;
  }

  /** Un punto dado respecto al asiento. */
  private place({ at, yaw }: Nook, x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(at.x + Math.cos(yaw) * x + Math.sin(yaw) * z, 0, at.z - Math.sin(yaw) * x + Math.cos(yaw) * z);
  }

  /** Rodea a la persona por delante en vez de atravesarla. */
  private detour(goal: THREE.Vector3, seat: Nook): void {
    const [cos, sin] = [Math.cos(seat.yaw), Math.sin(seat.yaw)];
    const across = (p: THREE.Vector3) => cos * (p.x - seat.at.x) - sin * (p.z - seat.at.z);
    const [mine, other] = [across(this.at), across(goal)];
    if (mine * other >= 0 || Math.abs(mine) > 3) return;
    const ahead = sin * (this.at.x - seat.at.x) + cos * (this.at.z - seat.at.z);
    this.place(seat, ahead > 1.05 ? Math.sign(other) * 0.7 : mine, 1.5, goal);
  }

  /** Avanza hacia donde apunta el morro: gira y corre, sin patinar de lado. */
  private travel(dt: number, o: Outing, goal: THREE.Vector3, face: number | null, mood: Mood, fast: number): void {
    const { at, dog } = this;
    const dx = goal.x - at.x;
    const dz = goal.z - at.z;
    const away = Math.hypot(dx, dz);
    const still = away < (this.speed > 0.05 ? 0.14 : 0.4) && (face !== null || o.pose !== 'walk');
    const aim = still ? (face ?? this.yaw) : Math.atan2(dx, dz);
    const off = angleDelta(this.yaw, aim);
    const wish = still ? 0 : clamp(away * 1.7, 0.35, fast) * Math.max(0.12, Math.cos(clamp(off, -1.5, 1.5)));
    this.speed = damp(this.speed, wish, wish > this.speed ? 4 : 8, dt);
    if (still && this.speed < 0.08) this.speed = 0;
    const step = Math.min(this.speed * dt, away);
    const before = this.yaw;
    this.yaw = dampAngle(this.yaw, aim, still ? 4.5 : 6.5, dt);
    at.x += Math.sin(this.yaw) * step;
    at.z += Math.cos(this.yaw) * step;
    at.y = damp(at.y, o.floor(at.x, at.z), 14, dt);
    // Para girar en el sitio también mueve las patas.
    const spin = still ? Math.abs(angleDelta(before, this.yaw)) * dog.tall * 0.9 : 0;
    dog.update(dt, Math.max(step, spin), mood);
  }

  /** Busca la cara de la persona, o lo que tenga en la mano. */
  private look(dt: number, o: Outing, watch: number): void {
    const { gaze, tall } = this.dog;
    gaze.pull = damp(gaze.pull, watch, 4, dt);
    if (gaze.pull < 0.01) return;
    const [dx, dz] = [o.feet.x - this.at.x, o.feet.z - this.at.z];
    const high = (o.seated > 0 ? (o.snack ? 0.8 : 1.15) : 1.55) - tall * 1.25;
    gaze.yaw = dampAngle(gaze.yaw, clamp(angleDelta(this.yaw, Math.atan2(dx, dz)), -1.35, 1.35), 6, dt);
    gaze.pitch = damp(gaze.pitch, clamp(Math.atan2(high, Math.hypot(dx, dz)), -0.2, 0.75), 6, dt);
  }
}

const target = new THREE.Vector3();
