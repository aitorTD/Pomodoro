/** El menú: cada ruta es una isla que flota sobre el mar de nubes. */
import * as THREE from 'three';
import { ROUTES } from '../../shared/routes.ts';
import type { Route, RouteId } from '../../shared/routes.ts';
import { CloudSea, Mood, Sky } from './backdrop.ts';
import { BIOMES } from './biomes.ts';
import { Dog } from './dog.ts';
import { Hiker } from './hiker.ts';
import { landmark } from './landmarks.ts';
import { clamp, damp, lerp, noise, rng, smooth, TAU } from './math.ts';
import { BLAZE_COLOR, propGeometry, SWAY, TINT_FROM } from './props.ts';
import type { PropName } from './props.ts';
import { drawn, flat, ramp, Stamps, world } from './toon.ts';
import { waterMaterial } from './terrain.ts';

const SPACING = 34;

interface IslandPlan {
  radius: number;
  height: (x: number, z: number) => number;
  /** Trazado del camino, de la orilla a la meta. */
  path: [number, number][];
  /** Dónde va el lugar de llegada y qué punto de su modelo queda ahí. */
  goal: { at: [number, number]; anchor: [number, number]; yaw: number; scale: number };
  snowline?: number;
  sea?: number;
  lake?: { at: [number, number]; r: number; y: number };
  plants: [PropName, number, number, string[]?][];
  /** Altura a la que apunta la cámara. */
  focus: number;
}

const hump = (x: number, z: number, cx: number, cz: number, r: number, h: number) =>
  h * smooth(r, 0, Math.hypot(x - cx, z - cz));

