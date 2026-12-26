/** La ruta en marcha: un camino que se construye por delante y se recicla por detrás. */
import * as THREE from 'three';
import type { Look } from '../../shared/look.ts';
import type { Route } from '../../shared/routes.ts';
import { WALK_SPEED } from '../../shared/timeline.ts';
import type { Place } from '../../shared/timeline.ts';
import { Birds, drift, FarLand, Mood, Sky } from './backdrop.ts';
import { BIOMES } from './biomes.ts';
import type { Scatter } from './biomes.ts';
import { Dog } from './dog.ts';
import { Hiker } from './hiker.ts';
import type { Pose } from './hiker.ts';
import { signboard } from './landmarks.ts';
import type { Landmark } from './landmarks.ts';
import { angleDelta, clamp, damp, dampAngle, lerp, rng, smooth, TAU } from './math.ts';
import { BLAZE_COLOR, propGeometry, SWAY, TINT_FROM, TURF } from './props.ts';
import { drawn, flat, Stamps, world } from './toon.ts';
import { CHUNK, GroundChunk, groundMaterial, tone, Trail, waterMaterial } from './terrain.ts';
import type { Halt } from './terrain.ts';

const BEHIND = 3;
const AHEAD = 6;
const SLOTS = BEHIND + AHEAD + 1;
const SHADOW_REACH = 25;
const BEND = 0.0009;
/** El sol queda de lado y algo por delante, para que la luz dibuje el relieve. */
const SUN_SIDE = 1.25;
/** Cada cuántos metros se recoloca el origen para no perder precisión. */
const REBASE = 360;

export interface Frame {
  dt: number;
  place: Place;
  paused: boolean;
  /** Segundos desde la llegada, o null si la ruta sigue. */
  arrived: number | null;
}

interface StampLayer {
  rule: Scatter;
  stamps: Stamps;
}

interface HaltView {
  halt: Halt;
  group: THREE.Group;
  /** Posición absoluta, sin el origen flotante. */
  at: THREE.Vector3;
  turn: number;
  animate: (time: number) => void;
}

/** Encuadres mientras se camina: ángulo desde la espalda, altura y distancia. */
const SHOTS: readonly (readonly [angle: number, pitch: number, dist: number])[] = [
  [0.32, 0.055, 11],
  [1.15, 0.05, 14],
  [0.8, 0.07, 7],
  [0.55, 0.17, 23],
  [2.55, 0.035, 8.5],
];
const SHOT_SECONDS = 55;
/** En los respiros se alterna la vista de cerca con la del paisaje. */
const REST_NEAR = 20;
const REST_FAR = 26;

let hazeMap: THREE.CanvasTexture | undefined;
/** Mancha redonda y difusa para el humo. */
function haze(): THREE.CanvasTexture {
  if (hazeMap) return hazeMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const c = canvas.getContext('2d')!;
  const fade = c.createRadialGradient(32, 32, 0, 32, 32, 32);
  for (const [at, alpha] of [[0, 1], [0.35, 0.62], [0.7, 0.16], [1, 0]] as const) fade.addColorStop(at, `rgb(255 255 255 / ${alpha})`);
  c.fillStyle = fade;
  c.fillRect(0, 0, 64, 64);
  return (hazeMap = new THREE.CanvasTexture(canvas));
}

