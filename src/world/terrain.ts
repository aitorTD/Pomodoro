/** La forma del camino y del suelo que lo rodea. */
import * as THREE from 'three';
import type { Route } from '../../shared/routes.ts';
import { elevationAt, routeLength, stopDistances } from '../../shared/timeline.ts';
import type { Biome } from './biomes.ts';
import { landmark } from './landmarks.ts';
import type { Landmark } from './landmarks.ts';
import { lerp, noise, smooth } from './math.ts';
import { brush } from './brush.ts';
import { BEND_PARS, edgePars, PRINT_PARS, ramp, world } from './toon.ts';

export interface Halt {
  s: number;
  side: 1 | -1;
  mark: Landmark;
  scenic: boolean;
}

/**
 * Geometría del recorrido como funciones de `s` (metros desde la salida) y
 * `u` (metros a la derecha del camino). El senderista avanza hacia -z.
 */
export class Trail {
  readonly route: Route;
  readonly biome: Biome;
  readonly length: number;
  readonly halts: Halt[];
  private readonly seed: number;
  private readonly summit: boolean;

  constructor(route: Route, biome: Biome) {
    this.route = route;
    this.biome = biome;
    this.length = routeLength(route);
    this.seed = route.id.length * 17 + route.stops.length * 5;
    this.summit = route.id === 'cumbre';
    const distances = stopDistances(route);
    this.halts = route.stops.map((stop, i) => ({
      s: distances[i]!,
      side: stop.kind === 'mirador' ? 1 : ((-biome.camSide) as 1 | -1),
      mark: landmark(stop.kind),
      scenic: stop.kind === 'mirador',
    }));
  }

  /** Serpenteo lateral del camino. */
  cx(s: number): number {
    const k = this.seed;
    return 6.5 * Math.sin(s / 41 + k) + 3.6 * Math.sin(s / 23 + k * 2) + 14 * Math.sin(s / 170 + k * 3);
  }

  /** Rumbo en radianes: el ángulo de giro de un objeto que mira camino adelante. */
  heading(s: number): number {
    return Math.atan2((this.cx(s + 0.6) - this.cx(s - 0.6)) / 1.2, -1);
  }

  nearest(s: number): Halt {
    let best = this.halts[0]!;
    for (const h of this.halts) if (Math.abs(h.s - s) < Math.abs(best.s - s)) best = h;
    return best;
  }

  private elevation(s: number): number {
    const y = elevationAt(this.route, s / this.length);
    // En la costa se rebajan los acantilados para que el mar quede siempre a la vista.
    return this.biome.sea ? this.biome.sea.level + 3 + (y - 14) * 0.05 : y;
  }

  /** Altura del camino. Se aplana al llegar a cada parada. */
  level(s: number): number {
    const raw = this.elevation(s);
    const halt = this.nearest(s);
    const d = Math.abs(s - halt.s);
    let y = raw;
    if (d < 24) y = lerp(this.elevation(halt.s), raw, smooth(10, 24, d));
    y += (noise(s / 17, this.seed) * 0.7) * smooth(10, 26, d) * smooth(0, 14, s);
    if (this.summit) y -= smooth(10, 75, s - this.length) * 55;
    return y;
  }

  /** Lo que sube o baja el terreno respecto al camino. */
  relief(s: number, u: number, halt = this.nearest(s)): number {
    const a = Math.abs(u);
    if (a < 1.4) return 0;
    let r = this.biome.relief(s, u);
    const { sea } = this.biome;
    if (sea && u > 0) {
      // El acantilado cae hasta el fondo del mar.
      const lip = lerp(7.2, 11.6, smooth(30, 13, Math.abs(s - halt.s))) + noise(s / 9, 4) * 1.3 + noise(s / 31, 8) * 1.5;
      r -= smooth(4.5, lip, u) * 1.5;
      const k = smooth(lip, lip + 4, u);
      if (k > 0) r = lerp(r, sea.level - 4 - this.level(s), k);
    }
    const ds = Math.abs(s - halt.s);
    if (this.summit) {
      const k = smooth(95, 24, Math.abs(s - this.length));
      if (k > 0) r = lerp(r, -smooth(8, 55, a) * 46, k);
    }
    if (ds < 44) {
      const x = u * halt.side;
      if (halt.scenic && !sea && x > 0) {
        r = lerp(r, -smooth(8.6, 50, x) * 26, smooth(42, 16, ds));
      }
      const { basin } = halt.mark;
      if (basin) {
        const d = Math.hypot(x - basin.x, s - halt.s);
        r = lerp(r, 0, smooth(basin.r + 13, basin.r + 2, d));
        r -= smooth(basin.r, basin.r - 6, d) * 3.2;
      }
      const reach = sea && x > 0 ? 8.4 : 12.5;
      const flat = x > 0 ? smooth(reach + 5, reach, x) : smooth(9, 4, -x);
      if (!basin || x < 0) r = lerp(r, 0, smooth(21, 11, ds) * flat);
    }
    return r;
  }

