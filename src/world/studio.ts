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
import { Sculpt } from './geo.ts';
import { Hiker } from './hiker.ts';
import type { Pose } from './hiker.ts';
import { angleDelta, damp, dampAngle, lerp, noise, rng, smooth, TAU } from './math.ts';
import { propGeometry, SWAY, TINT_FROM, TURF } from './props.ts';
import type { PropName } from './props.ts';
import { drawn, Stamps, toon, world } from './toon.ts';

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

const RADIUS = 5.2;
const PACE = 1.3;
const LIGHTS = BIOMES.fuente.lights;

/** Bola de hierba con un camino que le da la vuelta. */
function planet(): THREE.Mesh {
  const { ground, patch, path, edge } = BIOMES.fuente;
  const [grass, dark, dirt, rim] = [ground[0], patch[0], path, edge].map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color, THREE.Color];
  const columns = 240;
  // Cada fila va de un costado a otro; en los bordes del camino hay filas dobles para que el corte sea limpio.
  const rows: { at: number; side: number; tint: 'grass' | 'rim' | 'dirt' }[] = [];
  const outer = Array.from({ length: 26 }, (_, i) => 1.42 - (1.42 - 0.1) * smooth(-0.6, 1, i / 25));
  outer.forEach((at) => rows.push({ at: -at, side: -1, tint: 'grass' }));
  rows.push({ at: -0.1, side: -1, tint: 'rim' }, { at: -0.084, side: -1, tint: 'rim' }, { at: -0.084, side: -1, tint: 'dirt' }, { at: 0, side: 0, tint: 'dirt' }, { at: 0.084, side: 1, tint: 'dirt' }, { at: 0.084, side: 1, tint: 'rim' }, { at: 0.1, side: 1, tint: 'rim' });
  outer.reverse().forEach((at) => rows.push({ at, side: 1, tint: 'grass' }));

  const position: number[] = [];
  const normal: number[] = [];
  const color: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  for (let a = 0; a <= columns; a++) {
    const turn = (a / columns) * TAU;
    // El ruido se lee sobre un círculo para que la vuelta cierre sin costura.
    const loop = (scale: number, shift: number) => noise(Math.cos(turn) * scale + shift, Math.sin(turn) * scale + shift);
    for (const { at, side, tint } of rows) {
      const wobble = tint === 'grass' && Math.abs(at) > 0.101 ? 0 : (loop(9, side * 7 + 20) - 0.5) * 0.045 + (loop(26, side * 5 + 50) - 0.5) * 0.02;
      const lean = at + wobble * Math.abs(side);
      const n: [number, number, number] = [Math.sin(lean), Math.cos(lean) * Math.cos(turn), Math.cos(lean) * Math.sin(turn)];
      const rough = tint === 'grass' ? 0.022 : 0;
      normal.push(...n);
      position.push(...n.map((v) => v * (RADIUS + rough)));
      if (tint === 'grass') c.copy(grass).lerp(dark, smooth(0.42, 0.62, noise(n[1] * 4 + 9, n[2] * 4 + n[0] * 5)));
      else c.copy(tint === 'rim' ? rim : dirt);
      color.push(c.r, c.g, c.b);
    }
  }
  const w = rows.length;
  for (let a = 0; a < columns; a++) {
    for (let r = 0; r < w - 1; r++) {
      const i = a * w + r;
      index.push(i, i + w, i + 1, i + 1, i + w, i + w + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geo.setIndex(index);
  const mesh = new THREE.Mesh(geo, toon());
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Qué crece en el planeta: cuántos, tamaño y a qué distancia del camino. */
const GARDEN: [PropName, number, number, number, number, string[]?][] = [
  ['roble', 9, 0.34, 0.42, 1.15, ['#ffffff', '#f2ecc8', '#dfe8cf']],
  ['pino', 6, 0.36, 0.46, 1.15],
  ['arbusto', 12, 0.4, 0.26, 1.1, ['#ffffff', '#f4e6c0', '#dce8d0']],
  ['roca', 8, 0.4, 0.24, 1.1],
  ['oveja', 3, 0.5, 0.36, 0.7],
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
      .tube(0.21, 0.25, 0.44, '#7d5b41', { at: [0, 0.22, 0] }, 14)
      .tube(0.19, 0.19, 0.012, '#d8b98a', { at: [0, 0.444, 0] }, 14)
      .ring(0.12, 0.004, '#b08e61', { at: [0, 0.451, 0], rot: [Math.PI / 2, 0, 0] })
      .ring(0.06, 0.004, '#b08e61', { at: [0, 0.451, 0], rot: [Math.PI / 2, 0, 0] })
      .build());
    this.stump.position.set(0, 0, -0.1);
    this.hiker.seatHeight = 0.45;
    const side = 0.92;
    const ahead = 0.42;
    this.dog.root.position.set(side, Math.sqrt(RADIUS ** 2 - side ** 2 - ahead ** 2) - RADIUS + 0.005, ahead);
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
      const turf = TURF.has(prop);
      const small = turf || prop === 'flor';
      const stamps = new Stamps(propGeometry(prop, 'verde'), count, { sway: (SWAY[prop] ?? 0) * 0.5, tinted: true, tintFrom: TINT_FROM[prop] ?? 0, shadow: !small, side: turf ? THREE.DoubleSide : THREE.FrontSide });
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
    // Para descansar, la mochila al suelo.
    this.hiker.carry(pose !== 'sit', { parent: this.scene, position: new THREE.Vector3(-0.62, 0, -0.12), yaw: 0.5 });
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
    hiker.update(dt, this.pose, moved);
    dog.root.visible = dog.present;
    dog.update(dt, moved, this.pose === 'sit' || (this.pose === 'stand' && this.focus === 'perro'), this.pose === 'cheer');
    const seat = hiker.sitting;
    this.stump.visible = seat > 0.02;
    this.stump.scale.set(0.6 + seat * 0.4, Math.max(0.01, seat), 0.6 + seat * 0.4);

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
    world.uBend.value = 0;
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
