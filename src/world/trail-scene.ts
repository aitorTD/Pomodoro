/** La ruta en marcha: un camino que se construye por delante y se recicla por detrás. */
import * as THREE from 'three';
import type { Look } from '../../shared/look.ts';
import type { Route } from '../../shared/routes.ts';
import { WALK_SPEED } from '../../shared/timeline.ts';
import type { Place } from '../../shared/timeline.ts';
import { drift, FarLand, Mood, Sky } from './backdrop.ts';
import { BIOMES } from './biomes.ts';
import type { Scatter } from './biomes.ts';
import { Companion } from './companion.ts';
import { Dog } from './dog.ts';
import { Beam, Fabric, Fire, smoke, spout, trough } from './effects.ts';
import { Birds, Butterflies, Ducks, Flock } from './fauna.ts';
import { HAUL, Hiker, seatBack } from './hiker.ts';
import type { Pose } from './hiker.ts';
import { signboard } from './landmarks.ts';
import type { Landmark } from './landmarks.ts';
import { angleDelta, clamp, damp, dampAngle, lerp, rng, smooth, TAU } from './math.ts';
import { BLAZE_COLOR, propGeometry, stampOptions, TURF } from './props.ts';
import { drawn, Stamps, world } from './toon.ts';
import { CHUNK, GroundChunk, groundMaterial, tone, Trail, waterMaterial } from './terrain.ts';
import type { Halt } from './terrain.ts';

const BEHIND = 3;
const AHEAD = 6;
const SLOTS = BEHIND + AHEAD + 1;
const SHADOW_REACH = 25;
const BEND = 0.0009;
/** El sol queda de lado y algo por delante, para que la luz dibuje el relieve. */
const SUN_SIDE = 1.25;
/** Lo que tarda en sentarse o levantarse antes de seguir. */
const RISE = 1.2;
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