  height(s: number, u: number): number {
    return this.level(s) + this.relief(s, u);
  }

  /** Lugar en el mundo (sin restar el origen flotante). */
  point(s: number, u: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(this.cx(s) + u, this.height(s, u), -s);
  }
}

/** Longitud de cada trozo de terreno. */
export const CHUNK = 24;
const ROWS = 17;
const STEP = CHUNK / (ROWS - 1);
const OUTER = [92, 74, 60, 49, 40, 33, 27.5, 23, 19.5, 17, 15, 13.2, 11.5, 9.6, 7.8, 6.2, 4.8, 3.6, 2.6, 1.85];
const N = OUTER.length;
const COLS = N * 2 + 9;
const BORDER = 0.14;
/** El dibujo del suelo se repite cada tantos metros sin que se note la junta. */
const PATTERN = 480;

const indices = (() => {
  const list: number[] = [];
  // Entre estas columnas no hay ancho: solo cambia el color, y así el borde queda nítido.
  const seams = new Set([N, N + 2, N + 5, N + 7]);
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      if (seams.has(c)) continue;
      const a = r * COLS + c;
      list.push(a, a + 1, a + COLS, a + 1, a + COLS + 1, a + COLS);
    }
  }
  return new THREE.BufferAttribute(new Uint16Array(list), 1);
})();

const heights = new Float32Array((ROWS + 2) * COLS);
const lateral = new Float32Array((ROWS + 2) * COLS);
const levels = new Float32Array(ROWS + 2);

/** Un trozo de suelo que se reutiliza: al quedar atrás se rellena con el siguiente. */
export class GroundChunk {
  readonly mesh: THREE.Mesh;
  private readonly position = new THREE.BufferAttribute(new Float32Array(ROWS * COLS * 3), 3);
  private readonly normal = new THREE.BufferAttribute(new Float32Array(ROWS * COLS * 3), 3);
  private readonly color = new THREE.BufferAttribute(new Float32Array(ROWS * COLS * 3), 3);
  private readonly info = new THREE.BufferAttribute(new Float32Array(ROWS * COLS * 4), 4);

