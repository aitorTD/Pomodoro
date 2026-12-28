/** Todo lo que queda lejos: cielo, montañas, niebla, aves y lo que flota en el aire. */
import * as THREE from 'three';
import type { Biome, Light, Ridge } from './biomes.ts';
import { angleDelta, clamp, lerp, noise, rng, smooth, TAU } from './math.ts';
import { brush } from './brush.ts';
import { world } from './toon.ts';

const COLORS = ['skyTop', 'skyLow', 'sun', 'shade', 'deep', 'pale'] as const;
const NUMBERS = ['sunPower', 'shadePower', 'sunHeight', 'stars'] as const;

/** Luz ya mezclada para un momento concreto. */
export class Mood {
  readonly skyTop = new THREE.Color();
  readonly skyLow = new THREE.Color();
  readonly sun = new THREE.Color();
  readonly shade = new THREE.Color();
  readonly deep = new THREE.Color();
  readonly pale = new THREE.Color();
  sunPower = 1;
  shadePower = 1;
  sunHeight = 1;
  stars = 0;
  private readonly tmp = new THREE.Color();

  set(lights: Light[], t: number): this {
    let i = lights.findIndex((l) => l.at >= t);
    if (i < 0) i = lights.length - 1;
    const b = lights[i]!;
    const a = lights[Math.max(0, i - 1)]!;
    const f = b === a ? 0 : clamp((t - a.at) / (b.at - a.at), 0, 1);
    for (const key of COLORS) this[key].set(a[key]).lerp(this.tmp.set(b[key]), f);
    for (const key of NUMBERS) this[key] = lerp(a[key], b[key], f);
    return this;
  }

  /** Se acerca a otra luz, para fundir una ruta con la siguiente. */
  mix(other: Mood, f: number): this {
    for (const key of COLORS) this[key].lerp(other[key], f);
    for (const key of NUMBERS) this[key] = lerp(this[key], other[key], f);
    return this;
  }

  /** Pasa las dos tintas y la niebla a todos los materiales, en valores de pantalla. */
  ink(): void {
    screen(this.deep, world.uDeep.value);
    screen(this.pale, world.uPale.value);
    screen(this.skyLow, world.uMist.value);
  }
}

const srgb = new THREE.Color();
const screen = (color: THREE.Color, out: THREE.Vector3) => {
  srgb.copy(color).convertLinearToSRGB();
  out.set(srgb.r, srgb.g, srgb.b);
};

const FBM = /* glsl */ `
float hash2(vec2 p) { p = fract(p * vec2(0.1031, 0.1130)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 19.0); }
float soft(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash2(i), hash2(i + vec2(1, 0)), f.x), mix(hash2(i + vec2(0, 1)), hash2(i + vec2(1, 1)), f.x), f.y);
}
float fbm(vec2 p) {
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 4; i++) { v += a * soft(p); p = mat2(1.62, 1.18, -1.18, 1.62) * p + 7.3; a *= 0.5; }
  return v / 0.9375;
}
`;

