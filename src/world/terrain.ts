/** La forma del camino y del suelo que lo rodea. */
import * as THREE from 'three';
import type { Route } from '../../shared/routes.ts';
import { elevationAt, routeLength, stopDistances } from '../../shared/timeline.ts';
import type { Biome } from './biomes.ts';
import { landmark } from './landmarks.ts';
import type { Landmark } from './landmarks.ts';
import { lerp, noise, smooth } from './math.ts';
import { BEND_PARS, PRINT_PARS, ramp, world } from './toon.ts';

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

const NOISE = /* glsl */ `
float cell(vec2 p) {
  p.y = mod(p.y, 96.0);
  p = fract(p * vec2(0.1231, 0.4567) + 0.17);
  p += dot(p, p.yx + 33.33);
  return fract((p.x + p.y) * p.x * 17.0);
}
float vnoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(cell(i), cell(i + vec2(1, 0)), f.x), mix(cell(i + vec2(0, 1)), cell(i + vec2(1, 1)), f.x), f.y);
}
`;

export function groundMaterial(biome: Biome) {
  const uniforms = {
    uPatch: { value: new THREE.Color(biome.patch[0]) },
    uRock: { value: new THREE.Color(biome.rock) },
    uRock2: { value: new THREE.Color(biome.rock2) },
    uEdge: { value: new THREE.Color(biome.edge) },
    uPath: { value: new THREE.Color(biome.path) },
    uStrata: { value: biome.strata ? 1 : 0 },
    uSea: { value: biome.sea ? biome.sea.level : -1e5 },
  };
  const material = new THREE.MeshToonMaterial({ vertexColors: true, gradientMap: ramp });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND_PARS}\nattribute vec4 info; varying vec4 vInfo; varying float vUp;`)
      .replace(
        '#include <project_vertex>',
        /* glsl */ `
        vInfo = info;
        vUp = normal.y;
        vec4 mvPosition = viewMatrix * bendWorld(modelMatrix * vec4(transformed, 1.0));
        gl_Position = projectionMatrix * mvPosition;`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\nuniform vec3 uPatch, uRock, uRock2, uEdge, uPath; uniform float uStrata, uSea, uTime;\n${PRINT_PARS}
        varying vec4 vInfo; varying float vUp;\n${NOISE}`,
      )
      .replace(
        '#include <color_fragment>',
        /* glsl */ `
        #include <color_fragment>
        {
          vec2 q = vInfo.xy;
          float broad = vnoise(q * 0.055);
          float wide = vnoise(q * 0.21);
          float fine = vnoise(q * 0.85);
          float dab = vnoise(q * vec2(3.1, 2.3));
          // Aguadas anchas que se funden; el pincel solo se nota en los bordes.
          float n = broad * 0.5 + wide * 0.32 + fine * 0.18;
          diffuseColor.rgb = mix(diffuseColor.rgb, uPatch, smoothstep(0.47, 0.54, n + (dab - 0.5) * 0.16) * 0.7);
          diffuseColor.rgb *= 0.95 + 0.1 * dab;
          // La roca aparece donde la ladera se empina.
          float layers = smoothstep(0.35, 0.65, abs(fract(vInfo.w * 0.33 + wide * 0.45) - 0.5) * 2.0);
          float slabs = smoothstep(0.42, 0.62, vnoise(q * vec2(0.7, 0.32) + vec2(vInfo.w * 0.5, 0.0)));
          vec3 rock = mix(uRock, uRock2, mix(slabs, layers, uStrata)) * (0.92 + 0.14 * dab);
          diffuseColor.rgb = mix(diffuseColor.rgb, rock, smoothstep(0.83, 0.74, vUp + (fine - 0.5) * 0.2 + (dab - 0.5) * 0.08));
          // El camino: tierra pisada, con la orilla comida por la hierba.
          float away = abs(q.x + (wide - 0.5) * 0.5) + (fine - 0.5) * 0.42 + (dab - 0.5) * 0.3;
          vec3 dirt = mix(uPath, uEdge, smoothstep(0.55, 0.95, away) * 0.45 + step(0.8, vnoise(q * 5.5)) * 0.22 + (wide - 0.5) * 0.3);
          diffuseColor.rgb = mix(dirt, diffuseColor.rgb, smoothstep(0.98, 1.16, away));
          float shore = vInfo.w - uSea;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0), smoothstep(0.5, 0.3, shore - 0.3 * sin(uTime * 0.8 + wide * 11.0)) * step(-900.0, uSea) * 0.9);
        }`,
      )
      .replace('#include <fog_fragment>', 'gl_FragColor.rgb = printed(gl_FragColor.rgb);\n#include <fog_fragment>');
  };
  material.customProgramCacheKey = () => 'ground';
  return { material, uniforms };
}

/** Agua de dibujo: un color, otro más claro y destellos que se deslizan. */
export function waterMaterial(color: string, light: string, fog: THREE.Fog, offset: { value: THREE.Vector2 }, reach = 0): THREE.ShaderMaterial {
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
    },
    vertexShader: /* glsl */ `
      ${BEND_PARS}
      uniform vec2 uOffset; varying vec2 vP, vLocal; varying float vDepth;
      void main() {
        vec4 p = modelMatrix * vec4(position, 1.0);
        vP = p.xz + uOffset;
        vLocal = position.xz;
        p.y += sin(uTime * 1.1 + p.x * 0.25) * 0.05;
        vec4 mv = viewMatrix * bendWorld(p);
        vDepth = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, uNear, uFar, uSunlit, uReach; uniform vec3 uColor, uLight, uFog;
      varying vec2 vP, vLocal; varying float vDepth;
      ${NOISE}
      void main() {
        vec2 p = vP;
        float a = vnoise(p * vec2(0.06, 0.16) + vec2(uTime * 0.03, uTime * 0.02));
        float b = vnoise(p * vec2(0.28, 1.1) + vec2(-uTime * 0.12, uTime * 0.06));
        float c = vnoise(p * vec2(0.5, 2.6) + vec2(uTime * 0.2, a * 3.0));
        vec3 col = mix(uColor, uLight, smoothstep(0.3, 0.8, a) * 0.35 + smoothstep(8.0, 90.0, vDepth) * 0.3);
        col = mix(col, uLight, smoothstep(0.62, 0.74, b * 0.65 + a * 0.35) * 0.5);
        col = mix(col, vec3(1.0, 0.98, 0.93), smoothstep(0.84, 0.9, c * 0.7 + b * 0.3) * 0.8);
        col *= uSunlit;
        col = mix(col, uFog, smoothstep(uNear, uFar * 1.3, vDepth) * 0.6);
        // En el menú el agua se deshace en la niebla.
        float edge = uReach > 0.0 ? 1.0 - smoothstep(0.62, 0.98, length(vLocal) / uReach + (a - 0.5) * 0.3) : 1.0;
        gl_FragColor = vec4(col, edge);
        #include <colorspace_fragment>
      }`,
  });
}