export class TrailScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.25, 900);
  readonly mood = new Mood();
  readonly route: Route;
  private readonly trail: Trail;
  private readonly sky: Sky;
  private readonly far: FarLand;
  private readonly birds: Birds | null;
  private readonly drift: THREE.Points | null;
  private readonly sun = new THREE.DirectionalLight();
  private readonly ambient = new THREE.HemisphereLight();
  private readonly fog: THREE.Fog;
  private readonly ground;
  private readonly chunks: { chunk: GroundChunk; index: number; at: THREE.Vector3 }[] = [];
  private readonly layers: StampLayer[] = [];
  private readonly halts: HaltView[];
  private readonly board: THREE.Group;
  private readonly boardAt = new THREE.Vector3();
  private readonly sea: THREE.Mesh | null = null;
  private readonly waterOffset = { value: new THREE.Vector2() };
  private readonly waters: THREE.ShaderMaterial[] = [];
  private readonly hiker: Hiker;
  private readonly dog: Dog;
  private readonly origin = new THREE.Vector3();
  private readonly pixelScale = { value: 800 };

  /** Posición absoluta del senderista y de la perra. */
  private readonly feet = new THREE.Vector3();
  private readonly trace = new THREE.Vector3();
  private readonly dogAt = new THREE.Vector3();
  private dogYaw = Math.PI;
  private yaw = Math.PI;
  private fresh = true;
  private portrait = false;
  /** Reloj de los encuadres: el de la pared, no el de la ruta. */
  private shotClock = 0;
  /** Segundos que lleva sentado. */
  private seated = 0;

  private readonly cam = { yaw: 0, pitch: 0.25, dist: 9, lift: 1.05, x: 0, z: 0 };
  private readonly orbit = { yaw: 0, pitch: 0, zoom: 1, idle: 99, vx: 0 };

  constructor(route: Route, title: string, detail: string, look: Look) {
    this.route = route;
    this.hiker = new Hiker(look);
    this.dog = new Dog(look);
    const biome = BIOMES[route.id];
    this.trail = new Trail(route, biome);
    this.fog = new THREE.Fog('#ffffff', 22, 150);
    this.scene.fog = this.fog;
    this.sky = new Sky(biome.camSide * SUN_SIDE);
    this.far = new FarLand(biome.far, route.id.length * 13 + 3, biome.camSide);
    this.birds = biome.birds ? new Birds(biome.birds) : null;
    this.drift = drift(biome, this.pixelScale);
    this.ground = groundMaterial(biome);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    this.sun.shadow.camera.near = 1;
    this.sun.shadow.camera.far = 90;
    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -SHADOW_REACH;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = SHADOW_REACH;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.bias = -0.0006;
    this.sun.shadow.radius = 2;

    this.scene.add(this.sky.group, this.far.mesh, this.sun, this.sun.target, this.ambient);
    if (this.birds) this.scene.add(this.birds.mesh);
    if (this.drift) this.scene.add(this.drift);

    for (let i = 0; i < SLOTS; i++) {
      const chunk = new GroundChunk(this.ground.material);
      this.chunks.push({ chunk, index: Number.NaN, at: new THREE.Vector3() });
      this.scene.add(chunk.mesh);
    }
    for (const rule of biome.scatter) {
      const stamps = new Stamps(propGeometry(rule.prop, route.blaze), rule.count * SLOTS, {
        sway: SWAY[rule.prop] ?? 0,
        tinted: true,
        tintFrom: TINT_FROM[rule.prop] ?? 0,
        shadow: !TURF.has(rule.prop) && rule.prop !== 'flor',
        side: TURF.has(rule.prop) ? THREE.DoubleSide : THREE.FrontSide,
      });
      this.layers.push({ rule, stamps });
      this.scene.add(stamps.mesh);
    }

    this.halts = this.trail.halts.map((halt) => this.buildHalt(halt));

    const sign = signboard(title, detail, BLAZE_COLOR[route.blaze]);
    this.board = new THREE.Group();
    this.board.add(drawn(sign.body), sign.face);
    const s0 = 7;
    this.trail.point(s0, -biome.camSide * 2.9, this.boardAt);
    this.board.rotation.y = this.trail.heading(s0) + Math.PI + biome.camSide * 0.45;
    this.scene.add(this.board);

    if (biome.sea) {
      const material = this.water(biome.sea.color, biome.sea.light);
      const geo = new THREE.PlaneGeometry(420, 420, 64, 64).rotateX(-Math.PI / 2);
      this.sea = new THREE.Mesh(geo, material);
      this.sea.frustumCulled = false;
      this.scene.add(this.sea);
    }

    this.scene.add(this.hiker.root, this.dog.root);
  }

  wear(look: Look): void {
    this.hiker.wear(look);
    this.dog.wear(look);
  }

  private water(color: string, light: string): THREE.ShaderMaterial {
    const material = waterMaterial(color, light, this.fog, this.waterOffset);
    this.waters.push(material);
    return material;
  }

  private buildHalt(halt: Halt): HaltView {
    const { mark } = halt;
    const group = new THREE.Group();
    group.add(drawn(mark.body));
    const turn = halt.side > 0 ? 0 : Math.PI;
    group.rotation.y = turn;
    const at = new THREE.Vector3(this.trail.cx(halt.s), this.trail.level(halt.s), -halt.s);
    const moves: ((time: number) => void)[] = [];

    if (mark.fire) {
      const flames = (['#ff6b2c', '#ffa62b', '#ffe36e'] as const).map((color, i) => {
        // Las capas de fuera se ven solo por dentro, para que asome la llama clara.
        const flame = new THREE.Mesh(flameGeometry(0.36 - i * 0.09, 1.1 - i * 0.27), flat(color, i < 2 ? THREE.BackSide : THREE.FrontSide));
        flame.position.set(...mark.fire!);
        group.add(flame);
        return flame;
      });
      moves.push((t) => flames.forEach((f, i) => {
        f.scale.set(1 + Math.sin(t * 9 + i) * 0.1, 0.95 + Math.sin(t * 13 + i * 2) * 0.16 + Math.sin(t * 7.3) * 0.08, 1);
        f.rotation.y = t * (1.4 + i);
        f.rotation.z = Math.sin(t * 5 + i) * 0.08;
      }));
    }
    const smokeAt = mark.smoke ?? (mark.fire ? [mark.fire[0], mark.fire[1] + 1.3, mark.fire[2]] : null);
    if (smokeAt) {
      const size = mark.smoke ? 1.5 : 0.8;
      const puffs = Array.from({ length: 11 }, () => {
        const puff = new THREE.Sprite(new THREE.SpriteMaterial({ map: haze(), color: '#e9e6dd', depthWrite: false, transparent: true }));
        group.add(puff);
        return puff;
      });
      moves.push((t) => puffs.forEach((puff, i) => {
        const life = (t * 0.09 + i / puffs.length) % 1;
        puff.position.set(smokeAt[0] + Math.sin(life * 4 - t * 0.3) * 0.5 * life, smokeAt[1] + life * 3.6, smokeAt[2] + life * life * 1.6);
        puff.scale.setScalar(size * (0.3 + life));
        puff.material.opacity = Math.min(1, life * 8) * (1 - life) ** 1.4 * 0.5;
      }));
    }
    if (mark.flag) {
      const { at: pole, color, size } = mark.flag;
      const geo = new THREE.PlaneGeometry(1.5 * size, 0.85 * size, 12, 1).translate(0.75 * size, 0, 0);
      const flag = new THREE.Mesh(geo, flat(color, THREE.DoubleSide));
      flag.position.set(pole[0], pole[1] - 0.45 * size, pole[2]);
      group.add(flag);
      const p = geo.attributes.position as THREE.BufferAttribute;
      moves.push((t) => {
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i);
          p.setZ(i, Math.sin(x * 3.4 - t * 6.5) * 0.13 * Math.min(1, x));
        }
        p.needsUpdate = true;
      });
    }
    if (mark.pool) {
      const { water } = this.trail.biome;
      const disc = new THREE.Mesh(new THREE.RingGeometry(0.01, mark.pool.r, 48, 9).rotateX(-Math.PI / 2), this.water(water.color, water.light));
      disc.position.set(mark.pool.x, mark.pool.y, mark.pool.z);
      group.add(disc);
    }
    this.scene.add(group);
    return { halt, group, at, turn, animate: (time) => moves.forEach((move) => move(time)) };
  }

  /* ---------------------------------------------------------------- */
  /* Trozos de camino                                                  */
  /* ---------------------------------------------------------------- */

  private refreshChunks(s: number, budget: number): void {
    const center = Math.floor(s / CHUNK);
    for (let index = center - BEHIND; index <= center + AHEAD && budget > 0; index++) {
      const slot = ((index % SLOTS) + SLOTS) % SLOTS;
      const entry = this.chunks[slot]!;
      if (entry.index === index) continue;
      entry.index = index;
      entry.chunk.fill(this.trail, index, entry.at);
      entry.chunk.mesh.position.copy(entry.at).sub(this.origin);
      this.plant(index, slot);
      budget--;
    }
  }

  /** Siembra árboles, piedras y flores en un trozo, siempre igual para el mismo sitio. */
  private plant(index: number, slot: number): void {
    const { trail } = this;
    const { biome } = trail;
    const progress = clamp((index * CHUNK) / trail.length, 0, 1);
    this.layers.forEach(({ rule, stamps }, layer) => {
      const random = rng(index * 7919 + layer * 104729 + 11);
      const first = slot * rule.count;
      const keep = rule.density ? lerp(rule.density[0], rule.density[1], progress) : 1;
      const colors = stamps.mesh.instanceColor!;
      for (let i = 0; i < rule.count; i++) {
        const s = (index + random()) * CHUNK;
        const sign = random() < 0.5 ? -1 : 1;
        const side = rule.side ?? sign;
        const near = rule.tall && side === biome.camSide ? Math.max(rule.from, 13) : rule.from;
        const u = side * (near + (Math.max(rule.to, near) - near) * random() ** 1.6);
        // Lo grande, lejos del camino: cerca taparía la vista.
        const size = lerp(rule.size[0], rule.size[1], random()) * (rule.tall ? 1 : lerp(0.55, 1, smooth(3, 10, Math.abs(u))));
        const spin = random() * TAU;
        const shade = 0.93 + random() * 0.12;
        const tint = rule.tints ? rule.tints[Math.floor(random() * rule.tints.length)]! : '#ffffff';
        const kept = random() < keep;
        const k = first + i;
        color.set(tint).multiplyScalar(shade).toArray(colors.array, k * 3);
        if (!kept || !this.fits(s, u, rule)) {
          stamps.mesh.setMatrixAt(k, NOTHING);
          continue;
        }
        trail.point(s, u, position).sub(this.origin);
        const upright = rule.prop === 'poste';
        rotation.setFromEuler(euler.set(0, upright ? trail.heading(s) : spin, 0));
        position.y -= rule.tall ? 0.12 : 0.03;
        stamps.mesh.setMatrixAt(k, matrix.compose(position, rotation, scale.setScalar(size)));
      }
      for (const [attribute, width] of [[stamps.mesh.instanceMatrix, 16], [colors, 3]] as const) {
        attribute.addUpdateRange(first * width, rule.count * width);
        attribute.needsUpdate = true;
      }
    });
  }

  private fits(s: number, u: number, rule: Scatter): boolean {
    const { trail } = this;
    const halt = trail.nearest(s);
    const ds = Math.abs(s - halt.s);
    const x = u * halt.side;
    if (halt.mark.basin && Math.hypot(x - halt.mark.basin.x, ds) < halt.mark.basin.r + (rule.tall ? 3 : 1)) return false;
    if (x > 0 && ds < (rule.tall ? 13 : 8.5) && x < (rule.tall ? 17 : 12.5)) return TURF.has(rule.prop) && x > 2 && ds > 3;
    if (halt.scenic && rule.tall && x > 0 && ds < 34 && x < 42) return false;
    if (ds < 14 && halt.mark.view.dist > 10 && Math.abs(u) < 15 && !TURF.has(rule.prop)) return false;
    if (rule.tall && x < 0 && ds < 10 && x > -16) return false;
    // El panel de la salida.
    if (s > 3 && s < 11 && u * -trail.biome.camSide > 1.4 && Math.abs(u) < 5) return false;
    const drop = Math.abs(trail.relief(s, u + 0.7) - trail.relief(s, u - 0.7)) / 1.4;
    if (drop > 0.85) return false;
    return !trail.biome.sea || trail.height(s, u) > trail.biome.sea.level + 1;
  }

  private rebase(): void {
    if (Math.abs(this.feet.z - this.origin.z) < REBASE && !this.fresh) return;
    const next = shift.set(Math.round(this.feet.x), Math.round(this.feet.y), Math.round(this.feet.z));
    const dx = this.origin.x - next.x;
    const dy = this.origin.y - next.y;
    const dz = this.origin.z - next.z;
    this.origin.copy(next);
    for (const { stamps } of this.layers) {
      const { array } = stamps.mesh.instanceMatrix;
      for (let i = 0; i < array.length; i += 16) {
        array[i + 12]! += dx;
        array[i + 13]! += dy;
        array[i + 14]! += dz;
      }
      stamps.mesh.instanceMatrix.clearUpdateRanges();
      stamps.mesh.instanceMatrix.needsUpdate = true;
    }
    for (const { chunk, at } of this.chunks) chunk.mesh.position.copy(at).sub(this.origin);
    for (const view of this.halts) view.group.position.copy(view.at).sub(this.origin);
    this.board.position.copy(this.boardAt).sub(this.origin);
    this.waterOffset.value.set(this.origin.x, this.origin.z % 480);
  }

  /* ---------------------------------------------------------------- */
  /* Fotograma a fotograma                                             */
  /* ---------------------------------------------------------------- */

  resize(width: number, height: number, inset: number, pixelRatio: number): void {
    const aspect = width / height;
    this.portrait = aspect < 0.8;
    this.camera.aspect = aspect;
    this.camera.fov = this.portrait ? 38 : 27;
    // El panel inferior tapa parte de la escena: se sube el centro para compensar.
    this.camera.setViewOffset(width, height, 0, inset / 2, width, height);
    this.camera.updateProjectionMatrix();
    this.pixelScale.value = (height * pixelRatio) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
  }

  drag(dx: number, dy: number): void {
    this.orbit.yaw -= dx * 0.0065;
    this.orbit.vx = -dx * 0.0065;
    this.orbit.pitch = clamp(this.orbit.pitch + dy * 0.004, -0.3, 0.75);
    this.orbit.idle = 0;
  }

  nextShot(): void {
    this.shotClock = (Math.floor(this.shotClock / SHOT_SECONDS) + 1) * SHOT_SECONDS;
    const at = this.seated % (REST_NEAR + REST_FAR);
    this.seated += (at < REST_NEAR ? REST_NEAR : REST_NEAR + REST_FAR) - at;
  }

  zoom(factor: number): void {
    this.orbit.zoom = clamp(this.orbit.zoom * factor, 0.55, 1.7);
    this.orbit.idle = 0;
  }

  update({ dt, place, paused, arrived }: Frame): void {
    const { trail, hiker } = this;
    const time = world.uTime.value;
    const s = (place.walked / 1000) * WALK_SPEED;
    const halt = trail.halts[place.segment.index]!;
    const resting = place.segment.kind === 'rest';
    const before = shift.copy(this.feet);
    let pose: Pose = paused ? 'stand' : 'walk';
    let face: number;
    let grade = 0;

    // 1. Dónde está el senderista.
    if (resting || arrived !== null) {
      const { mark } = halt;
      const view = this.halts[place.segment.index]!;
      const spot = arrived !== null ? { x: 2.3, z: 0.7, yaw: -Math.PI / 2 + mark.view.yaw } : mark.seat;
      const via = arrived === null ? mark.via : undefined;
      const legs = via ? [[0, 0], [via.x, via.z], [spot.x, spot.z]] : [[0, 0], [spot.x, spot.z]];
      const lengthOf = (i: number) => Math.hypot(legs[i + 1]![0]! - legs[i]![0]!, legs[i + 1]![1]! - legs[i]![1]!);
      const total = legs.slice(1).reduce((sum, _, i) => sum + lengthOf(i), 0);
      const going = arrived ?? place.into / 1000;
      const back = arrived !== null ? Infinity : place.left / 1000;
      const walkOut = total / WALK_SPEED;
      const leaving = back < walkOut + 0.6;
      let reach = clamp((leaving ? back : going) / walkOut, 0, 1) * total;
      const seated = reach >= total;
      let i = 0;
      while (i < legs.length - 2 && reach > lengthOf(i)) reach -= lengthOf(i++);
      const f = clamp(reach / lengthOf(i), 0, 1);
      const x = lerp(legs[i]![0]!, legs[i + 1]![0]!, f);
      const z = lerp(legs[i]![1]!, legs[i + 1]![1]!, f);
      local(view, x, z, this.feet);
      const along = Math.atan2(legs[i + 1]![0]! - legs[i]![0]!, legs[i + 1]![1]! - legs[i]![1]!) + view.turn;
      face = seated ? spot.yaw + view.turn : leaving ? along + Math.PI : along;
      pose = !seated ? 'walk' : arrived !== null ? 'cheer' : leaving ? 'stand' : 'sit';
      hiker.seatHeight = mark.seat.height;
      hiker.carry(!seated || arrived !== null, {
        parent: this.scene,
        position: local(view, mark.pack.x, mark.pack.z, position).sub(this.origin).setY(view.at.y - this.origin.y + (mark.pack.y ?? 0)),
        yaw: mark.pack.yaw + view.turn,
      });
    } else {
      trail.point(s, 0.16 * Math.sin(s / 9), this.feet);
      face = trail.heading(s);
      grade = (trail.level(s + 0.4) - trail.level(s - 0.4)) / 0.8;
      hiker.carry(true);
    }

    const jump = Math.hypot(this.feet.x - before.x, this.feet.z - before.z);
    if (jump > 12) this.fresh = true;
    if (this.fresh) {
      this.yaw = face;
      hiker.snap(pose);
    }
    this.rebase();
    this.refreshChunks(s, this.fresh ? SLOTS : 1);
    this.yaw = dampAngle(this.yaw, face, 6, dt);
    hiker.root.position.copy(this.feet).sub(this.origin);
    hiker.root.rotation.y = this.yaw;
    hiker.update(dt, pose, this.fresh ? 0 : Math.min(jump, dt * 2.4), grade);

    // 2. La perra va a su aire, pero cerca.
    this.updateDog(dt, s, time, pose, resting || arrived !== null ? this.halts[place.segment.index]! : null, arrived !== null);

    // 3. Paradas a la vista.
    for (const view of this.halts) {
      view.group.visible = Math.abs(view.halt.s - s) < 125;
      if (view.group.visible) view.animate(time);
    }
    this.board.visible = s < 110;

    // 4. Luz del momento de la ruta.
    const progress = clamp(place.walked / 1000 / (trail.length / WALK_SPEED), 0, 1);
    this.mood.set(trail.biome.lights, progress);
    this.light(progress);

    // 5. Cámara y decorado.
    const resthalt = resting || arrived !== null ? this.halts[place.segment.index]! : null;
    this.shotClock += dt;
    this.seated = pose === 'sit' ? this.seated + dt : 0;
    this.frameCamera(dt, this.shotClock, face, resthalt?.halt.mark ?? null, resthalt, pose === 'cheer');
    world.uFocus.value.copy(hiker.root.position);
    world.uBend.value = trail.biome.bend ?? BEND;
    this.mood.ink();
    world.uMistTop.value = -1e4;
    world.uEye.value.copy(this.camera.position);
    world.uClear.value = 1;
    this.sky.update(this.mood, this.camera);
    this.far.update(this.mood, this.camera, this.sky.sunDirection, s * 0.00006);
    this.birds?.update(time, hiker.root.position);
    if (this.sea) this.sea.position.set(hiker.root.position.x + 60, trail.biome.sea!.level - this.origin.y, hiker.root.position.z);
    this.fresh = false;
  }

  private updateDog(dt: number, s: number, time: number, pose: Pose, view: HaltView | null, happy: boolean): void {
    const { trail, dog } = this;
    dog.root.visible = dog.present;
    if (!dog.present) return;
    const target = position;
    let rest: number | null = null;
    if (view && pose !== 'walk') {
      const spot = view.halt.mark.dog;
      local(view, happy ? 2.5 : spot.x, happy ? -1 : spot.z, target);
      target.y = view.at.y + (happy ? 0 : (spot.y ?? 0));
      rest = (happy ? -Math.PI / 2 : spot.yaw) + view.turn;
    } else if (view) {
      target.copy(this.feet);
      target.x += Math.sin(this.yaw + 1.2) * 1.1;
      target.z += Math.cos(this.yaw + 1.2) * 1.1;
    } else if (pose === 'stand') {
      trail.point(s + 0.9, trail.biome.camSide * 0.75, target);
      rest = trail.heading(s) + trail.biome.camSide * 2.2;
    } else {
      trail.point(s + 2.5 + Math.sin(time * 0.17) * 1.2, 0.9 * Math.sin(time * 0.07 + 1), target);
    }
    if (this.fresh || this.dogAt.distanceTo(target) > 14) this.dogAt.copy(target);
    const dx = target.x - this.dogAt.x;
    const dz = target.z - this.dogAt.z;
    const away = Math.hypot(dx, dz);
    const step = Math.min(away, clamp(away * 2.4, 0, 4.6) * dt);
    if (away > 0.02) {
      this.dogAt.x += (dx / away) * step;
      this.dogAt.z += (dz / away) * step;
    }
    this.dogAt.y = damp(this.dogAt.y, target.y, 12, dt);
    const speed = dt > 0 ? step / dt : 0;
    const aim = speed > 0.25 ? Math.atan2(dx, dz) : (rest ?? this.dogYaw);
    this.dogYaw = this.fresh ? (rest ?? this.yaw) : dampAngle(this.dogYaw, aim, 7, dt);
    dog.root.position.copy(this.dogAt).sub(this.origin);
    dog.root.rotation.y = this.dogYaw;
    dog.update(dt, step, rest !== null && !happy, happy);
  }

  private light(progress: number): void {
    const { mood, ground } = this;
    this.fog.color.copy(mood.skyLow);
    this.sun.color.copy(mood.sun);
    this.sun.intensity = mood.sunPower;
    this.ambient.color.copy(mood.shade);
    this.ambient.groundColor.copy(mood.shade).lerp(color.set(this.trail.biome.patch[0]), 0.35).multiplyScalar(0.92);
    this.ambient.intensity = mood.shadePower;
    tone(this.trail.biome.patch, progress, ground.uniforms.uPatch.value);
    for (const water of this.waters) water.uniforms.uSunlit!.value = lerp(1, 0.45, mood.stars);

    // La sombra avanza de texel en texel para que los bordes no tiemblen.
    const texel = (SHADOW_REACH * 2) / this.sun.shadow.mapSize.x;
    const dir = this.sky.sunDirection;
    const eye = this.hiker.root.position;
    right.set(0, 1, 0).cross(dir).normalize();
    up.copy(dir).cross(right);
    const a = Math.round(right.dot(eye) / texel) * texel - right.dot(eye);
    const b = Math.round(up.dot(eye) / texel) * texel - up.dot(eye);
    this.sun.target.position.copy(eye).addScaledVector(right, a).addScaledVector(up, b);
    this.sun.position.copy(this.sun.target.position).addScaledVector(dir, 45);
  }

  private frameCamera(dt: number, clock: number, face: number, mark: Landmark | null, view: HaltView | null, cheering: boolean): void {
    const { cam, orbit, trail } = this;
    // Metros por segundo: en las pruebas el reloj puede correr mucho.
    const pace = dt > 0 ? Math.hypot(this.feet.x - this.trace.x, this.feet.z - this.trace.z) / dt : 0;
    this.trace.copy(this.feet);
    const side = trail.biome.camSide;
    let yaw: number;
    let pitch: number;
    let dist: number;
    // Se mira por encima del senderista: queda abajo, pequeño, con el paisaje delante.
    let lift = 0;
    let tx = this.feet.x;
    let tz = this.feet.z;
    if (mark && view) {
      const { seat } = mark;
      yaw = -Math.PI / 2 + mark.view.yaw + view.turn + Math.sin(clock * 0.06) * 0.22;
      pitch = mark.view.pitch * 0.62;
      dist = 5 + mark.view.dist * 1.35;
      const focus = local(view, seat.x * 0.75 + 1.4, seat.z * 0.6, position);
      tx = focus.x;
      tz = focus.z;
      lift = (mark.view.lift ?? 0.9 + mark.view.dist * 0.09) + dist * (this.portrait ? 0.08 : 0.05);
      if (this.seated > 0 && this.seated % (REST_NEAR + REST_FAR) < REST_NEAR) {
        // De cerca y de cara: se ve el sorbo, el bocado y al perro.
        const drift = Math.sin(clock * 0.1) * 0.16;
        yaw = seat.yaw + view.turn + (mark.dog.x > seat.x === Math.cos(seat.yaw) > 0 ? 0.55 : -0.55) + drift;
        pitch = 0.09;
        dist = 6.1;
        tx = this.feet.x;
        tz = this.feet.z;
        lift = mark.seat.height + 0.38;
      }
      if (cheering && dist < 18) {
        dist *= 0.86;
        tx = lerp(tx, this.feet.x, 0.6);
        tz = lerp(tz, this.feet.z, 0.6);
      }
    } else {
      // Cada encuadre dura un rato y pasa al siguiente con calma.
      const turn = clock / SHOT_SECONDS;
      const i = Math.floor(turn);
      const f = smooth(0.8, 1, turn - i);
      const a = SHOTS[i % SHOTS.length]!;
      const b = SHOTS[(i + 1) % SHOTS.length]!;
      yaw = face + Math.PI + side * (lerp(a[0], b[0], f) + Math.sin(clock * 0.09) * 0.08);
      pitch = lerp(a[1], b[1], f) + (trail.biome.overlook ?? 0);
      dist = lerp(a[2], b[2], f);
      lift = 1 + dist * (this.portrait ? 0.13 : 0.085);
    }
    if (this.portrait) dist *= mark ? 1.12 : 1.3;

    // La persona puede girar la cámara; al rato vuelve sola a su sitio.
    orbit.idle += dt;
    if (orbit.idle > 0.05) {
      orbit.yaw += orbit.vx;
      orbit.vx *= Math.exp(-5 * dt);
    }
    if (orbit.idle > 7) {
      orbit.yaw = damp(angleDelta(0, orbit.yaw), 0, 0.8, dt);
      orbit.pitch = damp(orbit.pitch, 0, 0.8, dt);
      orbit.zoom = damp(orbit.zoom, 1, 0.8, dt);
    }

    if (this.fresh) Object.assign(cam, { yaw, pitch, dist, lift, x: tx, z: tz });
    const rate = mark ? 1.5 : 2.2;
    cam.yaw = dampAngle(cam.yaw, yaw, rate, dt);
    cam.pitch = damp(cam.pitch, pitch, rate, dt);
    cam.dist = damp(cam.dist, dist, rate, dt);
    cam.lift = damp(cam.lift, lift, rate, dt);
    // Al caminar sigue al senderista sin retraso; al parar se desliza hasta la escena.
    const grip = mark ? 1.7 : Math.max(9, pace * 3);
    cam.x = damp(cam.x, tx, grip, dt);
    cam.z = damp(cam.z, tz, grip, dt);

    const y = this.feet.y - this.origin.y + cam.lift;
    const Y = cam.yaw + orbit.yaw;
    const P = clamp(cam.pitch + orbit.pitch, -0.05, 1.25);
    const d = cam.dist * orbit.zoom;
    const { camera } = this;
    camera.position.set(
      cam.x - this.origin.x + Math.sin(Y) * Math.cos(P) * d,
      y + Math.sin(P) * d,
      cam.z - this.origin.z + Math.cos(Y) * Math.cos(P) * d,
    );
    const camS = -(camera.position.z + this.origin.z);
    const camU = camera.position.x + this.origin.x - trail.cx(camS);
    camera.position.y = Math.max(camera.position.y, trail.height(camS, camU) - this.origin.y + 0.75);
    camera.lookAt(cam.x - this.origin.x, y, cam.z - this.origin.z);
  }

  dispose(): void {
    for (const { chunk } of this.chunks) chunk.dispose();
    for (const { stamps } of this.layers) {
      stamps.mesh.dispose();
    }
    this.ground.material.dispose();
    this.far.dispose();
    this.waters.forEach((w) => w.dispose());
    this.sun.shadow.map?.dispose();
    this.sea?.geometry.dispose();
    this.hiker.dispose();
    this.dog.dispose();
    this.drift?.geometry.dispose();
  }
}

const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0);
const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const scale = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const euler = new THREE.Euler();
const color = new THREE.Color();
const shift = new THREE.Vector3();
const right = new THREE.Vector3();
const up = new THREE.Vector3();

/** Gota con la punta hacia arriba. */
function flameGeometry(radius: number, height: number): THREE.BufferGeometry {
  const profile = [[0, 0], [0.72, 0.06], [1, 0.24], [0.86, 0.45], [0.5, 0.68], [0.2, 0.87], [0, 1]];
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r! * radius, y! * height)), 9);
}

/** Del espacio de una parada a coordenadas absolutas, a ras de su suelo. */
function local(view: HaltView, x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const k = view.turn === 0 ? 1 : -1;
  return out.set(view.at.x + x * k, view.at.y, view.at.z + z * k);
}