export class Sky {
  readonly group = new THREE.Group();
  readonly sunDirection = new THREE.Vector3();
  private readonly azimuth: number;
  private readonly uniforms = {
    uTop: { value: new THREE.Color() },
    uLow: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() },
    uShade: { value: new THREE.Color() },
    uSunDir: { value: this.sunDirection },
    uStars: { value: 0 },
    uSpan: { value: 0.5 },
    uTime: world.uTime,
  };

  /** `span`: altura a la que el cielo ya tiene su color pleno. */
  constructor(azimuth = -0.75, span = 0.5) {
    this.azimuth = azimuth;
    this.uniforms.uSpan.value = span;
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(600, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: this.uniforms,
        vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uTop, uLow, uSun, uSunDir, uShade; uniform float uStars, uTime, uSpan; varying vec3 vDir;
          ${FBM}
          float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          void main() {
            vec3 d = normalize(vDir);
            float h = smoothstep(-0.05, uSpan, d.y);
            vec3 col = mix(sqrt(uLow), sqrt(uTop), pow(h, 0.8));
            col *= col;
            float s = max(dot(d, uSunDir), 0.0);
            col = mix(col, uSun, (pow(s, 6.0) * 0.28 + pow(s, 48.0) * 0.4) * (1.0 - uStars * 0.6));
            if (uStars > 0.01) {
              vec3 cell = floor(d * 90.0);
              float r = hash(cell);
              vec3 c = (cell + 0.5 + (vec3(hash(cell + 1.0), hash(cell + 2.0), hash(cell + 3.0)) - 0.5) * 0.6) / 90.0;
              float size = 0.0011 + 0.0017 * hash(cell + 5.0);
              float star = step(0.955, r) * smoothstep(size, size * 0.4, distance(d, normalize(c)));
              col += star * uStars * smoothstep(0.05, 0.45, d.y) * (0.65 + 0.35 * sin(uTime * 1.4 + r * 90.0));
            }
            // Nubes altas y largas, en dos aguadas.
            if (d.y > 0.0) {
              vec2 p = d.xz / (d.y + 0.16);
              p = vec2(p.x * 0.8 + p.y * 0.35, p.y * 2.0) + vec2(uTime * 0.006, 0.0);
              float n = fbm(p + 3.1);
              float lit = fbm(p + 3.1 + vec2(0.16, -0.1) * sign(uSunDir.x));
              float body = smoothstep(0.52, 0.66, n) * smoothstep(0.02, 0.22, d.y) * 0.85;
              vec3 cloud = mix(mix(uTop, uShade, 0.35), mix(uSun, vec3(1.0), 0.45), smoothstep(-0.05, 0.09, n - lit + 0.03));
              cloud = mix(cloud, uTop * 1.15, uStars * 0.8);
              col = mix(col, mix(col, cloud, 0.8), body);
            }
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
            // Un grano mínimo evita que el degradado haga bandas.
            gl_FragColor.rgb += (hash2(gl_FragCoord.xy) - 0.5) / 160.0;
          }`,
      }),
    );
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.group.add(dome);
  }

  update(mood: Mood, camera: THREE.Camera, heading = 0): void {
    this.group.position.copy(camera.position);
    this.uniforms.uTop.value.copy(mood.skyTop);
    this.uniforms.uLow.value.copy(mood.skyLow);
    this.uniforms.uSun.value.copy(mood.sun);
    this.uniforms.uShade.value.copy(mood.shade);
    this.uniforms.uStars.value = mood.stars;
    const h = mood.sunHeight;
    const a = this.azimuth + heading;
    this.sunDirection.set(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)).normalize();
  }
}

/** Metros de fondo que tiene cada sierra, y en cuántas filas se reparte. */
const DEPTH = { peaks: [150, 24], hills: [90, 9], mesas: [130, 22] } as const;
const GROUND = { peaks: 0, hills: 1, mesas: 2 } as const;
const COLUMNS = 720;
const BASE = -70;

type Relief = (angle: number, depth: number) => { y: number; hollow: number };

/** Picos: pirámides de las que bajan aristas serpenteantes, con canales entre medias. */
function alps(radius: number, seed: number): Relief {
  const [deep] = DEPTH.peaks;
  const random = rng(Math.round(seed * 97));
  const peaks: { a: number; d: number; h: number; slope: number; spurs: number; turn: number }[] = [];
  for (let a = random() * 0.1; a < TAU - 0.06; a += 0.1 + random() * 0.17) {
    const h = 0.42 + random() ** 1.5 * 0.58;
    peaks.push({ a, d: 0.24 + random() * 0.24, h, slope: 0.0066 + random() * 0.0024, spurs: 4 + Math.floor(random() * 3), turn: random() * TAU });
    // Una antecima apoyada en la principal.
    if (random() < 0.7) peaks.push({ a: a + (random() - 0.5) * 0.14, d: 0.42 + random() * 0.24, h: h * (0.5 + random() * 0.22), slope: 0.0076, spurs: 3 + Math.floor(random() * 3), turn: random() * TAU });
  }
  return (angle, depth) => {
    let y = 0.1 + noise(angle * 9 + seed, depth * 3) * 0.06;
    let hollow = 0.5;
    for (const [i, { a, d, h, slope, spurs, turn }] of peaks.entries()) {
      const x = angleDelta(a, angle) * radius;
      if (Math.abs(x) > 150) continue;
      const z = (depth - d) * deep;
      const r = Math.hypot(x, z);
      if (h - r * slope < y) continue;
      const phi = Math.atan2(z, x) + turn + noise(r * 0.028 + i * 3.7, seed) * 0.75 + noise(r * 0.09, i * 5.1 + seed) * 0.16;
      const main = Math.abs(Math.sin((phi * spurs) / 2));
      const minor = Math.abs(Math.sin(phi * spurs * 1.5 + i));
      const cut = main * 0.42 + minor * 0.17 * Math.min(1, r / 34);
      const top = h - r * slope * (1 + cut) + noise(x * 0.11 + i, z * 0.11) * 0.012;
      if (top > y) {
        y = top;
        hollow = Math.min(1, (main * 0.7 + minor * 0.3) * Math.min(1, r / 22));
      }
    }
    return { y, hollow };
  };
}

/** Lomas redondeadas, unas detrás de otras. */
function downs(radius: number, seed: number): Relief {
  const [deep] = DEPTH.hills;
  return (angle, depth) => {
    const r = (radius - depth * deep) / radius;
    const [x, z] = [Math.cos(angle) * r, Math.sin(angle) * r];
    const n = (f: number, k: number) => noise(x * f + seed + k, z * f - seed * 0.7 + k * 2);
    const y = (0.44 + n(2.6, 0) * 0.4 + n(7, 3) * 0.2 + n(18, 8) * 0.07) * (1 - depth ** 2.2) * smooth(-0.35, 0.3, depth);
    return { y: Math.max(0.02, y), hollow: 0.5 - n(18, 8) * 0.5 };
  };
}

/** Mesas: escalones de pared vertical con la falda de derrubios al pie. */
function buttes(radius: number, seed: number): Relief {
  const [deep] = DEPTH.mesas;
  return (angle, depth) => {
    const r = (radius - depth * deep) / radius;
    const [x, z] = [Math.cos(angle) * r, Math.sin(angle) * r];
    const n = (f: number, k: number) => noise(x * f + seed + k, z * f - seed * 0.7 + k * 2);
    const raw = n(4.6, 0) * 0.5 + 0.56 + n(12, 4) * 0.13 + n(34, 6) * 0.035 - Math.abs(depth - 0.35) * 0.55;
    const shelf = (from: number, to: number) => (smooth(from, from + 0.045, raw) * 0.78 + smooth(from - 0.16, from, raw) * 0.22) * to;
    return { y: 0.1 + Math.max(0, raw) * 0.1 + shelf(0.36, 0.36) + shelf(0.54, 0.28) + shelf(0.7, 0.14) + n(30, 7) * 0.008, hollow: 0.5 - n(34, 6) * 0.5 };
  };
}

/**
 * Sierras en capas con relieve de verdad: cuanto más lejos, más se las come el
 * aire. Se dibujan de atrás hacia delante, sin tocar el búfer de profundidad.
 */
export class FarLand {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uLow: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() },
    uShade: { value: new THREE.Color() },
    /** Tinte que iguala las sierras del menú con la luz de cada ruta. */
    uWash: { value: new THREE.Color() },
    uWashed: { value: 0 },
    uNight: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uSunSide: { value: 1 },
    uBrush: world.uBrush,
  };

  constructor(ridges: Ridge[], seed: number, sunSide: number) {
    world.uBrush.value ??= brush();
    this.uniforms.uSunSide.value = sunSide;
    const position: number[] = [];
    const normal: number[] = [];
    const tone: number[] = [];
    const lit: number[] = [];
    const info: number[] = [];
    const lay: number[] = [];
    const index: number[] = [];
    const a = new THREE.Color();
    const b = new THREE.Color();
    const W = COLUMNS + 1;

    ridges.forEach((ridge, k) => {
      const radius = 520 - k * 74;
      const [deep, rows] = DEPTH[ridge.shape];
      const relief = { peaks: alps, hills: downs, mesas: buttes }[ridge.shape](radius, seed + k * 11.3);
      const first = position.length / 3;
      const high = new Float32Array(W * (rows + 1));
      const cut = new Float32Array(W * (rows + 1));
      for (let j = 0; j <= rows; j++) {
        const depth = j / rows;
        for (let i = 0; i < W; i++) {
          const angle = ((i % COLUMNS) / COLUMNS) * TAU;
          const { y, hollow } = relief(angle, depth);
          const open = ridge.gap ? smooth(-0.1, -0.5, Math.sin(angle)) : 1;
          // El pie se hunde bajo el horizonte para que no asome el borde.
          high[j * W + i] = lerp(BASE, y * ridge.height, open * smooth(1.02, 0.72, depth));
          cut[j * W + i] = hollow;
        }
      }
      a.set(ridge.color);
      b.set(ridge.lit);
      const [across, along] = [(TAU * radius) / COLUMNS, deep / rows];
      for (let j = 0; j <= rows; j++) {
        for (let i = 0; i < W; i++) {
          const angle = (i / COLUMNS) * TAU;
          const [x, z] = [Math.sin(angle), -Math.cos(angle)];
          const at = (di: number, dj: number) => high[clamp(j + dj, 0, rows) * W + ((i + di + COLUMNS) % COLUMNS)]!;
          const r = radius - (j / rows) * deep;
          const y = high[j * W + i]!;
          position.push(x * r, y, z * r);
          // Pendiente a lo ancho y a lo hondo, pasada a los ejes del mundo.
          const sx = (at(1, 0) - at(-1, 0)) / (2 * across);
          const sz = (at(0, 1) - at(0, -1)) / (2 * along);
          const size = Math.hypot(sx, 1, sz);
          normal.push((-sx * -z + sz * x) / size, 1 / size, (-sx * x + sz * z) / size);
          tone.push(a.r, a.g, a.b);
          lit.push(b.r, b.g, b.b);
          info.push(GROUND[ridge.shape], ridge.haze, y / ridge.height, ridge.snow ?? 9);
          lay.push((i / COLUMNS) * 14 * (radius / 520), cut[j * W + i]!, j / rows);
          if (i < COLUMNS && j < rows) {
            const q = first + j * W + i;
            index.push(q, q + W, q + 1, q + 1, q + W, q + W + 1);
          }
        }
      }
    });

    const geo = new THREE.BufferGeometry();
    for (const [name, list, size] of [['position', position, 3], ['normal', normal, 3], ['tone', tone, 3], ['lit', lit, 3], ['info', info, 4], ['lay', lay, 3]] as const) {
      geo.setAttribute(name, new THREE.Float32BufferAttribute(list, size));
    }
    geo.setIndex(index);
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `
          attribute vec3 tone, lit, lay; attribute vec4 info;
          varying vec3 vTone, vLit, vDir, vLay, vNormal; varying vec4 vInfo; varying float vHeight;
          void main() {
            vTone = tone; vLit = lit; vInfo = info; vLay = lay; vHeight = position.y;
            vDir = mat3(modelMatrix) * position;
            vNormal = mat3(modelMatrix) * normal;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLow, uSun, uShade, uWash; uniform vec3 uSunDir; uniform float uWashed, uNight, uSunSide; uniform sampler2D uBrush;
          varying vec3 vTone, vLit, vDir, vLay, vNormal; varying vec4 vInfo; varying float vHeight;
          void main() {
            vec2 q = vec2(vLay.x, vHeight * 0.0075 + vLay.z * 0.35);
            vec4 rough = texture2D(uBrush, q) - 0.5;
            vec4 grit = texture2D(uBrush, q * 3.3 + 0.4) - 0.5;
            // El sol pinta siempre de costado: así cada arista tiene su cara clara y su cara fría.
            vec3 n = normalize(vNormal);
            vec3 look = normalize(vec3(vDir.x, 0.0, vDir.z));
            vec3 beam = normalize(vec3(-look.z, 0.0, look.x) * uSunSide * 0.86 + vec3(0.0, 0.42, 0.0) - look * 0.3);
            float lam = dot(n, beam) + grit.b * 0.1 + rough.r * 0.12;
            float sunny = smoothstep(0.24, 0.32, lam) * 0.72 + smoothstep(0.5, 0.62, lam) * 0.28;
            float snowy = 0.0;
            vec3 dark = vTone;
            vec3 light = vLit * mix(vec3(1.0), uSun, 0.5);
            if (vInfo.x > 1.5) {
              // Mesas: estratos tumbados y chorreras en las paredes.
              float beds = vHeight * 0.24 + rough.r * 1.3;
              float band = step(0.5, fract(floor(beds) * 0.618));
              float wall = smoothstep(0.75, 0.45, n.y);
              light *= 1.0 + (band * 0.12 - smoothstep(0.2, 0.0, fract(beds)) * 0.16) * wall + (1.0 - wall) * 0.07;
              dark *= 1.0 + band * 0.08 * wall;
              float run = texture2D(uBrush, vec2(vLay.x * 3.0, vHeight * 0.004)).g - 0.5;
              light *= 1.0 - smoothstep(0.06, 0.2, run) * 0.16 * wall;
              dark *= 1.0 - smoothstep(0.06, 0.2, run) * 0.08 * wall;
            } else if (vInfo.x > 0.5) {
              // Lomas con bosque: corros de copas y claros.
              float crowns = texture2D(uBrush, vec2(vLay.x * 7.0, vHeight * 0.05 + vLay.z * 2.6)).b - 0.5;
              float glade = smoothstep(0.06, 0.11, rough.r + grit.r * 0.35);
              float slope = smoothstep(0.2, 0.5, dot(n, beam) + rough.r * 0.3);
              sunny = clamp(slope * 0.74 + smoothstep(0.0, 0.1, crowns) * 0.3 * (1.0 - glade) + glade * 0.26, 0.0, 1.0);
              dark *= 1.0 - smoothstep(0.02, 0.12, -crowns) * 0.13 * (1.0 - glade);
            } else {
              light *= 1.0 + grit.r * 0.2 + smoothstep(0.02, 0.16, rough.g) * 0.05;
              dark *= 1.0 + grit.r * 0.16 - vLay.y * 0.08;
              // Pies de la montaña cubiertos de bosque.
              float line = vInfo.w > 5.0 ? 0.26 : vInfo.w * 0.5;
              float wood = smoothstep(0.025, -0.025, vInfo.z - line - rough.r * 0.2 - grit.b * 0.05 + (0.6 - n.y) * 0.14);
              vec3 pines = mix(vTone, vec3(0.2, 0.32, 0.27), 0.45);
              dark = mix(dark, pines * 0.9, wood * 0.6);
              light = mix(light, mix(pines, vLit, 0.35), wood * 0.7);
              // La nieve se guarda en las canales y se cae de lo más empinado.
              float fall = vInfo.w - vLay.y * 0.2 + (0.66 - n.y) * 0.5 + (1.0 - sunny) * -0.06 + grit.b * 0.09 + rough.r * 0.12;
              snowy = smoothstep(fall - 0.012, fall + 0.012, vInfo.z);
            }
            vec3 col = mix(dark, light, sunny * 0.86);
            col = mix(col, uWash * (0.92 + sunny * 0.14), uWashed);
            vec3 cold = mix(uShade, vTone, 0.18) * 0.92;
            vec3 warm = mix(vec3(1.0), uSun, 0.4);
            col = mix(col, mix(cold, warm, sunny * 0.95), snowy * 0.92);
            col = mix(col, uWash * (0.72 + sunny * 0.16), uNight * 0.75);
            // El valle se llena de bruma: cada sierra asoma de la anterior.
            float valley = smoothstep(0.42, -0.08, vInfo.z + rough.r * 0.1);
            float haze = clamp(vInfo.y + valley * (1.0 - vInfo.y) * 0.96, 0.0, 1.0);
            // La bruma lleva el mismo resplandor que el cielo de detrás.
            float s = max(dot(normalize(vDir), uSunDir), 0.0);
            vec3 air = mix(uLow, uSun, (pow(s, 6.0) * 0.28 + pow(s, 48.0) * 0.4) * (1.0 - uNight * 0.6));
            gl_FragColor = vec4(mix(col, air, haze), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.renderOrder = -8;
    this.mesh.frustumCulled = false;
  }

  update(mood: Mood, camera: THREE.Camera, sunDirection: THREE.Vector3, turn: number, washed = 0): void {
    this.uniforms.uSunDir.value.copy(sunDirection);
    this.mesh.position.copy(camera.position);
    this.mesh.rotation.y = turn;
    const u = this.uniforms;
    u.uLow.value.copy(mood.skyLow);
    u.uSun.value.copy(mood.sun);
    u.uShade.value.copy(mood.shade);
    u.uWash.value.copy(mood.skyTop).lerp(mood.deep, 0.34);
    u.uWashed.value = washed;
    u.uNight.value = mood.stars;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

const WHITE = new THREE.Color('#ffffff');
const tmp = new THREE.Color();
const tmp2 = new THREE.Color();

/** Mar de niebla: un plano hasta el horizonte del que asoman las montañas. */
export class MistSea {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uLow: { value: new THREE.Color() }, uTop: { value: new THREE.Color() }, uSun: { value: new THREE.Color() },
    uTime: world.uTime, uEye: { value: new THREE.Vector3() }, uAhead: { value: 1 },
  };

  constructor(level: number) {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2400, 1500).rotateX(-Math.PI / 2).translate(0, level, -560),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms,
        depthWrite: false,
        transparent: true,
        vertexShader: `varying vec3 vP; void main() { vec4 p = modelMatrix * vec4(position, 1.0); vP = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLow, uTop, uSun, uEye; uniform float uTime; varying vec3 vP;
          ${FBM}
          void main() {
            float far = distance(vP.xz, uEye.xz);
            vec2 p = vP.xz * vec2(0.045, 0.075);
            vec2 warp = vec2(fbm(p + uTime * 0.012), fbm(p + 5.2 - uTime * 0.009));
            float n = fbm(p * 0.8 + warp * 1.6);
            float crest = smoothstep(0.36, 0.66, n);
            vec3 low = mix(uLow, uTop, 0.24);
            vec3 high = mix(mix(uLow, vec3(1.0), 0.55), uSun, 0.16);
            vec3 col = mix(low, high, crest);
            col = mix(col, uLow, smoothstep(90.0, 420.0, far));
            float edge = 1.0 - smoothstep(420.0, 700.0, far);
            gl_FragColor = vec4(col, edge);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.renderOrder = -5;
    this.mesh.frustumCulled = false;
  }

  /** Color medio de la niebla, para lo que se hunde en ella. */
  tint(out: THREE.Vector3): void {
    const { uLow, uTop, uSun } = this.uniforms;
    const high = tmp.copy(uLow.value).lerp(WHITE, 0.55).lerp(uSun.value, 0.16);
    screen(tmp2.copy(uLow.value).lerp(uTop.value, 0.24).lerp(high, 0.62), out);
  }

  update(mood: Mood, eye: THREE.Vector3): void {
    this.mesh.position.x = eye.x;
    this.uniforms.uLow.value.copy(mood.skyLow);
    this.uniforms.uTop.value.copy(mood.skyTop);
    this.uniforms.uSun.value.copy(mood.sun);
    this.uniforms.uEye.value.copy(eye);
  }
}

/** Hojas, nieve, polen o polvo. Se mueve entero en la tarjeta gráfica. */
export function drift(biome: Biome, pixelScale: { value: number }): THREE.Points | null {
  if (!biome.drift) return null;
  const { kind, colors, count } = biome.drift;
  const random = rng(5);
  const position = new Float32Array(count * 3);
  const tone = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    position.set([random() * 30, random() * 12, random() * 30], i * 3);
    c.set(colors[Math.floor(random() * colors.length)]!).toArray(tone, i * 3);
    seed[i] = random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('tone', new THREE.BufferAttribute(tone, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const [fall, wind, size] = { leaves: [0.55, 0.5, 0.1], snow: [0.8, 0.35, 0.05], pollen: [-0.05, 0.14, 0.028], dust: [0.02, 1, 0.032] }[kind]!;
  const points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      transparent: kind === 'pollen' || kind === 'dust',
      depthWrite: false,
      uniforms: { uTime: world.uTime, uFocus: world.uFocus, uScale: pixelScale, uFade: { value: kind === 'dust' ? 0.45 : 0.75 } },
      vertexShader: /* glsl */ `
        attribute vec3 tone; attribute float seed; uniform float uTime, uScale; uniform vec3 uFocus;
        varying vec3 vTone; varying float vSpin;
        void main() {
          vec3 box = vec3(30.0, 12.0, 30.0);
          vec3 p = position;
          p.y -= uTime * ${fall!.toFixed(2)} * (0.7 + seed * 0.6);
          p.x += uTime * ${wind!.toFixed(2)} * (0.6 + seed * 0.8) + sin(uTime * (0.8 + seed) + seed * 40.0) * 0.5;
          p.z += cos(uTime * (0.6 + seed) + seed * 70.0) * 0.5;
          p = mod(p - uFocus, box) - box * 0.5 + uFocus + vec3(0.0, 4.6, 0.0);
          vTone = tone;
          vSpin = uTime * (1.0 + seed * 2.0) + seed * 6.28;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = ${size!.toFixed(3)} * (0.7 + seed * 0.7) * uScale / max(-mv.z, 6.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uFade; varying vec3 vTone; varying float vSpin;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          ${
            kind === 'leaves'
              ? `float s = sin(vSpin), k = cos(vSpin);
                 q = mat2(k, -s, s, k) * q;
                 q.x *= 1.5 + abs(sin(vSpin * 0.7)) * 2.2;
                 if (abs(q.x) + abs(q.y) * 0.85 > 0.4) discard;`
              : 'if (dot(q, q) > 0.24) discard;'
          }
          gl_FragColor = vec4(vTone, uFade);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 5;
  return points;
}

/** Bandada: cada pájaro son dos alas que aletean. */
export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private readonly count = 7;

  constructor(color: string) {
    const geo = new THREE.BufferGeometry();
    const wing = (x: number) => [0, 0, 0.32, 0, 0, -0.26, x * 1.15, 0, -0.28];
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...wing(1), ...wing(-1)], 3));
    this.mesh = new THREE.InstancedMesh(
      geo,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uTime: world.uTime, uColor: { value: new THREE.Color(color) } },
        vertexShader: /* glsl */ `
          uniform float uTime;
          void main() {
            vec3 p = position;
            float id = float(gl_InstanceID);
            float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.5 + id * 1.9));
            p.y += abs(p.x) * (0.25 + sin(uTime * 8.0 + id * 2.0) * 0.75 * glide);
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 1.0);
          #include <colorspace_fragment>
        }`,
      }),
      this.count,
    );
    this.mesh.frustumCulled = false;
  }

  update(time: number, center: THREE.Vector3): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    for (let i = 0; i < this.count; i++) {
      const a = time * 0.11 + i * 0.16 + (i % 2) * 0.09;
      const r = 26 + (i % 3) * 3.5 + Math.sin(time * 0.2 + i) * 2;
      p.set(center.x + Math.cos(a) * r, center.y + 13 + (i % 4) * 1.3 + Math.sin(time * 0.5 + i) * 0.7, center.z + Math.sin(a) * r);
      q.setFromEuler(e.set(0, -a, 0.25, 'YXZ'));
      this.mesh.setMatrixAt(i, m.compose(p, q, one));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