const PLANS: Record<RouteId, IslandPlan> = {
  fuente: {
    radius: 8,
    focus: 1.4,
    height: (x, z) => 0.5 + hump(x, z, -3, -4, 7, 1.9) + hump(x, z, 4, -3, 6, 1.2) + noise(x * 0.4, z * 0.4) * 0.25,
    path: [[-4.1, 5.5], [-3.4, 3.6], [-0.4, 3.4], [2.6, 3], [3.6, 0.8], [1.6, -0.9], [-0.6, -1.6]],
    goal: { at: [-1.4, -3.3], anchor: [6, 0], yaw: Math.PI / 2, scale: 0.72 },
    plants: [
      ['roble', 11, 0.62, ['#ffffff', '#e8ffd8', '#fff6c9']], ['arbusto', 9, 0.7], ['hierba', 60, 0.9],
      ['flor', 46, 1.1, ['#ffffff', '#ff8fb1', '#ffd23f', '#b9a2ff', '#ff6b5e']], ['oveja', 5, 0.72], ['roca', 5, 0.6],
    ],
  },
  hayedo: {
    radius: 8.8,
    focus: 1.6,
    height: (x, z) => 0.5 + hump(x, z, -4, -4, 8, 2.6) + hump(x, z, 5, -4, 6.5, 3) + noise(x * 0.35 + 9, z * 0.35) * 0.35,
    path: [[4.2, 6.2], [3, 4.6], [-0.4, 4.4], [-3.8, 3.4], [-4, 1], [-1, 0.2], [2, 0], [3, -1.8], [1.4, -3]],
    goal: { at: [0.4, -4.4], anchor: [8.4, -1.2], yaw: Math.PI / 2, scale: 0.56 },
    plants: [
      ['haya', 34, 0.5, ['#f0602c', '#f8902f', '#fbbf33', '#d8412d', '#f7a63a']], ['arbustoSeco', 34, 0.7],
      ['seta', 14, 1.3], ['tronco', 3, 0.7], ['roca', 6, 0.6],
    ],
  },
  faro: {
    radius: 9.8,
    focus: 1.7,
    height: (x, z) => {
      const coast = Math.hypot((x + 0.6) / 1.12, z + 0.4) + noise(x * 0.4, z * 0.4 + 4) * 0.9;
      return lerp(-1, 1.7 + hump(x, z, 2.6, -3, 5, 1.1) + noise(x * 0.4, z * 0.4) * 0.15, smooth(7.6, 6.4, coast));
    },
    path: [[-5.4, 3.4], [-3.4, 4.2], [-1, 3.6], [1.6, 4], [4, 2.4], [3.4, 0], [0.6, 0.4], [-2.2, -0.2], [-2, -2.4], [0.6, -2.4], [2, -2.6]],
    goal: { at: [3.6, -3.6], anchor: [8.2, -1.5], yaw: Math.PI / 2, scale: 0.56 },
    sea: 0,
    plants: [
      ['pinoPiñonero', 11, 0.5], ['arbusto', 12, 0.6], ['hierba', 60, 0.8], ['flor', 24, 1, ['#ff9ecb', '#ffffff', '#ffd23f']], ['roca', 7, 0.6],
    ],
  },
  ibon: {
    radius: 10.4,
    focus: 2.6,
    height: (x, z) => {
      const crest = Math.abs(noise(x * 0.45 + 3, z * 0.45)) * 1.6;
      const base = 0.6 + hump(x, z, -5, -5.4, 8, 6.4) + hump(x, z, 4.6, -6, 7, 7.6) + smooth(6, -2, z) * 2 + noise(x * 0.4, z * 0.4) * 0.25;
      return base + crest * smooth(3, 7, base);
    },
    path: [[-5.2, 6.9], [-3.2, 6], [0.4, 6.4], [3.8, 5.6], [5.4, 3.4], [2.6, 2.4], [-1, 3], [-4.6, 2], [-5.2, -0.4], [-3.2, -1.2]],
    goal: { at: [-2.2, -0.9], anchor: [5, 0], yaw: 0, scale: 0.42 },
    snowline: 5.6,
    lake: { at: [1.4, -1.4], r: 3.1, y: 2.35 },
    plants: [['pino', 34, 0.5, ['#ffffff', '#e4fff0', '#f6ffd9']], ['roca', 16, 0.8], ['hierba', 36, 0.8], ['flor', 18, 0.9, ['#ffffff', '#8fa8ff', '#ffd23f']]],
  },
  barrancos: {
    radius: 11,
    focus: 2.2,
    height: (x, z) => {
      const n = noise(x * 0.5, z * 0.5) * 0.7;
      const a = Math.hypot(x + 6, z + 3.6) + n;
      const b = Math.hypot(x - 6.4, z + 3.2) + n;
      const c = Math.hypot(x - 0.6, z + 8.4) + n;
      const step = (d: number, r: number, h: number) => (smooth(r, r - 0.7, d) * 0.55 + smooth(r * 0.66, r * 0.66 - 0.6, d) * 0.45) * h;
      return 0.5 + Math.max(step(a, 4.4, 5.6), step(b, 3.9, 4.4), step(c, 3.4, 6.6)) + noise(x * 0.35, z * 0.35) * 0.3;
    },
    path: [[5.4, 7.2], [3.4, 6.2], [-0.6, 6.8], [-4.6, 5.6], [-5.6, 3], [-2.4, 2.4], [1.2, 3.4], [5, 2.6], [4, 0.6], [0.6, 0.4], [-0.8, -1.4], [0.2, -3]],
    goal: { at: [0.2, -3.2], anchor: [1.2, -7], yaw: 0, scale: 0.4 },
    plants: [['pita', 14, 0.55], ['chumbera', 12, 0.7], ['arbustoSeco', 40, 0.7], ['rocaRoja', 18, 0.8]],
  },
  cumbre: {
    radius: 12,
    focus: 3.6,
    height: (x, z) => {
      const d = Math.hypot(x * 0.95, z + 3.4);
      const ridge = Math.abs(noise(x * 0.42 + 2, z * 0.42)) * 1.7 + Math.abs(noise(x * 0.9, z * 0.9 + 7)) * 0.6;
      const main = 11.6 * Math.max(0, 1 - d / 10.6) ** 1.25;
      return 0.5 + main + ridge * smooth(0.4, 3, main) * smooth(11.6, 7, main) + hump(x, z, -7.4, -4.4, 4.6, 4.4) + hump(x, z, 7.6, -3.6, 4.4, 3.6) + noise(x * 0.4, z * 0.4) * 0.25;
    },
    path: [
      [-6.4, 7.4], [-4, 7.4], [0, 8], [4.4, 7], [6.8, 4.6], [3, 4.4], [-1.6, 5], [-5.4, 3.4], [-4.4, 1.6],
      [-0.6, 2.8], [3.2, 1.8], [3, 0.2], [0, 0.9], [-2.4, -0.4], [-1.8, -1.8], [-0.2, -2.4],
    ],
    goal: { at: [0.5, -3.5], anchor: [5.6, -0.4], yaw: 0, scale: 0.42 },
    snowline: 4.9,
    plants: [['pinoNevado', 40, 0.46], ['rocaNevada', 22, 0.8], ['arbustoSeco', 14, 0.6]],
  },
};

