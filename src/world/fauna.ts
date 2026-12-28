/** Animales del camino: ovejas que pastan, aves que planean, mariposas y una familia de patos. */
import * as THREE from 'three';
import { Clay } from './clay.ts';
import { blend, Sculpt } from './geo.ts';
import { angleDelta, clamp, damp, dampAngle, lerp, noise, rng, smooth, TAU } from './math.ts';
import type { Trail } from './terrain.ts';
import { BEND_PARS, toon, world } from './toon.ts';

/* ------------------------------------------------------------------ */
/* Ovejas                                                               */
/* ------------------------------------------------------------------ */

/** Modelar lana cuesta: cada pieza se hace una sola vez. */
function once(make: () => THREE.BufferGeometry): () => THREE.BufferGeometry {
  let made: THREE.BufferGeometry | undefined;
  return () => (made ??= make());
}

const NAPE = [0, 0.63, 0.34] as const;
const LEGS = [[0.115, 0.4, 0.24], [-0.115, 0.4, 0.24], [0.12, 0.4, -0.24], [-0.12, 0.4, -0.24]] as const;
const WOOL = '#efe5cf';
const FACE = '#54443d';
const curl = (x: number, y: number, z: number, k: number) => k * (noise(x * 21 + z * 9, y * 21 + 3) + noise(z * 19 - y * 6, x * 19 + 7) * 0.8);

const woolBody = once(() => {
  const clay = new Clay<'o'>(0.05);
  clay.limb('o', [0, 0.56, -0.24], [0, 0.57, 0.22], 0.235, 0.225).ball('o', [0, 0.5, 0], [0.235, 0.2, 0.33]).ball('o', [0, 0.66, -0.3], [0.13, 0.12, 0.12])
    .ball('o', NAPE, [0.13, 0.15, 0.13]).limb('o', [0, 0.6, -0.43], [0, 0.42, -0.5], 0.05, 0.032, 0.03);
  clay.rough = (x, y, z) => curl(x, y, z, 0.017);
  const s = new Sculpt(3).of('pelaje');
  s.add(clay.skin(0.041, (p) => blend('#cdbda0', WOOL, smooth(0.3, 0.62, p.y + noise(p.x * 9, p.z * 9) * 0.06))), '#ffffff');
  return s.build({ cells: 30 });
});

/** La cabeza, con el origen en la nuca, para poder bajarla a la hierba. */
const woolHead = once(() => {
  const clay = new Clay<'o'>(0.03);
  clay.limb('o', [0, -0.02, 0], [0, 0.12, 0.13], 0.1, 0.075).limb('o', [0, 0.15, 0.16], [0, 0.065, 0.32], 0.066, 0.04).ball('o', [0, 0.05, 0.335], [0.04, 0.034, 0.03]).ball('o', [0, 0.205, 0.13], [0.07, 0.045, 0.06]);
  clay.rough = (x, y, z) => curl(x, y, z, 0.011) * smooth(0.21, 0.15, z);
  const s = new Sculpt(4).of('pelaje');
  s.add(clay.skin(0.025, (p) => blend(WOOL, FACE, smooth(0.165, 0.2, p.z + (0.2 - p.y) * 0.25))), '#ffffff');
  for (const k of [-1, 1]) {
    s.limb([[k * 0.05, 0.185, 0.15], [k * 0.11, 0.17, 0.14], [k * 0.155, 0.135, 0.15]], [0.022, 0.026, 0.006], FACE, { sides: 6, steps: 3 });
    s.ball(0.0135, '#14141a', { at: [k * 0.052, 0.155, 0.222], stuff: 'liso' }, 8);
    s.ball(0.004, '#ffffff', { at: [k * 0.062, 0.162, 0.23], stuff: 'luz' }, 5);
    s.ball(0.007, '#241c1c', { at: [k * 0.016, 0.055, 0.36], stuff: 'liso' }, 5);
  }
  return s.build({ cells: 26, ground: false });
});

