/**
 * El vestidor: el senderista anda sobre un planeta de bolsillo que rueda bajo
 * sus pies. Así se le ve caminar de verdad sin que se marche de la pantalla.
 */
import * as THREE from 'three';
import type { Look } from '../../shared/look.ts';
import { FarLand, MistSea, Mood, Sky } from './backdrop.ts';
import { BIOMES } from './biomes.ts';
import type { Ridge } from './biomes.ts';
import { Dog } from './dog.ts';
import type { Mood as Whim } from './dog.ts';
import { Sculpt } from './geo.ts';
import { Hiker, seatBack } from './hiker.ts';
import type { Pose } from './hiker.ts';
import { angleDelta, clamp, damp, dampAngle, lerp, noise, rng, smooth, TAU } from './math.ts';
import { propGeometry, stampOptions, TURF } from './props.ts';
import type { PropName } from './props.ts';
import { groundMaterial } from './terrain.ts';
import { drawn, Stamps, world } from './toon.ts';

/** Qué parte se está retocando: la cámara se acerca a mirarla. */
export type Focus = 'todo' | 'cara' | 'ropa' | 'piernas' | 'equipo' | 'perro';

interface Frame {
  /** Giro de la cámara: 0 es de frente. */
  yaw: number;
  pitch: number;
  /** Metros que deben caber a lo alto y a lo ancho. */
  tall: number;
  wide: number;
  /** Altura a la que se mira. */
  y: number;
  dog?: boolean;
}

const FRAMES: Record<Focus, Frame> = {
  todo: { yaw: 0.62, pitch: 0.06, tall: 2.35, wide: 2.3, y: 0.92 },
  cara: { yaw: 0.42, pitch: 0.02, tall: 0.92, wide: 0.9, y: 1.62 },
  ropa: { yaw: 0.5, pitch: 0.04, tall: 1.5, wide: 1.35, y: 1.25 },
  piernas: { yaw: 0.75, pitch: 0.08, tall: 1.35, wide: 1.3, y: 0.52 },
  equipo: { yaw: 2.45, pitch: 0.06, tall: 2.05, wide: 1.8, y: 0.98 },
  perro: { yaw: 0.75, pitch: 0.1, tall: 1.25, wide: 1.5, y: 0.36, dog: true },
};

/** Sierras bajas y lejanas: aquí lo que se mira es a quien anda. */
const RIDGES: Ridge[] = [
  { shape: 'peaks', color: '#8fb0b8', lit: '#b9c8c0', height: 24, haze: 0.55 },
  { shape: 'hills', color: '#7ea39c', lit: '#a5bba2', height: 11, haze: 0.4 },
];

/** Donde espera el perro, y donde se sienta a pedir mimos mientras se descansa. */
const HEEL = [0.92, 0.42] as const;
const LAP = [-0.52, 0.5] as const;

const RADIUS = 5.2;
const PACE = 1.3;
const LIGHTS = BIOMES.fuente.lights;

/** Altura del suelo del planeta junto al senderista. */
const turf = (x: number, z: number) => Math.sqrt(RADIUS ** 2 - x * x - z * z) - RADIUS + 0.005;