export class TrailScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(42, 1, 0.25, 900);
  readonly mood = new Mood();
  readonly route: Route;
  private readonly trail: Trail;
  private readonly sky: Sky;
  private readonly far: FarLand;
  private readonly birds: Birds | null;
  private readonly flock: Flock | null;
  private readonly butterflies: Butterflies | null;
  private readonly ducks: Ducks[] = [];
  private readonly drift: THREE.Points | null;
  private readonly sun = new THREE.DirectionalLight();
  private readonly ambient = new THREE.HemisphereLight();
  /** Luz de la hoguera, en las rutas que tienen una. */
  private readonly hearth: THREE.PointLight | null = null;
  private nearest: Halt | null = null;
  /** De 0, pleno sol, a 1, noche. */
  private dark = 0;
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
  private readonly pal: Companion;
  private readonly crown = new THREE.Vector3();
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
    this.pal = new Companion(this.dog);
    const biome = BIOMES[route.id];
    this.trail = new Trail(route, biome);
    this.fog = new THREE.Fog('#ffffff', 22, 150);
    this.scene.fog = this.fog;
    this.sky = new Sky(biome.camSide * SUN_SIDE);
    this.far = new FarLand(biome.far, route.id.length * 13 + 3, biome.camSide);
    this.birds = biome.birds ? new Birds(...biome.birds) : null;
    this.flock = biome.sheep ? new Flock(this.trail, biome.sheep) : null;
    this.butterflies = biome.butterflies ? new Butterflies(this.trail, biome.butterflies) : null;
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
    if (this.flock) this.scene.add(this.flock.group);
    if (this.butterflies) this.scene.add(this.butterflies.mesh);
    if (this.drift) this.scene.add(this.drift);

    for (let i = 0; i < SLOTS; i++) {
      const chunk = new GroundChunk(this.ground.material);
      this.chunks.push({ chunk, index: Number.NaN, at: new THREE.Vector3() });
      this.scene.add(chunk.mesh);
    }
    for (const rule of biome.scatter) {
      const stamps = new Stamps(propGeometry(rule.prop, route.blaze), rule.count * SLOTS, stampOptions(rule.prop));
      this.layers.push({ rule, stamps });
      this.scene.add(stamps.mesh);
    }

    if (this.trail.halts.some(({ mark }) => mark.fire)) {
      this.hearth = new THREE.PointLight('#ff9d52', 0, 11, 1.5);
      this.scene.add(this.hearth);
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

  private water(color: string, light: string, options = {}): THREE.ShaderMaterial {
    const material = waterMaterial(color, light, this.fog, this.waterOffset, options);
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
      const fire = new Fire(mark.fire);
      const base = local({ at, turn }, mark.fire[0], mark.fire[2], new THREE.Vector3());
      group.add(fire.group);
      moves.push((time) => {
        const flicker = fire.update(time, this.dark);
        if (!this.hearth || this.nearest !== halt) return;
        this.hearth.position.copy(base).sub(this.origin).setY(base.y - this.origin.y + 0.75);
        this.hearth.intensity = flicker * lerp(1.2, 9, this.dark);
      });
    }
    if (mark.smoke) group.add(smoke(mark.smoke, 1.05));
    else if (mark.fire) group.add(smoke([mark.fire[0], mark.fire[1] + 1.15, mark.fire[2]], 0.62, 0.6));
    if (mark.flag) {
      const { at: pole, color, size } = mark.flag;
      const flag = new Fabric({ w: 1.5 * size, h: 0.9 * size, color, band: '#fff6e2' });
      flag.mesh.position.set(pole[0] + 0.04, pole[1] - 0.5 * size, pole[2]);
      group.add(flag.mesh);
      moves.push((time) => flag.update(time));
    }
    for (const { at: pin, yaw, ...cloth } of mark.cloths ?? []) {
      const sheet = new Fabric({ ...cloth, hung: true, band: '#fff6e2' });
      sheet.mesh.position.set(...pin);
      sheet.mesh.rotation.y = yaw;
      group.add(sheet.mesh);
      moves.push((time) => sheet.update(time + pin[2]));
    }
    if (mark.spout) group.add(spout(mark.spout.from, mark.spout.to));
    if (mark.basinWater) {
      const { x, z, w, d, y } = mark.basinWater;
      const water = trough(w, d, mark.spout ? [mark.spout.to[0] - x, mark.spout.to[2] - z] : undefined);
      water.position.set(x, y, z);
      group.add(water);
    }
    if (mark.beam) {
      const beam = new Beam(mark.beam);
      group.add(beam.group);
      moves.push((time) => beam.update(time, this.dark, this.camera.position));
    }
    if (mark.pool) {
      const { water } = this.trail.biome;
      const disc = new THREE.Mesh(new THREE.RingGeometry(0.01, mark.pool.r, 48, 9).rotateX(-Math.PI / 2), this.water(water.color, water.light, { rim: mark.pool.r, calm: 1 }));
      disc.position.set(mark.pool.x, mark.pool.y, mark.pool.z);
      const ducks = new Ducks(new THREE.Vector3(mark.pool.x - mark.pool.r * 0.36, mark.pool.y, mark.pool.z - 1.5));
      this.ducks.push(ducks);
      group.add(disc, ducks.group);
      moves.push((time) => ducks.update(time));
    }
    if (mark.boat) {
      const boat = drawn(mark.boat.geo);
      const [x, y, z] = mark.boat.at;
      group.add(boat);
      moves.push((time) => {
        boat.position.set(x + Math.sin(time * 0.31) * 0.05, y + Math.sin(time * 1.1) * 0.022, z + Math.sin(time * 0.23) * 0.08);
        boat.rotation.set(Math.sin(time * 0.9) * 0.018, mark.boat!.yaw + Math.sin(time * 0.27) * 0.07, Math.sin(time * 1.25) * 0.035);
      });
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
    world.uShift.value.set(this.origin.x, this.origin.z);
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
      // Se llega hasta delante del asiento; de sentarse ya se encarga la cadera.
      const { seat } = mark;
      const gap = seatBack(seat.dangle);
      const spot = arrived !== null
        ? { x: 2.3, z: 0.7, yaw: -Math.PI / 2 + mark.view.yaw }
        : { x: seat.x + Math.sin(seat.yaw) * gap, z: seat.z + Math.cos(seat.yaw) * gap, yaw: seat.yaw };
      const via = arrived === null ? mark.via : undefined;
      const legs = via ? [[0, 0], [via.x, via.z], [spot.x, spot.z]] : [[0, 0], [spot.x, spot.z]];
      const lengthOf = (i: number) => Math.hypot(legs[i + 1]![0]! - legs[i]![0]!, legs[i + 1]![1]! - legs[i]![1]!);
      const total = legs.slice(1).reduce((sum, _, i) => sum + lengthOf(i), 0);
      const going = arrived ?? place.into / 1000;
      const back = arrived !== null ? Infinity : place.left / 1000;
      const walkOut = total / WALK_SPEED;
      // Antes de salir hay que levantarse y ponerse la mochila.
      const packing = RISE + HAUL + 0.15;
      const leaving = back < walkOut + packing;
      const since = going - walkOut;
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
      // Primero la mochila al suelo y después a sentarse.
      pose = !seated ? 'walk' : arrived !== null ? 'cheer' : leaving || since < HAUL + 0.35 ? 'stand' : 'sit';
      this.feet.y = this.floor(this.feet.x, this.feet.z, view);
      hiker.seatHeight = mark.seat.height;
      hiker.dangle = !!mark.seat.dangle;
      hiker.carry(!seated || arrived !== null || (leaving && back < walkOut + HAUL + 0.1), {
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
    const spun = this.yaw;
    this.yaw = dampAngle(this.yaw, face, pose === 'walk' ? 6 : 4, dt);
    // Girarse también son pasos.
    const turned = Math.abs(angleDelta(spun, this.yaw));
    const pivoting = pose === 'stand' && Math.abs(angleDelta(this.yaw, face)) > 0.22 && !paused;
    hiker.root.position.copy(this.feet).sub(this.origin);
    hiker.root.rotation.y = this.yaw;
    hiker.friend = this.dog.present && !this.fresh && this.feet.distanceTo(this.pal.at) < 4.5 ? this.dog.crown(this.crown) : null;
    hiker.update(dt, pivoting ? 'walk' : pose, this.fresh ? 0 : Math.min(Math.max(pose === 'walk' ? jump : 0, turned * 0.22), dt * 2.4), grade);

    // 2. La perra va a su aire, pero cerca.
    this.walkDog(dt, s, pose, resting || arrived !== null ? this.halts[place.segment.index]! : null, arrived !== null);

    // 3. Paradas a la vista.
    this.nearest = trail.nearest(s);
    this.dark = Math.max(this.mood.stars, (1 - smooth(0.22, 0.5, this.mood.sunHeight)) * 0.7);
    if (this.hearth) this.hearth.intensity = 0;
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
    this.birds?.update(dt, time, hiker.root.position, this.camera, this.fog.color);
    this.flock?.update(dt, time, s, this.origin, this.feet);
    // De noche duermen.
    if (this.butterflies) {
      this.butterflies.mesh.visible = this.dark < 0.35;
      this.butterflies.update(time, s, this.origin);
    }
    if (this.sea) this.sea.position.set(hiker.root.position.x + 60, trail.biome.sea!.level - this.origin.y, hiker.root.position.z);
    this.fresh = false;
  }

  /** Altura del suelo, contando con las tablas del embarcadero. */
  private floor(x: number, z: number, view: HaltView | null = null): number {
    const { trail } = this;
    const y = trail.height(-z, x - trail.cx(-z));
    const deck = view?.halt.mark.deck;
    if (!view || !deck) return y;
    const k = view.turn === 0 ? 1 : -1;
    const [lx, lz] = [(x - view.at.x) * k, (z - view.at.z) * k];
    if (Math.abs(lz) > deck.z || lx > deck.x[1] + 0.3) return y;
    return Math.max(y, view.at.y + deck.y * smooth(deck.x[0] - 0.25, deck.x[0] + 0.1, lx));
  }

  private walkDog(dt: number, s: number, pose: Pose, view: HaltView | null, arrived: boolean): void {
    const { dog, pal, hiker } = this;
    dog.root.visible = dog.present;
    if (!dog.present) return;
    const nook = (x: number, z: number, yaw: number) => ({ at: local(view!, x, z, new THREE.Vector3()), yaw: yaw + view!.turn });
    let camp = null;
    if (view) {
      const { seat, dog: bed, pack } = view.halt.mark;
      camp = {
        seat: nook(seat.x, seat.z, seat.yaw), pack: nook(pack.x, pack.z, 0).at, bed: nook(bed.x, bed.z, bed.yaw), party: nook(2.5, -1, -Math.PI / 2),
        beg: (seat.dangle ? [-0.56, -0.1] : [-0.5, 0.56]) as [number, number],
      };
    }
    pal.update(dt, {
      trail: this.trail, s, pose, feet: this.feet, yaw: this.yaw, camp, seated: this.seated, arrived,
      snack: hiker.snacking, fresh: this.fresh, floor: (x, z) => this.floor(x, z, view),
    });
    dog.joy = hiker.petting;
    dog.root.position.copy(pal.at).sub(this.origin);
    dog.root.rotation.y = pal.yaw;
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
    const [from, to] = this.trail.biome.snow ?? [0, 0];
    const snow = lerp(from, to, smooth(0.2, 0.7, progress));
    ground.uniforms.uSnow.value = snow;
    world.uCap.value.set(0.93, 0.96, 1, snow);
    world.uCloud.value = (this.trail.biome.clouds ?? 0.26) * (1 - mood.stars);
    for (const { uniforms } of this.waters) {
      uniforms.uSunlit!.value = lerp(1, 0.45, mood.stars);
      uniforms.uSunDir!.value.copy(this.sky.sunDirection);
      uniforms.uSun!.value.copy(mood.sun);
      uniforms.uSky!.value.copy(mood.skyTop);
    }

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
    this.birds?.dispose();
    this.flock?.dispose();
    this.butterflies?.dispose();
    this.ducks.forEach((ducks) => ducks.dispose());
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

/** Del espacio de una parada a coordenadas absolutas, a ras de su suelo. */
function local(view: Pick<HaltView, 'at' | 'turn'>, x: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const k = view.turn === 0 ? 1 : -1;
  return out.set(view.at.x + x * k, view.at.y, view.at.z + z * k);
}