  constructor(material: THREE.Material) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', this.position);
    geo.setAttribute('normal', this.normal);
    geo.setAttribute('color', this.color);
    geo.setAttribute('info', this.info);
    geo.setIndex(indices);
    this.mesh = new THREE.Mesh(geo, material);
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
  }

  /** Devuelve el origen del trozo en coordenadas absolutas. */
  fill(trail: Trail, index: number, out: THREE.Vector3): THREE.Vector3 {
    const start = index * CHUNK;
    const { biome } = trail;
    const progress = Math.min(Math.max(start / trail.length, 0), 1);
    out.set(trail.cx(start), trail.level(start), -start);

    for (let r = 0; r < ROWS + 2; r++) {
      const s = start + (r - 1) * STEP;
      const halt = trail.nearest(s);
      const level = (levels[r] = trail.level(s));
      const wl = 1.04 + noise(s * 0.45, 1) * 0.17;
      const wr = 1.04 + noise(s * 0.45, 9) * 0.17;
      const row = r * COLS;
      for (let i = 0; i < N; i++) {
        const u = OUTER[i]!;
        lateral[row + i] = -u;
        heights[row + i] = level + trail.relief(s, -u, halt);
        const j = COLS - 1 - i;
        lateral[row + j] = u;
        heights[row + j] = level + trail.relief(s, u, halt);
      }
      const inner = [-wl - BORDER, -wl - BORDER, -wl, -wl, 0, wr, wr, wr + BORDER, wr + BORDER];
      for (let i = 0; i < 9; i++) {
        lateral[row + N + i] = inner[i]!;
        heights[row + N + i] = level - (i >= 2 && i <= 6 ? 0.07 : 0);
      }
    }

    const ground = tone(biome.ground, progress, a1);
    const strataFrom = biome.sea ? 0 : null;
    for (let r = 0; r < ROWS; r++) {
      const s = start + r * STEP;
      const shift = trail.cx(s) - out.x;
      const bend = (trail.cx(s + STEP) - trail.cx(s - STEP)) / (2 * STEP);
      for (let c = 0; c < COLS; c++) {
        const k = r * COLS + c;
        const g = (r + 1) * COLS + c;
        const u = lateral[g]!;
        const y = heights[g]!;
        this.position.setXYZ(k, shift + u, y - out.y, -(s - start));

        const inPath = c >= N && c < N + 9;
        const left = c > 0 ? g - 1 : g;
        const right = c < COLS - 1 ? g + 1 : g;
        const du = inPath ? 0 : (heights[right]! - heights[left]!) / (lateral[right]! - lateral[left]! || 1);
        const along = (heights[g + COLS]! - heights[g - COLS]!) / (2 * STEP);
        // Derivadas en coordenadas del mundo: x = cx(s) + u, z = -s.
        const nx = -du;
        const nz = along - du * bend;
        const len = 1 / Math.hypot(nx, 1, nz);
        this.normal.setXYZ(k, nx * len, len, nz * len);

        this.color.setXYZ(k, ground.r, ground.g, ground.b);
        this.info.setXYZW(
          k,
          u,
          (((start % PATTERN) + PATTERN) % PATTERN) + (s - start),
          0,
          strataFrom === null ? y - levels[r + 1]! : y,
        );
      }
    }
    for (const attribute of [this.position, this.normal, this.color, this.info]) attribute.needsUpdate = true;
    return out;
  }

  dispose(): void {
    // El índice es común a todos los trozos.
    this.mesh.geometry.setIndex(null);
    this.mesh.geometry.dispose();
  }
}

const a1 = new THREE.Color();
const t1 = new THREE.Color();

export const tone = ([from, to]: [string, string], t: number, out: THREE.Color) =>
  out.set(from).lerp(t1.set(to), smooth(0.25, 0.75, t));