const woolLeg = once(() => {
  const s = new Sculpt(5).of('pelaje');
  s.limb([[0, 0.04, 0], [0, -0.16, 0.012], [0, -0.35, 0]], [0.05, 0.029, 0.026], FACE, { sides: 7, steps: 3 });
  s.tube(0.03, 0.036, 0.05, '#2a2220', { at: [0, -0.375, 0.006], stuff: 'liso' }, 7);
  return s.build({ shade: false });
});

/** Una oveja quieta, de una pieza, para el menú y el vestidor. */
export function sheep(grazing = true): THREE.BufferGeometry {
  const s = new Sculpt(6);
  s.include(woolBody());
  s.include(woolHead(), { at: [NAPE[0], NAPE[1] - (grazing ? 0.1 : 0), NAPE[2] + (grazing ? 0.03 : 0)], rot: [grazing ? 1.3 : 0, grazing ? 0.25 : 0, 0] });
  LEGS.forEach((at, i) => s.include(woolLeg(), { at: [...at], rot: [[0.12, -0.1, -0.08, 0.1][i]!, 0, 0] }));
  return s.build({ shade: false });
}

interface Ewe { x: number; z: number; y: number; yaw: number; aim: number; size: number; neck: number; look: number; step: number; phase: number; mood: 'pasta' | 'mira' | 'anda'; clock: number }
/** Cada cuántos metros de ruta hay un rebaño. */
const PASTURE = 85;

export class Flock {
  readonly group = new THREE.Group();
  private readonly ewes: Ewe[] = [];
  private readonly body: THREE.InstancedMesh;
  private readonly head: THREE.InstancedMesh;
  private readonly leg: THREE.InstancedMesh;
  private readonly trail: Trail;
  private readonly until: number;
  private index = -1;