/** Bola de hierba con un camino que le da la vuelta, con la misma pintura que las rutas. */
function planet(): THREE.Mesh {
  const [columns, rows] = [150, 64];
  // El ruido se lee sobre un círculo para que la vuelta cierre sin costura.
  const radius = (lean: number, turn: number) => {
    const [y, z] = [Math.cos(turn), Math.sin(turn)];
    const field = smooth(0.1, 0.22, Math.abs(lean));
    return RADIUS + field * (0.02 + noise(y * 9 + lean * 7, z * 9 - lean * 5) * 0.045 + noise(y * 3 + 7, z * 3 + lean * 4) * 0.09 * smooth(0.2, 0.7, Math.abs(lean)));
  };
  const place = (lean: number, turn: number, out: THREE.Vector3) => {
    const r = radius(lean, turn);
    return out.set(Math.sin(lean) * r, Math.cos(lean) * Math.cos(turn) * r, Math.cos(lean) * Math.sin(turn) * r);
  };
  const position: number[] = [];
  const normal: number[] = [];
  const info: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const [p, du, dv] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const c = new THREE.Color(BIOMES.fuente.ground[0]);
  for (let a = 0; a <= columns; a++) {
    const turn = (a / columns) * TAU;
    for (let r = 0; r <= rows; r++) {
      // Más filas cerca del camino, que es lo que se mira.
      const k = (r / rows) * 2 - 1;
      const lean = k * (0.45 + 0.55 * Math.abs(k)) * 1.42;
      place(lean, turn, p);
      du.subVectors(place(lean + 0.01, turn, du), p);
      dv.subVectors(place(lean, turn + 0.01, dv), p);
      position.push(p.x, p.y, p.z);
      normal.push(...dv.cross(du).normalize().toArray());
      // Las texturas del suelo se repiten cada 60: la vuelta entera mide eso.
      info.push((lean * RADIUS * 60) / (TAU * RADIUS), (turn / TAU) * 60, 0, 0);
      color.push(c.r, c.g, c.b);
      if (a < columns && r < rows) {
        const i = a * (rows + 1) + r;
        index.push(i, i + rows + 1, i + 1, i + 1, i + rows + 1, i + rows + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('info', new THREE.Float32BufferAttribute(info, 4));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, groundMaterial(BIOMES.fuente, true).material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Qué crece en el planeta: cuántos, tamaño y a qué distancia del camino. */
const GARDEN: [PropName, number, number, number, number, string[]?][] = [
  ['roble', 14, 0.34, 0.42, 1.15, ['#ffffff', '#f2ecc8', '#dfe8cf']],
  ['pino', 10, 0.36, 0.46, 1.15],
  ['arbusto', 12, 0.4, 0.26, 1.1, ['#ffffff', '#f4e6c0', '#dce8d0']],
  ['roca', 8, 0.4, 0.24, 1.1],
  ['oveja', 4, 0.42, 0.3, 0.6],
  ['hierba', 420, 0.62, 0.125, 1.2, ['#a9b265', '#8fa05c', '#bdbb70', '#9dab62']],
  ['flor', 90, 0.6, 0.14, 0.9, ['#fbf4e2', '#fbf4e2', '#e6b85c', '#d98a6a', '#b7a4c4']],
];

export class StudioScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(24, 1, 0.2, 900);
  readonly mood = new Mood();
  readonly hiker: Hiker;
  private readonly dog: Dog;
  private readonly ball = new THREE.Group();
  private readonly stump: THREE.Mesh;
  private readonly crown = new THREE.Vector3();
  private since = 0;
  private readonly sky = new Sky(-0.7, 0.3);
  private readonly far = new FarLand(RIDGES, 23, -1);
  private readonly mist = new MistSea(-2.6);
  private readonly sun = new THREE.DirectionalLight();
  private readonly ambient = new THREE.HemisphereLight();
  private pose: Pose = 'walk';
  private focus: Focus = 'todo';
  private speed = PACE;
  private pop = 0;
  private ratio = { half: 1, aspect: 1, free: 1 };
  private readonly cam = { yaw: 1.1, pitch: 0.1, dist: 9, x: 0, y: 0.95, z: 0 };
  private readonly orbit = { yaw: 0, pitch: 0, vx: 0, idle: 9 };
  private fresh = true;

  constructor(look: Look) {
    this.hiker = new Hiker(look);
    this.dog = new Dog(look);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const box = this.sun.shadow.camera;
    box.left = box.bottom = -3.4;
    box.right = box.top = 3.4;
    box.near = 1;
    box.far = 40;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.radius = 3;

    this.ball.position.y = -RADIUS;
    this.ball.add(planet());
    this.plant();
    this.stump = drawn(new Sculpt()
      .of('corteza')
      .limb([[0, -0.06, 0], [0, 0.1, 0], [0.01, 0.28, 0], [0.012, 0.425, 0]], [0.3, 0.235, 0.215, 0.222], '#7d5b41', { sides: 20, steps: 4, rough: 0.05 })
      .limb([[0.14, 0.1, 0.1], [0.27, 0.02, 0.17], [0.4, -0.07, 0.2]], [0.085, 0.06, 0.025], '#74543d', { sides: 9, steps: 3, rough: 0.06 })
      .limb([[-0.15, 0.1, 0.05], [-0.28, 0.02, 0.05], [-0.42, -0.08, 0.12]], [0.085, 0.055, 0.025], '#74543d', { sides: 9, steps: 3, rough: 0.06 })
      .limb([[0.02, 0.1, -0.16], [0.07, 0.01, -0.3], [0.05, -0.08, -0.42]], [0.08, 0.05, 0.02], '#74543d', { sides: 9, steps: 3, rough: 0.06 })
      .limb([[0.18, 0.24, 0.06], [0.27, 0.31, 0.09]], [0.036, 0.028], '#6d4e39', { sides: 8, steps: 1 })
      .of('madera')
      .turned([[0.0001, 0.446], [0.06, 0.447], [0.062, 0.444], [0.12, 0.446], [0.122, 0.443], [0.175, 0.445], [0.178, 0.441], [0.205, 0.438], [0.219, 0.42]], '#dcbd8d', { at: [0.012, 0, 0] }, 22)
      .wash('#8f9c58', (x, y, z, up) => smooth(0.3, 0.9, up + noise(x * 14, z * 14) * 0.6) * smooth(0.4, 0.34, y) * 0.8)
      .build({ cells: 40 }));
    this.stump.position.set(0, 0, -seatBack());
    this.hiker.seatHeight = 0.45;
    this.dog.root.position.set(HEEL[0], turf(...HEEL), HEEL[1]);
    this.scene.add(this.sky.group, this.far.mesh, this.mist.mesh, this.sun, this.sun.target, this.ambient, this.ball, this.stump, this.hiker.root, this.dog.root);
  }

  private plant(): void {
    const random = rng(77);
    const m = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const spin = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3();
    const tint = new THREE.Color();
    const taken: THREE.Vector3[] = [];
    for (const [prop, count, size, from, to, tints] of GARDEN) {
      const small = TURF.has(prop) || prop === 'flor';
      const stamps = new Stamps(propGeometry(prop, 'verde'), count, stampOptions(prop, 0.5));
      for (let i = 0; i < count; i++) {
        for (let tries = 0; tries < 30; tries++) {
          const at = lerp(from, to, random() ** (small ? 1.8 : 1.2)) * (random() < 0.5 ? -1 : 1);
          const a = random() * TAU;
          n.set(Math.sin(at), Math.cos(at) * Math.cos(a), Math.cos(at) * Math.sin(a));
          if (!small && taken.some((p) => p.distanceTo(n) < 0.17)) continue;
          if (!small) taken.push(n.clone());
          const k = size * (0.8 + random() * 0.45);
          turn.setFromUnitVectors(up, n).multiply(spin.setFromAxisAngle(up, random() * TAU));
          stamps.mesh.setMatrixAt(i, m.compose(n.clone().multiplyScalar(RADIUS + (small ? 0.01 : -0.015)), turn, new THREE.Vector3(k, k, k)));
          stamps.mesh.setColorAt(i, tint.set(tints ? tints[Math.floor(random() * tints.length)]! : '#ffffff'));
          break;
        }
      }
      this.ball.add(stamps.mesh);
    }
  }

  wear(look: Look): void {
    this.hiker.wear(look);
    this.dog.wear(look);
    if (!this.fresh) this.pop = 1;
  }

  look(focus: Focus): void {
    if (this.focus === focus) return;
    this.focus = focus;
    // Al cambiar de tema la cámara vuelve a su sitio, por el lado más corto.
    this.orbit.yaw = angleDelta(0, this.orbit.yaw);
    this.orbit.idle = 99;
  }

  act(pose: Pose): void {
    if (this.pose === pose) return;
    this.pose = pose;
    this.since = 0;
    // Para descansar, la mochila al suelo.
    this.hiker.carry(pose !== 'sit', { parent: this.scene, position: new THREE.Vector3(0.66, turf(0.66, -0.2), -0.2), yaw: -0.4 });
  }

  drag(dx: number, dy: number): void {
    this.orbit.yaw -= dx * 0.009;
    this.orbit.vx = -dx * 0.009;
    this.orbit.pitch = Math.min(0.5, Math.max(-0.12, this.orbit.pitch + dy * 0.004));
    this.orbit.idle = 0;
  }

  resize(width: number, height: number, { top, bottom, right }: { top: number; bottom: number; right: number }): void {
    const free = Math.max(120, height - bottom - top);
    this.camera.aspect = width / height;
    this.ratio = { half: Math.tan((this.camera.fov * Math.PI) / 360), aspect: (width - right) / height, free: free / height };
    this.camera.setViewOffset(width, height, right / 2, (bottom - top) / 2, width, height);
    this.camera.updateProjectionMatrix();
  }

  /** El perro: va al lado, se entretiene mientras espera y se acerca cuando su humano se sienta. */
  private keep(dt: number): void {
    const { dog, hiker, pose, speed } = this;
    dog.root.visible = dog.present;
    if (!dog.present) return;
    this.since += dt;
    const { position, rotation } = dog.root;
    const [x, z] = pose === 'sit' && this.since > 1.6 ? LAP : HEEL;
    const [dx, dz] = [x - position.x, z - position.z];
    const away = Math.hypot(dx, dz);
    // Rodea los pies por delante.
    const round = dz + Math.min(0.75, Math.abs(dx) * 0.8);
    const go = away > 0.04 ? Math.min(0.95, away * 3) / Math.hypot(dx, round) : 0;
    const [vx, vz] = [dx * go, round * go];
    position.x += vx * dt;
    position.z += vz * dt;
    position.y = turf(position.x, position.z);
    const pace = Math.hypot(vx, vz + speed);
    const rest = pose === 'sit' && x < 0 ? 2.1 : 0;
    const before = rotation.y;
    rotation.y = dampAngle(before, pace > 0.12 ? Math.atan2(vx, vz + speed) : rest, 6, dt);
    const spin = pace > 0.12 ? 0 : Math.abs(angleDelta(before, rotation.y)) * dog.tall * 0.9;

    let whim: Whim = 'stand';
    if (pose === 'cheer') whim = 'happy';
    else if (pace < 0.12 && Math.abs(angleDelta(rotation.y, rest)) < 0.5) {
      const t = this.since % 26;
      if (pose === 'sit') whim = 'sit';
      else if (pose === 'stand') whim = t < 1 ? 'stand' : t < 9 ? 'sit' : t < 12 ? 'scratch' : t < 15 ? 'sit' : t < 17 ? 'shake' : t < 22 ? 'sniff' : 'stand';
    }
    dog.joy = hiker.petting;
    const { gaze } = dog;
    const watch = pose === 'stand' ? (this.since % 7 < 4 ? 1 : 0) : pose === 'walk' ? (world.uTime.value % 11 > 8.6 ? 0.9 : 0) : 1;
    gaze.pull = damp(gaze.pull, watch, 4, dt);
    gaze.yaw = dampAngle(gaze.yaw, clamp(angleDelta(rotation.y, Math.atan2(-position.x, -position.z)), -1.35, 1.35), 6, dt);
    gaze.pitch = damp(gaze.pitch, clamp(Math.atan2((pose === 'sit' ? 1.05 : 1.55) - dog.tall * 1.25, Math.hypot(position.x, position.z)), -0.2, 0.75), 6, dt);
    dog.update(dt, Math.max(pace * dt, spin), whim);
  }

  update(dt: number): void {
    const { hiker, dog, cam, orbit, ratio } = this;
    const walking = this.pose === 'walk';
    this.speed = damp(this.speed, walking ? PACE : 0, walking ? 4 : 7, dt);
    if (this.speed < 0.02) this.speed = 0;
    const moved = this.speed * dt;
    this.ball.rotation.x -= moved / RADIUS;

    // Un saltito al estrenar algo.
    this.pop = Math.max(0, this.pop - dt * 2.6);
    const bounce = Math.sin(this.pop * TAU * 1.25) * this.pop * 0.05;
    hiker.root.scale.set(1 - bounce * 0.6, 1 + bounce, 1 - bounce * 0.6);
    hiker.friend = dog.present ? dog.crown(this.crown) : null;
    hiker.update(dt, this.pose, moved);
    this.keep(dt);
    const seat = hiker.sitting;
    // El tocón asoma antes de que se siente y se va cuando ya está de pie.
    const stump = damp(this.stump.scale.y, this.pose === 'sit' || seat > 0.35 ? 1 : 0, 9, dt);
    this.stump.visible = stump > 0.02;
    this.stump.scale.set(0.6 + stump * 0.4, Math.max(0.01, stump), 0.6 + stump * 0.4);

    // La cámara.
    const f = FRAMES[this.focus === 'perro' && !dog.present ? 'todo' : this.focus];
    orbit.idle += dt;
    if (orbit.idle > 0.05) {
      orbit.yaw += orbit.vx;
      orbit.vx *= Math.exp(-5 * dt);
    }
    if (orbit.idle > 12) {
      orbit.yaw = damp(angleDelta(0, orbit.yaw), 0, 2.4, dt);
      orbit.pitch = damp(orbit.pitch, 0, 2.4, dt);
    }
    const dist = Math.max(f.tall / (2 * ratio.half * ratio.free), f.wide / (2 * ratio.half * ratio.aspect));
    const low = this.pose === 'sit' && !f.dog ? 0.42 * seat : 0;
    const aim = f.dog ? dog.root.position : hiker.root.position;
    const y = f.dog ? aim.y + f.y : Math.max(0.5, f.y - low);
    const rate = this.fresh ? 1e3 : 4;
    cam.yaw = dampAngle(cam.yaw, f.yaw, rate, dt || 1);
    cam.pitch = damp(cam.pitch, f.pitch, rate, dt || 1);
    cam.dist = damp(cam.dist, dist, rate, dt || 1);
    cam.x = damp(cam.x, aim.x, rate, dt || 1);
    cam.y = damp(cam.y, y, rate, dt || 1);
    cam.z = damp(cam.z, aim.z, rate, dt || 1);
    this.fresh = false;
    const yaw = cam.yaw + orbit.yaw;
    const pitch = cam.pitch + orbit.pitch;
    this.camera.position.set(cam.x + Math.sin(yaw) * Math.cos(pitch) * cam.dist, cam.y + Math.sin(pitch) * cam.dist, cam.z + Math.cos(yaw) * Math.cos(pitch) * cam.dist);
    this.camera.lookAt(cam.x, cam.y, cam.z);

    // Luz de mañana, siempre a favor de quien mira.
    world.uBend.value = world.uCloud.value = 0;
    world.uCap.value.w = 0;
    world.uShift.value.set(0, 0);
    world.uClear.value = 0;
    world.uFocus.value.set(0, 0, 0);
    this.mood.set(LIGHTS, 0.1);
    this.sun.color.copy(this.mood.sun);
    this.sun.intensity = this.mood.sunPower;
    this.ambient.color.copy(this.mood.shade);
    this.ambient.groundColor.copy(this.mood.shade).multiplyScalar(0.94);
    this.ambient.intensity = this.mood.shadePower;
    this.mood.ink();
    this.mist.tint(world.uMist.value);
    world.uMistTop.value = -1.15;
    world.uMistDepth.value = 2;
    this.sun.target.position.set(0.2, 0.7, 0);
    const from = yaw - 0.75;
    this.sun.position.set(0.2 + Math.sin(from) * 9, 11, Math.cos(from) * 9);
    this.sky.update(this.mood, this.camera);
    this.far.update(this.mood, this.camera, this.sky.sunDirection, this.ball.rotation.x * -0.01, 0.5);
    this.mist.update(this.mood, this.camera.position);
  }
}