/** Con `globe`, el mismo prado sobre el planeta del vestidor: todo es llano y el horizonte se pierde en la niebla. */
export function groundMaterial(biome: Biome, globe = false) {
  const rgb = (hex: string) => ({ value: new THREE.Color(hex) });
  const uniforms = {
    uPatch: rgb(biome.patch[0]),
    uRock: rgb(biome.rock),
    uRock2: rgb(biome.rock2),
    uEdge: rgb(biome.edge),
    uPath: rgb(biome.path),
    uStrata: { value: biome.strata ? 1 : 0 },
    uSea: { value: biome.sea ? biome.sea.level : -1e5 },
    /** Cuánta nieve hay en el suelo, de 0 a 1. */
    uSnow: { value: 0 },
  };
  const material = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
  material.onBeforeCompile = (shader) => {
    world.uBrush.value ??= brush();
    Object.assign(shader.uniforms, world, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND_PARS}\nattribute vec4 info; varying vec4 vInfo; varying float vUp, vFar;`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vInfo = info;
        vUp = ${globe ? '1.0' : 'normal.y'};
        vec4 bent = modelMatrix * vec4(transformed, 1.0);
        vSun = underClouds(bent.xz);
        vec4 mvPosition = viewMatrix * bendWorld(bent);
        vFar = -mvPosition.z;
        gl_Position = projectionMatrix * mvPosition;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <gradientmap_pars_fragment>', edgePars())
      .replace(
        '#include <common>',
        `#include <common>\nuniform vec3 uPatch, uRock, uRock2, uEdge, uPath; uniform float uStrata, uSea, uSnow, uTime; uniform sampler2D uBrush;\n${PRINT_PARS}
        varying vec4 vInfo; varying float vUp, vSun, vFar; float gEdge = 0.0, gSoft = 0.0;`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        {
          // Repeticiones que casan con el dibujo de 480 m: 1/60, 1/15, 1/5, 1/1,5 y 1/0,8.
          vec2 q = vInfo.xy;
          vec4 broad = texture2D(uBrush, q / 60.0) - 0.5;
          vec4 wide = texture2D(uBrush, q.yx / 15.0 + 0.3) - 0.5;
          vec4 fine = texture2D(uBrush, q / 5.0) - 0.5;
          vec4 dab = texture2D(uBrush, q / 1.5) - 0.5;
          vec4 tiny = texture2D(uBrush, q / 0.8) - 0.5;
          float close = smoothstep(42.0, 9.0, vFar);
          gEdge = fine.r * 0.05;

          // Prado: aguada de fondo y pinceladas cortas encima, unas claras y otras oscuras.
          vec3 field = diffuseColor.rgb;
          float n = broad.r * 0.9 + wide.r * 0.55 + fine.b * 0.35 + dab.b * 0.16;
          field = mix(field, uPatch, smoothstep(-0.02, 0.08, n) * 0.46);
          vec3 sunlit = field * 1.15 + vec3(0.035, 0.028, 0.0);
          vec3 shady = field * vec3(0.84, 0.88, 0.9);
          field = mix(field, sunlit, smoothstep(0.1, 0.2, wide.b * 0.6 + fine.r * 0.7) * 0.75);
          field = mix(field, shady, smoothstep(0.12, 0.2, -fine.r * 0.65 - dab.b * 0.4 - wide.r * 0.3) * 0.6);
          float strokes = texture2D(uBrush, vec2(q.x / 1.25 + fine.r * 0.35, q.y / 2.0)).g - 0.5;
          field *= 1.0 + (strokes * 0.3 + tiny.b * 0.2) * close;
          // Nieve: primero ventisqueros sueltos, luego un manto con lomas azuladas.
          float cover = uSnow * 1.5 - 0.62 + wide.r * 0.8 + broad.b * 0.4 + fine.r * 0.22;
          float snowed = smoothstep(0.0, 0.07, cover);
          vec3 white = mix(vec3(0.95, 0.975, 1.0), vec3(0.74, 0.83, 0.95), smoothstep(0.02, 0.24, broad.r * 0.7 + wide.b * 0.5) * 0.55 + smoothstep(0.14, 0.03, cover) * 0.4);
          white *= 1.0 + step(0.34, tiny.b) * 0.1 * close;
          field = mix(field, white, snowed);

          // La roca aflora donde la ladera se empina: repisas claras, caras oscuras y grietas.
          float up = vUp + fine.r * 0.12 + dab.b * 0.05;
          float bare = smoothstep(0.835, 0.78, up);
          float h = vInfo.w;
          vec4 wall = texture2D(uBrush, vec2(q.y / 6.0, h * 0.11 + fine.r * 0.12)) - 0.5;
          vec4 face = texture2D(uBrush, vec2(q.y / 2.5 + fine.r * 0.1, h * 0.26)) - 0.5;
          float layer = h * 0.42 + wide.r * 0.9 + wall.r * 0.35;
          float bed = fract(layer);
          float tilt = mix(smoothstep(-0.04, 0.06, wall.r + face.b * 0.3), step(0.45, fract(floor(layer) * 0.61 + 0.2)), uStrata);
          vec3 rock = mix(uRock, uRock2, tilt * 0.8 + 0.1);
          rock *= 1.0 + smoothstep(0.86, 1.0, bed) * 0.2 - smoothstep(0.12, 0.0, bed) * 0.28;
          rock *= 1.0 + face.r * 0.24 + face.b * 0.16 + dab.b * 0.08;
          rock *= 1.0 - smoothstep(0.12, 0.3, -face.a) * mix(0.26, 0.07, uStrata) * smoothstep(90.0, 20.0, vFar);
          // Chorreras por donde baja el agua en las paredes de tierra.
          float runs = texture2D(uBrush, vec2(q.y / 5.0 + fine.r * 0.06, h * 0.03)).g - 0.5;
          rock *= 1.0 + (runs * 0.34 - smoothstep(0.1, 0.24, -runs) * 0.12) * uStrata;
          // Hierba que trepa por las repisas.
          rock = mix(rock, field, smoothstep(0.1, 0.2, wide.b * 0.5 + face.r * 0.6 + (up - 0.7) * 0.8 + snowed * 0.1) * (0.75 - uStrata * 0.45));
          diffuseColor.rgb = mix(field * (1.0 - smoothstep(0.02, 0.07, abs(up - 0.835) < 0.05 ? 0.05 - abs(up - 0.835) : 0.0) * 0.12), rock, bare);

          // El camino: tierra pisada por el centro, piedrecillas y la orilla comida por la hierba.
          float away = abs(q.x + wide.r * 0.5) + fine.r * 0.42 + dab.b * 0.2 + strokes * 0.1 * close;
          float path = smoothstep(1.17, 1.05, away);
          if (path > 0.0) {
            vec3 dirt = mix(uPath, uEdge, smoothstep(0.55, 1.05, away + dab.r * 0.2) * 0.5);
            dirt = mix(dirt, uPath * 1.07, smoothstep(0.42, 0.18, abs(q.x + wide.r * 0.35)) * 0.6);
            dirt *= 1.0 + fine.r * 0.22 + smoothstep(0.02, 0.12, dab.r) * 0.06 + tiny.b * 0.16 * close;
            // Cada china tiene su lado al sol y su sombrita.
            vec2 g = vec2(q.x / 1.25, q.y / 1.25);
            float a = texture2D(uBrush, g + 0.21).b;
            float b = texture2D(uBrush, g + vec2(0.214, 0.206)).b;
            float stone = smoothstep(0.7, 0.735, a) * close;
            float below = smoothstep(0.69, 0.73, texture2D(uBrush, g + vec2(0.202, 0.219)).b) * close;
            dirt *= 1.0 - below * 0.24;
            dirt = mix(dirt, mix(uEdge, uRock2, 0.6) * (1.12 + clamp((a - b) * 5.0, -0.25, 0.3)), stone * 0.85);
            dirt = mix(dirt, white, smoothstep(0.0, 0.1, cover - 0.25 + smoothstep(0.3, 1.1, away) * 0.4) * 0.9);
            diffuseColor.rgb = mix(diffuseColor.rgb, dirt, path);
          }
          // La hierba da sombra a la orilla.
          diffuseColor.rgb *= 1.0 - smoothstep(0.09, 0.0, abs(away - 1.13)) * 0.18 * (1.0 - uSnow * 0.7);

          float shore = vInfo.w - uSea;
          if (uSea > -900.0 && shore < 1.8) {
            // Cala: arena mojada, y dos lenguas de espuma que van y vienen.
            diffuseColor.rgb = mix(diffuseColor.rgb, uEdge * 0.85, smoothstep(1.3, 0.5, shore + fine.r * 0.5) * 0.7);
            float wave = 0.34 * sin(uTime * 0.7 + wide.r * 14.0);
            float foam = smoothstep(0.62, 0.42, shore - wave + dab.r * 0.4) + smoothstep(0.1, 0.02, abs(shore - 0.75 - wave * 1.2 + fine.r * 0.4)) * 0.6;
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), clamp(foam, 0.0, 1.0) * 0.92);
          }
        }`,
      )
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directDiffuse *= vSun;')
      .replace('#include <fog_fragment>', `gl_FragColor.rgb = printed(gl_FragColor.rgb);\n#include <fog_fragment>${globe ? '\ngl_FragColor.rgb = misted(gl_FragColor.rgb);' : ''}`);
  };
  material.customProgramCacheKey = () => `ground:${globe}`;
  return { material, uniforms };
}