const TALL = new Set<PropName>(['roble', 'haya', 'pino', 'pinoNevado', 'pinoPiñonero', 'pita', 'chumbera']);

const RINGS = 34;
const SECTORS = 96;

class Island {
  readonly group = new THREE.Group();
  readonly route: Route;
  readonly plan: IslandPlan;
  /** Camino ya ajustado al relieve, con la distancia acumulada. */
  readonly track: { points: THREE.Vector3[]; lengths: number[]; total: number };
  private readonly flags: THREE.Mesh[] = [];

  constructor(route: Route, fog: THREE.Fog) {
    this.route = route;
    const plan = (this.plan = PLANS[route.id]);
    const biome = BIOMES[route.id];
    const { goal, lake } = plan;

    const curve = new THREE.CatmullRomCurve3(plan.path.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    const flatSpots: [number, number, number, number][] = [[goal.at[0], goal.at[1], plan.height(...goal.at), 1.9]];
    const shaped = (x: number, z: number) => {
      let y = plan.height(x, z);
      if (lake) {
        const d = Math.hypot(x - lake.at[0], z - lake.at[1]) + noise(x, z) * 0.35;
        y = lerp(lake.y + 0.25, y, smooth(lake.r, lake.r + 2.2, d));
        y -= smooth(lake.r, lake.r - 1.1, d) * 1.1;
      }
      for (const [fx, fz, fy, r] of flatSpots) y = lerp(fy, y, smooth(r * 0.55, r * 1.25, Math.hypot(x - fx, z - fz)));
      return y;
    };
    const raw = curve.getSpacedPoints(110);
    raw.forEach((p) => (p.y = shaped(p.x, p.z)));
    // Se suaviza la pendiente para que el camino no suba a tirones.
    for (let pass = 0; pass < 10; pass++) {
      for (let i = 1; i < raw.length - 1; i++) raw[i]!.y = (raw[i - 1]!.y + raw[i]!.y * 2 + raw[i + 1]!.y) / 4;
    }
    const ground = (x: number, z: number) => {
      let best = Infinity;
      let y = 0;
      for (const p of raw) {
        const d = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (d < best) {
          best = d;
          y = p.y;
        }
      }
      return lerp(y, shaped(x, z), smooth(0.45, 1.15, Math.sqrt(best)));
    };
    const lengths = [0];
    for (let i = 1; i < raw.length; i++) lengths.push(lengths[i - 1]! + raw[i]!.distanceTo(raw[i - 1]!));
    this.track = { points: raw, lengths, total: lengths.at(-1)! };

    this.group.add(this.surface(ground, biome, fog));
    this.group.add(this.underside(biome));

    // La meta y las paradas intermedias.
    const mark = landmark(route.stops.at(-1)!.kind);
    const building = drawn(mark.body, 0.05);
    const holder = new THREE.Group();
    building.position.set(-goal.anchor[0], 0, -goal.anchor[1]);
    holder.add(building);
    if (mark.flag) {
      const flag = new THREE.Mesh(new THREE.PlaneGeometry(2.4, 1.3).translate(1.2, 0, 0), flat(mark.flag.color, THREE.DoubleSide));
      flag.position.set(mark.flag.at[0] - goal.anchor[0], mark.flag.at[1] - 0.5, mark.flag.at[2] - goal.anchor[1]);
      holder.add(flag);
      this.flags.push(flag);
    }
    holder.position.set(goal.at[0], ground(...goal.at) - 0.02, goal.at[1]);
    holder.rotation.y = goal.yaw;
    holder.scale.setScalar(goal.scale);
    this.group.add(holder);

    const n = route.stops.length;
    for (let i = 1; i < n; i++) {
      const p = this.along((i / n) * this.track.total, new THREE.Vector3());
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, 1.5, 6), flat('#22304f'));
      pole.position.set(p.x, p.y + 0.75, p.z);
      const cloth = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.72, -0.24), new THREE.Vector2(0, -0.5)]);
      const pennant = new THREE.Mesh(new THREE.ShapeGeometry(cloth), flat(BLAZE_COLOR[route.blaze], THREE.DoubleSide));
      const border = new THREE.Mesh(new THREE.ShapeGeometry(new THREE.Shape([
        new THREE.Vector2(-0.05, 0.07), new THREE.Vector2(0.88, -0.245), new THREE.Vector2(-0.05, -0.57),
      ])), flat('#22304f', THREE.DoubleSide));
      pennant.position.set(0.04, 0.74, 0.012);
      border.position.set(0.04, 0.74, 0);
      pole.add(pennant, border);
      this.group.add(pole);
    }

    this.plant(ground, biome.camSide);
    if (plan.sea !== undefined && biome.sea) {
      const sea = new THREE.Mesh(
        this.seaGeometry(),
        waterMaterial(biome.sea.color, biome.sea.light, fog, { value: new THREE.Vector2() }),
      );
      sea.position.y = plan.sea;
      this.group.add(sea);
    }
    if (lake) {
      const water = new THREE.Mesh(
        new THREE.CircleGeometry(lake.r + 0.6, 40).rotateX(-Math.PI / 2),
        waterMaterial(biome.water.color, biome.water.light, fog, { value: new THREE.Vector2(9, 4) }),
      );
      water.position.set(lake.at[0], lake.y, lake.at[1]);
      this.group.add(water);
    }
  }

  /** Punto del camino a una distancia de la salida. */
  along(distance: number, out: THREE.Vector3): THREE.Vector3 {
    const { points, lengths, total } = this.track;
    const d = clamp(distance, 0, total);
    let i = 1;
    while (i < lengths.length - 1 && lengths[i]! < d) i++;
    const f = (d - lengths[i - 1]!) / (lengths[i]! - lengths[i - 1]! || 1);
    return out.lerpVectors(points[i - 1]!, points[i]!, f);
  }

  private rim(angle: number): number {
    const { radius } = this.plan;
    return radius * (1 + noise(Math.cos(angle) * 1.9 + radius, Math.sin(angle) * 1.9) * 0.075);
  }

  /** Disco de mar que sigue la orilla de la isla y se derrama por el borde. */
  private seaGeometry(): THREE.BufferGeometry {
    const positions = [0, 0, 0];
    const index: number[] = [];
    const w = SECTORS + 1;
    for (const [grow, y] of [[1.015, 0], [1.035, -0.12], [1.035, -1.1]] as const) {
      for (let a = 0; a <= SECTORS; a++) {
        const angle = (a / SECTORS) * TAU;
        const r = this.rim(angle) * grow;
        positions.push(Math.cos(angle) * r, y + (y < -1 ? noise(angle * 7, 2) * 0.35 : 0), Math.sin(angle) * r);
      }
    }
    for (let a = 1; a <= SECTORS; a++) {
      index.push(0, a + 1, a);
      for (const k of [a, a + w]) index.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(index);
    return geo;
  }

  private surface(ground: (x: number, z: number) => number, biome: (typeof BIOMES)[RouteId], fog: THREE.Fog): THREE.Object3D {
    const { plan } = this;
    const positions: number[] = [];
    const index: number[] = [];
    for (let r = 0; r <= RINGS + 1; r++) {
      const f = Math.min(1, r / RINGS);
      for (let a = 0; a <= SECTORS; a++) {
        const angle = (a / SECTORS) * TAU;
        const d = this.rim(angle) * f;
        const x = Math.cos(angle) * d;
        const z = Math.sin(angle) * d;
        const lip = smooth(1, 0.88, f);
        let y = lerp(plan.sea === undefined ? 0 : -0.35, ground(x, z), lip);
        if (r === RINGS + 1) y -= 0.55 + 0.25 * noise(angle * 9, 3);
        positions.push(x, y, z);
        if (r <= RINGS && a < SECTORS) {
          const k = r * (SECTORS + 1) + a;
          const w = SECTORS + 1;
          index.push(k, k + 1, k + w, k + 1, k + w + 1, k + w);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setIndex(index);
    geo.computeVertexNormals();

    const mesh = new THREE.Mesh(geo, this.surfaceMaterial(biome, fog));
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    return mesh;
  }

  /** El camino se pinta en una textura vista desde arriba; el resto lo decide el sombreador. */
  private surfaceMaterial(biome: (typeof BIOMES)[RouteId], _fog: THREE.Fog): THREE.Material {
    const { plan, track } = this;
    const size = 1024;
    const span = plan.radius * 2.3;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const c = canvas.getContext('2d')!;
    const at = (v: number) => (v / span + 0.5) * size;
    const stroke = (width: number, style: string, dash: number[] = []) => {
      c.beginPath();
      track.points.forEach((p, i) => (i ? c.lineTo(at(p.x), at(p.z)) : c.moveTo(at(p.x), at(p.z))));
      c.lineWidth = (width / span) * size;
      c.setLineDash(dash.map((d) => (d / span) * size));
      c.strokeStyle = style;
      c.lineCap = c.lineJoin = 'round';
      c.stroke();
    };
    stroke(0.92, biome.edge);
    stroke(0.72, biome.path);
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    texture.flipY = false;

    const uniforms = {
      uTrack: { value: texture },
      uSpan: { value: span },
      uPatch: { value: new THREE.Color(biome.patch[0]) },
      uRock: { value: new THREE.Color(biome.rock) },
      uRock2: { value: new THREE.Color(biome.rock2) },
      uStrata: { value: biome.strata ? 1 : 0 },
      uSnow: { value: plan.snowline ?? 1e4 },
      uSea: { value: plan.sea ?? -1e4 },
      uSand: { value: new THREE.Color('#fbe3ae') },
      uEarth: { value: new THREE.Color(biome.edge) },
    };
    const material = new THREE.MeshToonMaterial({ color: biome.ground[0], gradientMap: ramp, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSpot; varying float vUp;')
        .replace('#include <project_vertex>', 'vSpot = position; vUp = normal.y;\n#include <project_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', /* glsl */ `#include <common>
          uniform sampler2D uTrack; uniform float uSpan, uStrata, uSnow, uSea; uniform vec3 uPatch, uRock, uRock2, uSand, uEarth;
          varying vec3 vSpot; varying float vUp;
          float cell(vec2 p) { p = fract(p * vec2(0.1231, 0.4567) + 0.17); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x * 17.0); }
          float vnoise(vec2 p) {
            vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
            return mix(mix(cell(i), cell(i + vec2(1, 0)), f.x), mix(cell(i + vec2(0, 1)), cell(i + vec2(1, 1)), f.x), f.y);
          }`)
        .replace('#include <color_fragment>', /* glsl */ `
          {
            float wide = vnoise(vSpot.xz * 0.55 + 40.0);
            float fine = vnoise(vSpot.xz * 1.6 + 40.0);
            vec3 col = mix(diffuseColor.rgb, uPatch, step(0.55, wide * 0.6 + fine * 0.4));
            float layers = step(0.5, fract(vSpot.y * 0.85 + wide * 0.4));
            float slabs = step(0.55, vnoise(vec2(vSpot.x * 1.1 + vSpot.y, vSpot.z * 0.9)));
            col = mix(col, mix(uRock, uRock2, mix(slabs, layers, uStrata)), step(vUp + (fine - 0.5) * 0.2, 0.7));
            col = mix(col, uEarth, step(vUp, 0.62) * step(vSpot.y, 0.05));
            float snow = step(uSnow, vSpot.y + (wide - 0.5) * 2.4 + (vUp - 0.6) * 1.6);
            col = mix(col, vec3(0.94, 0.975, 1.0), snow);
            col = mix(col, uSand, step(vSpot.y, uSea + 0.42 + fine * 0.3));
            vec4 track = texture2D(uTrack, vSpot.xz / uSpan + 0.5);
            col = mix(col, track.rgb / max(track.a, 0.001), smoothstep(0.35, 0.65, track.a));
            diffuseColor.rgb = col;
          }`);
    };
    material.customProgramCacheKey = () => 'island';
    return material;
  }

  private underside(biome: (typeof BIOMES)[RouteId]): THREE.Object3D {
    const { plan } = this;
    const levels = 8;
    const sectors = 26;
    const depth = plan.radius * 0.95;
    const at = (l: number, a: number): THREE.Vector3 => {
      const f = l / levels;
      const angle = (a / sectors) * TAU;
      const r = this.rim(angle) * (l === 0 ? 0.97 : 0.95 * (1 - f) ** 0.62 * (0.86 + 0.2 * noise(a * 1.7, l * 1.3)));
      const y = l === 0 ? -0.1 : -0.35 - depth * f ** 1.15 * (0.9 + 0.2 * noise(a * 0.9 + 5, l));
      return l === levels ? new THREE.Vector3(0, -depth * 1.02, 0) : new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r);
    };
    const positions: number[] = [];
    const colors: number[] = [];
    const earth = [new THREE.Color(biome.edge), new THREE.Color(biome.rock), new THREE.Color(biome.rock).multiplyScalar(0.82)];
    for (let l = 0; l < levels; l++) {
      for (let a = 0; a < sectors; a++) {
        const p = [at(l, a), at(l, (a + 1) % sectors), at(l + 1, a), at(l + 1, (a + 1) % sectors)] as const;
        const tint = l === 0 ? earth[0]! : l < 4 ? earth[1]! : earth[2]!;
        for (const v of [p[0], p[1], p[2], p[1], p[3], p[2]]) {
          positions.push(v.x, v.y, v.z);
          colors.push(tint.r, tint.g, tint.b);
        }
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    const mesh = drawn(geo, 0.05);
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    return mesh;
  }

  private plant(ground: (x: number, z: number) => number, seed: number): void {
    const { plan } = this;
    const random = rng(plan.radius * 100 + seed);
    const taken: [number, number, number][] = [[...plan.goal.at, 2]];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const c = new THREE.Color();
    for (const [prop, count, size, tints] of plan.plants) {
      const small = prop === 'hierba' || prop === 'flor' || prop === 'arbustoSeco' || prop === 'seta';
      const stamps = new Stamps(propGeometry(prop, this.route.blaze), count, {
        width: prop === 'hierba' || prop === 'arbustoSeco' || prop === 'flor' ? 0 : 0.045,
        sway: SWAY[prop] ?? 0,
        tinted: true,
        tintFrom: TINT_FROM[prop] ?? 0,
        shadow: !small,
      });
      const tall = TALL.has(prop);
      const gap = small ? 0.25 : 0.95;
      for (let i = 0; i < count; i++) {
        for (let tries = 0; tries < 24; tries++) {
          const a = random() * TAU;
          const d = Math.sqrt(random()) * plan.radius * 0.88;
          const x = Math.cos(a) * d;
          const z = Math.sin(a) * d;
          const y = ground(x, z);
          const clear = small ? 0.62 : 0.95;
          if (this.track.points.some((p) => Math.hypot(p.x - x, p.z - z) < clear)) continue;
          // Nada alto justo delante del camino: taparía al senderista.
          if (tall && this.track.points.some((p) => Math.abs(p.x - x) < 0.85 && z > p.z && z - p.z < 2.6)) continue;
          if (taken.some(([tx, tz, r]) => Math.hypot(tx - x, tz - z) < (small ? r * 0.6 : r * 0.6 + gap * 0.5))) continue;
          if (plan.sea !== undefined && y < plan.sea + 0.7) continue;
          if (plan.lake && Math.hypot(x - plan.lake.at[0], z - plan.lake.at[1]) < plan.lake.r + 0.5) continue;
          if (Math.abs(ground(x + 0.3, z) - ground(x - 0.3, z)) + Math.abs(ground(x, z + 0.3) - ground(x, z - 0.3)) > (tall ? 0.85 : 0.6)) continue;
          if (plan.snowline && y > plan.snowline + (prop.startsWith('pino') ? 0.6 : 3)) continue;
          if (!small) taken.push([x, z, gap]);
          const k = size * (0.8 + random() * 0.45);
          q.setFromEuler(e.set(0, random() * TAU, 0));
          stamps.mesh.setMatrixAt(i, m.compose(new THREE.Vector3(x, y - 0.04, z), q, new THREE.Vector3(k, k, k)));
          c.set(tints ? tints[Math.floor(random() * tints.length)]! : '#ffffff').multiplyScalar(0.93 + random() * 0.1);
          stamps.mesh.setColorAt(i, c);
          break;
        }
      }
      this.group.add(stamps.group);
    }
  }

  animate(time: number): void {
    for (const flag of this.flags) flag.rotation.y = -0.3 + Math.sin(time * 2.2) * 0.25;
  }
}

export class IslandsScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 1400);
  readonly mood = new Mood();
  private readonly other = new Mood();
  private readonly islands: Island[] = [];
  private readonly sky = new Sky(12, -0.8, 170);
  private readonly clouds = new CloudSea();
  private readonly sun = new THREE.DirectionalLight();
  private readonly ambient = new THREE.HemisphereLight();
  private readonly fog = new THREE.Fog('#ffffff', 900, 1000);
  private readonly walker = new THREE.Group();
  private readonly hiker = new Hiker(0.03);
  private readonly dog = new Dog(0.026);
  private walked = 0;
  private host = -1;
  private cheer = 0;
  private distance = 40;
  /** Posición del carrusel: 0 es la primera isla, 1 la segunda… */
  position = 0;
  /** De 0 a 1, la cámara se lanza hacia la isla antes de empezar la ruta. */
  dive = 0;
  private readonly look = { x: 0, y: 0 };
  readonly pointer = { x: 0, y: 0 };

  constructor() {
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const box = this.sun.shadow.camera;
    box.left = box.bottom = -14;
    box.right = box.top = 14;
    box.near = 1;
    box.far = 90;
    this.sun.shadow.normalBias = 0.08;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.radius = 2;
    this.scene.add(this.sky.group, this.clouds.mesh, this.sun, this.sun.target, this.ambient);
    this.walker.add(this.hiker.root, this.dog.root);
    this.walker.traverse((o) => {
      if (o instanceof THREE.Mesh) o.receiveShadow = false;
    });
    this.hiker.root.scale.setScalar(0.72);
    this.dog.root.scale.setScalar(0.78);
  }

  /** Construye una isla cada vez, para repartir el trabajo entre fotogramas. */
  buildNext(): boolean {
    const i = this.islands.length;
    if (i >= ROUTES.length) return false;
    const island = new Island(ROUTES[i]!, this.fog);
    island.group.position.x = i * SPACING;
    this.islands.push(island);
    this.scene.add(island.group);
    return i + 1 < ROUTES.length;
  }

  resize(width: number, height: number, inset: number, top: number): void {
    const free = Math.max(120, height - inset - top);
    this.camera.aspect = width / height;
    // Que la isla más grande quepa en el hueco libre, a lo ancho y a lo alto.
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    const byWidth = 25 / (2 * half * this.camera.aspect);
    const byHeight = 20.5 / (2 * half * (free / height));
    this.distance = Math.max(byWidth, byHeight);
    this.camera.setViewOffset(width, height, 0, (inset - top) / 2, width, height);
    this.clouds.level = -0.95 + (2 * inset) / height;
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    const time = world.uTime.value;
    world.uBend.value = 0;
    const pos = clamp(this.position, -0.45, ROUTES.length - 0.55);
    const left = clamp(Math.floor(pos), 0, ROUTES.length - 1);
    const next = Math.min(left + 1, ROUTES.length - 1);
    const blend = smooth(0.15, 0.85, pos - left);
    // Se enseña la luz más clara de cada ruta, no la de la salida.
    this.mood.set(BIOMES[ROUTES[left]!.id].lights, SHOWCASE[ROUTES[left]!.id]);
    this.other.set(BIOMES[ROUTES[next]!.id].lights, SHOWCASE[ROUTES[next]!.id]);
    this.mood.mix(this.other, blend);

    this.islands.forEach((island, i) => {
      const off = i - pos;
      island.group.visible = Math.abs(off) < 1.3;
      if (!island.group.visible) return;
      island.group.position.y = Math.sin(time * 0.7 + i) * 0.22 - Math.abs(off) * 3.5;
      island.group.rotation.y = Math.sin(time * 0.16 + i * 2) * 0.12 - off * 1.1 + this.look.x * 0.18;
      island.animate(time);
    });

    const x = pos * SPACING;
    this.look.x = damp(this.look.x, this.pointer.x, 3, dt);
    this.look.y = damp(this.look.y, this.pointer.y, 3, dt);
    const pitch = 0.4 + this.look.y * 0.06;
    const d = this.distance * lerp(1, 0.3, this.dive * this.dive);
    const target = lerp(PLANS[ROUTES[left]!.id].focus, PLANS[ROUTES[next]!.id].focus, blend) + this.dive * 1.5;
    this.camera.position.set(x, target + Math.sin(pitch) * d, Math.cos(pitch) * d);
    this.camera.lookAt(x, target, 0);

    this.sun.color.copy(this.mood.sun);
    this.sun.intensity = this.mood.sunPower;
    this.ambient.color.copy(this.mood.shade);
    this.ambient.groundColor.copy(this.mood.shade).multiplyScalar(0.94);
    this.ambient.intensity = this.mood.shadePower;
    this.sky.update(this.mood, this.camera, time);
    this.sun.target.position.set(x, 1, 0);
    // Un sol de tarde, siempre de lado, para que el relieve se lea bien.
    this.sun.position.set(x - 26, 32, 20);

    this.clouds.update(this.mood, this.camera.aspect, pos * 0.9);
    this.walk(dt, Math.round(pos));
  }

  /** El senderista recorre la isla elegida una y otra vez. */
  private walk(dt: number, index: number): void {
    const island = this.islands[clamp(index, 0, this.islands.length - 1)];
    if (!island) return;
    if (this.host !== index) {
      this.host = index;
      island.group.add(this.walker);
      this.walked = island.track.total * 0.12;
      this.cheer = 0;
    }
    const { total } = island.track;
    const speed = 0.62;
    if (this.cheer > 0) {
      this.cheer -= dt;
      if (this.cheer <= 0) this.walked = 0;
    } else {
      this.walked += speed * dt;
      if (this.walked >= total) this.cheer = 3.2;
    }
    const d = Math.min(this.walked, total);
    const here = island.along(d, a);
    const ahead = island.along(Math.min(d + 0.5, total), b);
    const cheering = this.cheer > 0;
    this.hiker.root.position.copy(here);
    if (cheering) this.hiker.root.rotation.y = damp(this.hiker.root.rotation.y, 0.2, 6, dt);
    else if (ahead.distanceToSquared(here) > 1e-4) {
      this.hiker.root.rotation.y = Math.atan2(ahead.x - here.x, ahead.z - here.z);
    }
    // Sale y llega con un pequeño salto de escala.
    const grow = smooth(0, 0.6, this.walked) * (cheering ? smooth(0, 0.35, this.cheer) : 1);
    this.walker.scale.setScalar(1);
    this.hiker.root.scale.setScalar(Math.max(0.001, 0.72 * grow));
    this.hiker.update(dt, cheering ? 'cheer' : 'walk', cheering ? 0 : speed * dt * 1.3);
    const lead = Math.min(d + 1.15, total);
    island.along(lead, this.dog.root.position);
    island.along(Math.min(lead + 0.4, total), b);
    if (b.distanceToSquared(this.dog.root.position) > 1e-4) {
      this.dog.root.rotation.y = Math.atan2(b.x - this.dog.root.position.x, b.z - this.dog.root.position.z);
    }
    this.dog.root.scale.setScalar(Math.max(0.001, 0.78 * grow));
    this.dog.update(dt, cheering ? 0 : speed * dt * 1.2, false, cheering);
  }
}

const a = new THREE.Vector3();
const b = new THREE.Vector3();

const SHOWCASE: Record<RouteId, number> = { fuente: 0, hayedo: 0.7, faro: 0.3, ibon: 0.5, barrancos: 0.62, cumbre: 0.24 };