  /** `until` es la parte de la ruta, de 0 a 1, en la que todavía hay pastos. */
  constructor(trail: Trail, until: number, count = 6) {
    this.trail = trail;
    this.until = until;
    const copies = (geo: THREE.BufferGeometry, n: number) => {
      const mesh = new THREE.InstancedMesh(geo, toon({ rim: 0.3 }), n);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.body = copies(woolBody(), count);
    this.head = copies(woolHead(), count);
    this.leg = copies(woolLeg(), count * 4);
    for (let i = 0; i < count; i++) this.ewes.push({ x: 0, y: 0, z: 0, yaw: 0, aim: 0, size: 1, neck: 1, look: 0, step: 0, phase: 0, mood: 'pasta', clock: 0 });
  }

  /** Reparte el rebaño por el prado que toca. */
  private settle(index: number): void {
    const { trail, ewes } = this;
    this.index = index;
    const random = rng(index * 131 + 17);
    let s = 34 + index * PASTURE + random() * 18;
    const halt = trail.nearest(s);
    if (Math.abs(halt.s - s) < 26) s = halt.s + (s < halt.s ? -30 : 30);
    // Al lado contrario de la cámara: es el que se ve.
    const side = -trail.biome.camSide;
    this.group.visible = s > 8 && s < trail.length * this.until;
    ewes.forEach((ewe, i) => {
      const a = (i / ewes.length) * TAU + random();
      const r = 1.3 + random() * 2.6;
      trail.point(s + Math.cos(a) * r * 1.5, side * (6.4 + r * 0.4 + Math.sin(a) * r * 0.9), at);
      Object.assign(ewe, { x: at.x, y: at.y, z: at.z, yaw: random() * TAU, size: i === ewes.length - 1 ? 0.62 : 0.94 + random() * 0.2, mood: 'pasta', clock: random() * 8, neck: 1 });
      ewe.aim = ewe.yaw;
    });
  }

  update(dt: number, time: number, s: number, origin: THREE.Vector3, walker: THREE.Vector3): void {
    const index = Math.max(0, Math.round((s - 12) / PASTURE));
    if (index !== this.index) this.settle(index);
    if (!this.group.visible) return;
    const { ewes, trail } = this;
    ewes.forEach((ewe, i) => {
      ewe.clock -= dt;
      const [dx, dz] = [walker.x - ewe.x, walker.z - ewe.z];
      const near = Math.hypot(dx, dz) < 9.5;
      if (ewe.clock < 0) {
        const pick = Math.random();
        ewe.mood = pick < (near ? 0.55 : 0.2) ? 'mira' : pick < 0.72 ? 'pasta' : 'anda';
        ewe.clock = ewe.mood === 'pasta' ? 5 + Math.random() * 8 : ewe.mood === 'mira' ? 2.4 + Math.random() * 3 : 1.6 + Math.random() * 2;
        if (ewe.mood === 'anda') ewe.aim = ewe.yaw + (Math.random() - 0.5) * 1.6;
      }
      const walking = ewe.mood === 'anda';
      ewe.neck = damp(ewe.neck, ewe.mood === 'pasta' ? 1 : walking ? 0.25 : 0, 3, dt);
      ewe.look = damp(ewe.look, ewe.mood === 'mira' ? clamp(angleDelta(ewe.yaw, Math.atan2(dx, dz)), -1.1, 1.1) : 0, 3.4, dt);
      ewe.step = damp(ewe.step, walking ? 1 : 0, 5, dt);
      if (ewe.step > 0.02) {
        const v = 0.38 * ewe.step * dt;
        ewe.yaw = dampAngle(ewe.yaw, ewe.aim, 1.4, dt);
        ewe.x += Math.sin(ewe.yaw) * v;
        ewe.z += Math.cos(ewe.yaw) * v;
        ewe.y = trail.height(-ewe.z, ewe.x - trail.cx(-ewe.z));
        ewe.phase += v / 0.42;
      }
      const chew = Math.sin(time * 7 + i * 2) * 0.03 * ewe.neck;
      const nod = Math.sin(time * 0.9 + i * 1.7) * 0.05;
      const bob = Math.abs(Math.sin(ewe.phase * TAU)) * 0.012 * ewe.step;
      q.setFromEuler(e.set(ewe.neck * 0.05, ewe.yaw, 0, 'YXZ'));
      base.compose(at.set(ewe.x, ewe.y + bob - 0.01, ewe.z).sub(origin), q, scale.setScalar(ewe.size));
      this.body.setMatrixAt(i, base);
      q.setFromEuler(e.set(lerp(-0.05, 1.28, ewe.neck) + chew + nod, ewe.look * (1 - ewe.neck) + Math.sin(time * 0.6 + i) * 0.2 * ewe.neck, 0, 'YXZ'));
      this.head.setMatrixAt(i, part.compose(at.set(NAPE[0], NAPE[1] - ewe.neck * 0.1, NAPE[2] + ewe.neck * 0.03), q, scale.setScalar(1)).premultiply(base));
      LEGS.forEach((hip, k) => {
        const swing = Math.sin((ewe.phase + [0, 0.5, 0.75, 0.25][k]!) * TAU) * 0.34 * ewe.step + [0.1, -0.07, -0.05, 0.08][k]! * (1 - ewe.step);
        q.setFromEuler(e.set(swing, 0, 0));
        this.leg.setMatrixAt(i * 4 + k, part.compose(at.set(hip[0], hip[1], hip[2]), q, scale.setScalar(1)).premultiply(base));
      });
    });
    for (const mesh of [this.body, this.head, this.leg]) mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    for (const mesh of [this.body, this.head, this.leg]) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}

/* ------------------------------------------------------------------ */
/* Aves                                                                 */
/* ------------------------------------------------------------------ */

export type Fowl = 'buitre' | 'gaviota';

/** Un ave planeando, con el morro hacia +z. Las alas se doblan en el dibujado. */
function wings(kind: Fowl, paint: string): THREE.BufferGeometry {
  const big = kind === 'buitre';
  const s = new Sculpt(9).of('pelaje');
  const dark = big ? blend(paint, '#1b1a22', 0.35) : '#4a5560';
  const pale = big ? blend(paint, '#d9c3a0', 0.42) : '#ffffff';
  const back = big ? paint : '#bcc8cf';
  s.limb([[0, 0.0, -0.3], [0, 0.012, -0.08], [0, 0.016, 0.12], [0, 0.0, 0.26], [0, 0.0, 0.33]], [0.03, 0.078, 0.085, 0.05, 0.036], big ? paint : '#f6f3ea', { sides: 8, steps: 2 });
  s.ball(0.045, big ? '#e9dcc4' : '#fbf9f1', { at: [0, 0.004, 0.36], scale: [0.85, 0.85, 1.1] }, 8);
  s.cone(0.018, 0.075, big ? '#6b5b4c' : '#e8a13a', { at: [0, -0.008, 0.43], rot: [Math.PI / 2 + 0.2, 0, 0] }, 5);
  s.sheet(6, 3, (u, v) => { const a = (u - 0.5) * (big ? 0.9 : 0.7); return [Math.sin(a) * v * 0.3, 0.004, -0.24 - Math.cos(a) * v * (big ? 0.2 : 0.24)]; }, (_u, v) => (big ? blend(paint, dark, v) : '#fbf9f1'));
  const span = big ? 1.25 : 1.12;
  for (const k of [-1, 1]) {
    // El brazo del ala: ancho junto al cuerpo y más estrecho hacia la mano.
    s.sheet(14, 5, (u, v) => {
      const x = lerp(0.04, big ? 0.86 : span, u);
      const lead = big ? 0.13 + Math.sin(u * 2.6) * 0.06 : 0.11 + Math.sin(Math.min(1, u * 1.9) * Math.PI) * 0.075 - Math.max(0, u - 0.45) ** 1.6 * 0.62;
      const chord = big ? 0.4 - u * 0.07 + Math.sin(u * Math.PI) * 0.03 : (0.235 - u * 0.05) * (1 - u ** 5 * 0.94);
      const t = k > 0 ? v : 1 - v;
      return [k * x, 0.022 * Math.sin(t * Math.PI) + 0.01, lead - chord * t];
    }, (u, v) => {
      const t = k > 0 ? v : 1 - v;
      if (big) return t > 0.52 ? dark : blend(pale, paint, smooth(0.1, 0.45, t) * 0.8 + u * 0.2);
      return u > 0.82 ? dark : t > 0.88 ? '#ffffff' : back;
    });
    if (!big) continue;
    // Plumas de la mano, abiertas como dedos.
    for (let i = 0; i < 6; i++) {
      const a = 0.62 - i * 0.27;
      const [cx, cz] = [0.83, 0.1 - i * 0.055];
      const long = 0.43 - Math.abs(i - 2) * 0.035;
      s.limb([[k * cx, 0.012, cz], [k * (cx + Math.cos(a) * long * 0.55), 0.02, cz + Math.sin(a) * long * 0.55], [k * (cx + Math.cos(a) * long), 0.05, cz + Math.sin(a) * long * 0.92]], [0.03, 0.026, 0.008], dark, { sides: 4, steps: 2 });
    }
  }
  return s.build({ shade: false });
}

export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private readonly kind: Fowl;
  private readonly count: number;
  private readonly haze = { value: new THREE.Color() };
  /** La corriente de aire en la que giran, hacia donde mira la cámara. */
  private readonly thermal = new THREE.Vector2(0, -44);
  private fresh = true;

  constructor(kind: Fowl, color: string) {
    this.kind = kind;
    this.count = kind === 'buitre' ? 5 : 8;
    this.mesh = new THREE.InstancedMesh(
      wings(kind, color),
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uTime: world.uTime, uHaze: this.haze, uFlap: { value: kind === 'buitre' ? 3.4 : 6.2 }, uElbow: { value: kind === 'buitre' ? 0.55 : 0.42 } },
        vertexShader: /* glsl */ `
          uniform float uTime, uFlap, uElbow;
          varying vec3 vPaint;
          void main() {
            vec3 p = position;
            float id = float(gl_InstanceID);
            // Planea casi siempre y, de vez en cuando, unos aleteos.
            float beat = smoothstep(0.35, 0.8, sin(uTime * 0.43 + id * 2.3)) ;
            float t = uTime * uFlap + id * 1.7;
            float reach = abs(p.x);
            float arm = 0.17 + sin(t) * 0.55 * beat;
            float fore = -0.12 + sin(t - 0.9) * 0.6 * beat + 0.02 * sin(uTime * 2.1 + id);
            float outer = max(reach - uElbow, 0.0);
            p.y += min(reach, uElbow) * arm + outer * (arm + fore) + outer * outer * 0.16;
            p.x *= 1.0 - 0.12 * abs(arm) * step(0.03, reach);
            p.y -= sin(t) * 0.05 * beat;
            vec3 up = normalize(mat3(instanceMatrix) * normal);
            vPaint = color * mix(vec3(0.62, 0.66, 0.76), vec3(1.08, 1.05, 0.98), smoothstep(-0.55, 0.45, up.y));
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `uniform vec3 uHaze; varying vec3 vPaint; void main() { gl_FragColor = vec4(mix(vPaint, uHaze, 0.2), 1.0);
          #include <colorspace_fragment>
        }`,
        vertexColors: true,
      }),
      this.count,
    );
    this.mesh.frustumCulled = false;
  }

  update(dt: number, time: number, center: THREE.Vector3, camera: THREE.Camera, haze: THREE.Color): void {
    this.haze.value.copy(haze);
    const { thermal } = this;
    camera.getWorldDirection(at);
    const flat = 44 / (Math.hypot(at.x, at.z) || 1);
    const rate = this.fresh ? 1e3 : 0.12;
    thermal.set(damp(thermal.x, at.x * flat, rate, dt || 1), damp(thermal.y, at.z * flat, rate, dt || 1));
    this.fresh = false;
    const soar = this.kind === 'buitre';
    for (let i = 0; i < this.count; i++) {
      const way = i % 3 === 2 ? -1 : 1;
      const turn = way * time * (soar ? 0.13 + (i % 2) * 0.025 : 0.2 + (i % 3) * 0.03) + i * 1.37;
      const r = soar ? 9 + (i % 3) * 5 + Math.sin(time * 0.11 + i) * 2.5 : 12 + (i % 4) * 4 + Math.sin(time * 0.23 + i * 2) * 4;
      at.set(center.x + thermal.x + Math.cos(turn) * r + Math.sin(i * 5.1) * 9, center.y + (soar ? 9.5 : 5) + (i % 4) * 1.9 + Math.sin(time * 0.31 + i * 1.3) * (soar ? 1.2 : 1.8), center.z + thermal.y + Math.sin(turn) * r + Math.cos(i * 3.3) * 7);
      q.setFromEuler(e.set(Math.sin(time * 0.31 + i * 1.3 + 1.6) * -0.1, way > 0 ? -turn : -turn + Math.PI, way * -(soar ? 0.34 : 0.42) - Math.sin(time * 0.7 + i) * 0.08, 'YXZ'));
      this.mesh.setMatrixAt(i, base.compose(at, q, scale.setScalar(soar ? 1.5 : 0.95)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Mariposas                                                            */
/* ------------------------------------------------------------------ */

function flutter(): THREE.BufferGeometry {
  const position: number[] = [];
  const tone: number[] = [];
  const index: number[] = [];
  const lobe = (k: number, cx: number, cz: number, rx: number, rz: number, tilt: number) => {
    const first = position.length / 3;
    position.push(0, 0, cz * 0.35);
    tone.push(0.5);
    const n = 9;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * TAU;
      const [x, z] = [Math.cos(a) * rx, Math.sin(a) * rz];
      position.push(k * (cx + x * Math.cos(tilt) - z * Math.sin(tilt)), 0, cz + x * Math.sin(tilt) + z * Math.cos(tilt));
      tone.push(Math.cos(a) > 0.35 ? 0 : 1);
      if (i < n) index.push(first, first + 1 + i, first + 2 + i);
    }
  };
  for (const k of [-1, 1]) {
    lobe(k, 0.55, 0.3, 0.58, 0.36, 0.5);
    lobe(k, 0.42, -0.34, 0.42, 0.32, -0.45);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('tone', new THREE.Float32BufferAttribute(tone, 1));
  geo.setIndex(index);
  return geo;
}

export class Butterflies {
  readonly mesh: THREE.InstancedMesh;
  private readonly spots: { s: number; u: number; seed: number }[] = [];
  private readonly trail: Trail;

  constructor(trail: Trail, colors: readonly string[], count = 7) {
    this.trail = trail;
    this.mesh = new THREE.InstancedMesh(flutter(), new THREE.ShaderMaterial({
      side: THREE.DoubleSide,
      uniforms: world,
      vertexShader: /* glsl */ `${BEND_PARS}
        attribute float tone; varying vec3 vPaint;
        void main() {
          float id = float(gl_InstanceID);
          float rest = smoothstep(0.55, 0.8, sin(uTime * 0.37 + id * 1.9));
          float beat = mix(sin(uTime * 19.0 + id * 3.0) * 0.95 + 0.25, 1.15 + sin(uTime * 1.6 + id) * 0.22, rest);
          vec3 p = vec3(position.x * cos(beat), abs(position.x) * sin(beat), position.z);
          vPaint = mix(instanceColor * 0.34, instanceColor, tone) * (0.86 + 0.14 * cos(beat));
          gl_Position = projectionMatrix * viewMatrix * bendWorld(modelMatrix * instanceMatrix * vec4(p, 1.0));
        }`,
      fragmentShader: `varying vec3 vPaint; void main() { gl_FragColor = vec4(vPaint, 1.0);
        #include <colorspace_fragment>
      }`,
    }), count);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < count; i++) {
      this.spots.push({ s: -99, u: 0, seed: i * 7.3 });
      this.mesh.setColorAt(i, tint.set(colors[i % colors.length]!));
    }
  }

  update(time: number, s: number, origin: THREE.Vector3): void {
    this.spots.forEach((spot, i) => {
      // La que se queda atrás reaparece más adelante, entre las flores.
      if (Math.abs(spot.s - s - 5) > 13) {
        spot.s = s + 6 + ((i * 3.7) % 11);
        spot.u = (i % 2 ? 1 : -1) * (1.5 + ((i * 1.9) % 3.2));
      }
      const t = time * 0.55 + spot.seed;
      const x = spot.u + noise(t, spot.seed) * 1.5;
      const along = spot.s + noise(t + 40, spot.seed) * 1.5;
      const rest = smooth(0.55, 0.8, Math.sin(time * 0.37 + i * 1.9));
      this.trail.point(along, x, at);
      at.y += lerp(0.75 + noise(t * 1.7, spot.seed + 5) * 0.4 + Math.sin(time * 9 + i) * 0.04, 0.42, rest);
      const yaw = Math.atan2(noise(t + 0.2, spot.seed) - noise(t, spot.seed), -(noise(t + 40.2, spot.seed) - noise(t + 40, spot.seed)));
      q.setFromEuler(e.set(-0.35, yaw, 0, 'YXZ'));
      this.mesh.setMatrixAt(i, base.compose(at.sub(origin), q, scale.setScalar(0.062 + (i % 3) * 0.012)));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
    this.mesh.dispose();
  }
}

/* ------------------------------------------------------------------ */
/* Patos                                                                */
/* ------------------------------------------------------------------ */

function duck(): THREE.BufferGeometry {
  const clay = new Clay<'o'>(0.03);
  clay.ball('o', [0, 0.045, -0.02], [0.095, 0.075, 0.17]).limb('o', [0, 0.07, -0.15], [0, 0.115, -0.235], 0.05, 0.014)
    .limb('o', [0, 0.08, 0.11], [0, 0.2, 0.15], 0.042, 0.034).ball('o', [0, 0.225, 0.165], [0.045, 0.045, 0.053]);
  const s = new Sculpt(12).of('pelaje');
  s.add(clay.skin(0.017, (p) => {
    if (p.y > 0.165) return '#2f6b52';
    if (p.y > 0.147) return '#f6f1e2';
    if (p.z > 0.06) return blend('#6d4632', '#8a5a3e', smooth(0, 0.12, p.y));
    return p.z < -0.17 ? '#2b2a30' : blend('#b7b1a4', '#d9d2c2', smooth(0.02, 0.1, p.y));
  }), '#ffffff');
  s.soft([0.052, 0.014, 0.07], 0.006, '#e6b23c', { at: [0, 0.213, 0.232], rot: [0.12, 0, 0], stuff: 'liso' });
  for (const k of [-1, 1]) {
    s.ball(0.0075, '#14141a', { at: [k * 0.037, 0.238, 0.186], stuff: 'liso' }, 6);
    s.ball(0.05, '#8d8377', { at: [k * 0.075, 0.07, -0.05], scale: [0.45, 0.85, 2.3], rot: [0.1, k * -0.06, 0] }, 10);
    s.ball(0.02, '#3d6f9c', { at: [k * 0.096, 0.062, -0.09], scale: [0.4, 0.7, 1.7] }, 7);
  }
  return s.build({ cells: 26, ground: false });
}

/** Una pata y sus patitos dan vueltas por el agua. */
export class Ducks {
  readonly group = new THREE.Group();
  private readonly birds: THREE.InstancedMesh;
  private readonly wake: THREE.InstancedMesh;
  private readonly center: THREE.Vector3;

  constructor(center: THREE.Vector3, count = 5) {
    this.center = center;
    this.birds = new THREE.InstancedMesh(duck(), toon({ rim: 0.3 }), count);
    this.birds.castShadow = true;
    const trail = new THREE.BufferGeometry();
    trail.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0.13, 0.42, 0, -0.95, 0.27, 0, -0.95, 0, 0, 0.13, -0.27, 0, -0.95, -0.42, 0, -0.95], 3));
    trail.setAttribute('fade', new THREE.Float32BufferAttribute([1, 0, 0, 1, 0, 0], 1));
    this.wake = new THREE.InstancedMesh(trail, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: world,
      vertexShader: `${BEND_PARS} attribute float fade; varying float vFade; void main() { vFade = fade; gl_Position = projectionMatrix * viewMatrix * bendWorld(modelMatrix * instanceMatrix * vec4(position, 1.0)); }`,
      fragmentShader: 'varying float vFade; void main() { gl_FragColor = vec4(vec3(0.93, 0.97, 0.97), vFade * 0.55); }',
    }), count);
    this.wake.renderOrder = 3;
    this.birds.frustumCulled = this.wake.frustumCulled = false;
    this.group.add(this.birds, this.wake);
  }

  update(time: number): void {
    const { center } = this;
    const place = (t: number, out: THREE.Vector3) => out.set(center.x + Math.cos(t) * 2.3 + Math.sin(t * 0.37) * 0.9, center.y, center.z + Math.sin(t) * 3.1 + Math.cos(t * 0.53) * 0.8);
    for (let i = 0; i < this.birds.count; i++) {
      const t = time * 0.13 - (i ? 0.13 + i * 0.105 : 0);
      place(t + 0.05, ahead);
      place(t, at);
      if (i) at.x += Math.sin(i * 4 + time * 0.5) * 0.09;
      const size = i ? 0.55 : 1.15;
      // De vez en cuando mete el pico en el agua.
      const dip = smooth(0.93, 1, Math.sin(time * 0.31 + i * 1.7)) * 0.75;
      q.setFromEuler(e.set(dip + Math.sin(time * 2.2 + i) * 0.03, Math.atan2(ahead.x - at.x, ahead.z - at.z), Math.sin(time * 1.7 + i * 2) * 0.05, 'YXZ'));
      at.y += Math.sin(time * 1.9 + i) * 0.008;
      this.birds.setMatrixAt(i, base.compose(at, q, scale.setScalar(size)));
      q.setFromEuler(e.set(0, Math.atan2(ahead.x - at.x, ahead.z - at.z), 0));
      at.y = center.y + 0.014;
      this.wake.setMatrixAt(i, base.compose(at, q, scale.setScalar(size)));
    }
    this.birds.instanceMatrix.needsUpdate = this.wake.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.birds.geometry.dispose();
    this.birds.dispose();
    this.wake.geometry.dispose();
    (this.wake.material as THREE.Material).dispose();
    this.wake.dispose();
  }
}

const at = new THREE.Vector3();
const ahead = new THREE.Vector3();
const scale = new THREE.Vector3();
const q = new THREE.Quaternion();
const e = new THREE.Euler();
const base = new THREE.Matrix4();
const part = new THREE.Matrix4();
const tint = new THREE.Color();