/**
 * Agua de dibujo: el fondo y el cielo según el ángulo, pinceladas tumbadas que
 * se deslizan, el reguero del sol y, en lagos y pilas, la orilla con su onda.
 */
export function waterMaterial(color: string, light: string, fog: THREE.Fog, offset: { value: THREE.Vector2 }, { reach = 0, rim = 0, calm = 0 } = {}): THREE.ShaderMaterial {
  world.uBrush.value ??= brush();
  return new THREE.ShaderMaterial({
    transparent: reach > 0,
    uniforms: {
      ...world,
      uColor: { value: new THREE.Color(color) },
      uLight: { value: new THREE.Color(light) },
      uFog: { value: fog.color },
      uNear: { value: fog.near },
      uFar: { value: fog.far },
      uOffset: offset,
      uSunlit: { value: 1 },
      uReach: { value: reach },
      uRim: { value: rim },
      uSunDir: { value: new THREE.Vector3(0.6, 0.5, -0.6) },
      uSun: { value: new THREE.Color('#ffe9c4') },
      uSky: { value: new THREE.Color(light) },
    },
    vertexShader: /* glsl */ `
      ${BEND_PARS}
      uniform vec2 uOffset; varying vec2 vP, vLocal; varying float vDepth; varying vec3 vRay;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vP = p.xz + uOffset;
        vLocal = position.xz;
        vSun = underClouds(p.xz);
        p.y += ${calm ? '0.0' : 'sin(uTime * 1.1 + p.x * 0.25) * 0.05 + sin(uTime * 0.7 + p.z * 0.17) * 0.04'};
        p = bendWorld(p);
        vRay = p.xyz - cameraPosition;
        vec4 mv = viewMatrix * p;
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNear, uFar, uSunlit, uReach, uRim; uniform vec3 uColor, uLight, uFog, uSunDir, uSun, uSky;
      uniform sampler2D uBrush;
      varying vec2 vP, vLocal; varying float vDepth, vSun; varying vec3 vRay;
      void main() {
        vec2 p = vP;
        vec3 ray = normalize(vRay);
        vec4 swell = texture2D(uBrush, p * vec2(0.012, 0.03) + uTime * vec2(0.004, 0.003)) - 0.5;
        vec2 slip = vec2(swell.r, swell.b) * 0.05;
        float a = texture2D(uBrush, p * vec2(0.045, 0.16) + slip + uTime * vec2(0.012, -0.018)).r - 0.5;
        float b = texture2D(uBrush, p * vec2(0.03, 0.115) - slip + uTime * vec2(-0.016, 0.011)).r - 0.5;
        float ripple = a + b;
        float glance = pow(1.0 - clamp(-ray.y, 0.0, 1.0), 3.0);
        vec3 deep = uColor * mix(vec3(0.74, 0.86, 0.94), vec3(1.05), smoothstep(-0.2, 0.2, swell.r));
        vec3 col = mix(deep, mix(uLight, uSky, 0.45), clamp(glance * 0.8 + 0.06, 0.0, 0.85));
        // Lomos de ola: cara clara, cara oscura y un hilo de luz en la cresta.
        col = mix(col, uColor * 0.8, smoothstep(0.05, 0.17, -ripple) * 0.4);
        col = mix(col, mix(uLight, uSky, 0.3), smoothstep(0.08, 0.17, ripple) * 0.55);
        float fleck = texture2D(uBrush, p * vec2(0.09, 0.42) + slip * 2.0 + uTime * vec2(-0.02, 0.02)).r - 0.5;
        float crest = smoothstep(0.32, 0.4, ripple * 0.55 + fleck * 0.75);
        col = mix(col, vec3(1.0, 0.99, 0.95), crest * 0.75);
        // Reguero del sol.
        vec3 mirror = normalize(vec3(ray.x + a * 0.22, -ray.y, ray.z + b * 0.22));
        float glitter = pow(max(dot(mirror, uSunDir), 0.0), 60.0);
        col += uSun * smoothstep(0.25, 0.6, glitter + ripple * 0.7 * step(0.02, glitter)) * 0.55 * uSunlit;
        if (uRim > 0.0) {
          // Orilla: fondo que clarea y dos ondas que se acercan.
          float edge = uRim - length(vLocal) + ripple * 0.5;
          col = mix(mix(col, uLight, 0.35), col, smoothstep(0.0, uRim * 0.28, edge));
          float lap = fract(edge * 1.1 / max(1.0, uRim * 0.12) + uTime * 0.16);
          col = mix(col, vec3(1.0, 0.99, 0.95), smoothstep(0.86, 0.93, lap) * smoothstep(1.0, 0.95, lap) * smoothstep(uRim * 0.2, 0.0, edge) * 0.7);
          col = mix(col, vec3(1.0, 0.99, 0.95), smoothstep(0.14, 0.05, edge) * 0.75);
        }
        col *= uSunlit * (0.72 + 0.28 * vSun);
        col = mix(col, uFog, smoothstep(uNear, uFar * 1.3, vDepth) * 0.6);
        // En el menú el agua se deshace en la niebla.
        float edge = uReach > 0.0 ? 1.0 - smoothstep(0.62, 0.98, length(vLocal) / uReach + swell.r * 0.3) : 1.0;
        gl_FragColor = vec4(col, edge);
        #include <colorspace_fragment>
      }`,
  });
}
