/** El menú: cada ruta es un macizo que asoma del mar de niebla. */
import * as THREE from 'three';
import { ROUTES } from '../../shared/routes.ts';
import type { Look } from '../../shared/look.ts';
import type { Route, RouteId } from '../../shared/routes.ts';
import { FarLand, MistSea, Mood, Sky } from './backdrop.ts';
import { Fabric } from './effects.ts';
import { BIOMES } from './biomes.ts';
import { brush } from './brush.ts';
import type { Ridge } from './biomes.ts';
import { Dog } from './dog.ts';
import { Hiker } from './hiker.ts';
import { landmark } from './landmarks.ts';
import { clamp, damp, lerp, noise, rng, smooth, TAU } from './math.ts';
import { BLAZE_COLOR, propGeometry, stampOptions } from './props.ts';
import type { PropName } from './props.ts';
import { drawn, edgePars, flat, INK, PRINT_PARS, ramp, Stamps, world } from './toon.ts';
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
  /** Alto que hay que dejarle en pantalla, contando el aire. */
  tall: number;
}

const hump = (x: number, z: number, cx: number, cz: number, r: number, h: number) =>
  h * smooth(r, 0, Math.hypot(x - cx, z - cz));

/** Pico con espolones: aristas que bajan torcidas y canales entre medias. */
const crag = (x: number, z: number, cx: number, cz: number, r: number, h: number, spurs: number, seed = 0) => {
  const [dx, dz] = [x - cx, z - cz];
  const d = Math.hypot(dx, dz) / r;
  if (d > 1.4) return 0;
  const a = Math.atan2(dz, dx) + noise(d * 3.2 + seed, seed * 2.1) * 0.75;
  const spur = Math.abs(((((a / TAU) * spurs + seed) % 1) + 1) % 1 - 0.5) * 2;
  const steep = d * (1 + spur * 0.55 * smooth(0, 0.35, d) + noise(dx * 0.9 + seed, dz * 0.9) * 0.22);
  return h * Math.max(0, 1 - steep) ** 1.12 + Math.abs(noise(dx * 1.3, dz * 1.3 + seed)) * 0.4 * smooth(1, 0.55, steep);
};

const PLANS: Record<RouteId, IslandPlan> = {
  fuente: {
    radius: 8,
    focus: 1.9,
    tall: 11.5,
    height: (x, z) => 0.5 + hump(x, z, -2.4, -4, 7, 3.1) + hump(x, z, 4.4, -3.4, 6, 1.9) + noise(x * 0.4, z * 0.4) * 0.25,
    path: [[-4.1, 5.5], [-3.4, 3.6], [-0.4, 3.4], [2.6, 3], [3.6, 0.8], [1.6, -0.9], [-0.6, -1.6]],
    goal: { at: [-1.4, -3.3], anchor: [6, 0], yaw: Math.PI / 2, scale: 0.72 },
    plants: [
      ['roble', 30, 0.46, ['#ffffff', '#f2ecc8', '#dfe8cf', '#fff0c8']], ['arbusto', 26, 0.55, ['#ffffff', '#f4e6c0']], ['hierba', 260, 0.75, ['#a9b265', '#8fa05c', '#bdbb70']],
      ['flor', 46, 0.8, ['#fbf4e2', '#e6b85c', '#d98a6a']], ['roca', 6, 0.5], ['oveja', 7, 0.62],
    ],
  },
  hayedo: {
    radius: 8.8,
    focus: 2,
    tall: 12,
    height: (x, z) => 0.5 + hump(x, z, -4, -4, 8, 2.6) + hump(x, z, 5, -4, 6.5, 3) + noise(x * 0.35 + 9, z * 0.35) * 0.35,
    path: [[4.2, 6.2], [3, 4.6], [-0.4, 4.4], [-3.8, 3.4], [-4, 1], [-1, 0.2], [2, 0], [3, -1.8], [1.4, -3]],
    goal: { at: [0.4, -4.4], anchor: [8.4, -1.2], yaw: Math.PI / 2, scale: 0.56 },
    plants: [
      ['haya', 64, 0.36, ['#b4552f', '#c9743a', '#dba04a', '#9c4634', '#cf8a40']], ['arbustoSeco', 130, 0.55, ['#b98a4c', '#a3713f', '#c79f5c']],
      ['arbusto', 16, 0.5, ['#f0b27a', '#e09a68']], ['seta', 8, 0.8], ['tronco', 3, 0.6], ['roca', 6, 0.5],
    ],
  },
  faro: {
    radius: 9.8,
    focus: 2.4,
    tall: 13.5,
    height: (x, z) => {
      const coast = Math.hypot((x + 0.6) / 1.12, z + 0.4) + noise(x * 0.4, z * 0.4 + 4) * 0.9;
      return lerp(-1, 1.7 + hump(x, z, 2.6, -3, 5, 1.1) + noise(x * 0.4, z * 0.4) * 0.15, smooth(7.6, 6.4, coast));
    },
    path: [[-5.4, 3.4], [-3.4, 4.2], [-1, 3.6], [1.6, 4], [4, 2.4], [3.4, 0], [0.6, 0.4], [-2.2, -0.2], [-2, -2.4], [0.6, -2.4], [2, -2.6]],
    goal: { at: [3.6, -3.6], anchor: [8.2, -1.5], yaw: Math.PI / 2, scale: 0.56 },
    sea: 0,
    plants: [
      ['pinoPiñonero', 17, 0.42], ['arbusto', 26, 0.5, ['#ffffff', '#f0e8c8']], ['hierba', 240, 0.75, ['#b5b574', '#99a466', '#c8c182']], ['flor', 24, 0.8, ['#d99aa8', '#fbf4e2', '#e6b85c']], ['roca', 9, 0.5],
    ],
  },
  ibon: {
    radius: 10.4,
    focus: 2.9,
    tall: 15,
    height: (x, z) => {
      const peaks = Math.max(crag(x, z, -5, -5.6, 7.6, 7.2, 6, 0.3), crag(x, z, 4.6, -6, 7.4, 8.8, 7, 1.7), crag(x, z, 0.2, -8, 5, 4.6, 5, 3.1));
      return 0.6 + peaks + smooth(6, -2, z) * 2 + noise(x * 0.4, z * 0.4) * 0.25;
    },
    path: [[-5.2, 6.9], [-3.2, 6], [0.4, 6.4], [3.8, 5.6], [5.4, 3.4], [2.6, 2.4], [-1, 3], [-4.6, 2], [-5.2, -0.4], [-3.2, -1.2]],
    goal: { at: [-2.2, -0.9], anchor: [5, 0], yaw: 0, scale: 0.42 },
    snowline: 5.6,
    lake: { at: [1.4, -1.4], r: 3.1, y: 2.35 },
    plants: [['pino', 92, 0.36, ['#ffffff', '#e6ead2', '#d4e2dc']], ['roca', 20, 0.6], ['hierba', 170, 0.7, ['#98a56c', '#7f9264', '#aeb07c']], ['flor', 18, 0.7, ['#fbf4e2', '#8f9cc8']]],
  },
  barrancos: {
    radius: 11,
    focus: 2.6,
    tall: 14.5,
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
    plants: [['pita', 12, 0.4], ['chumbera', 14, 0.5], ['arbusto', 34, 0.42, ['#f0d4a8', '#dcc79c', '#c9c8a2']], ['arbustoSeco', 120, 0.5, ['#cfa368', '#b98556', '#ddb980']], ['rocaRoja', 18, 0.6]],
  },
  cumbre: {
    radius: 12,
    focus: 4,
    tall: 18,
    height: (x, z) => {
      const d = Math.hypot(x * 0.95, z + 3.4);
      const a = Math.atan2(z + 3.4, x) + noise(d * 0.42, 2) * 0.8;
      const spur = Math.abs(((((a / TAU) * 9) % 1) + 1) % 1 - 0.5) * 2;
      const lean = d * (1 + spur * 0.36 * smooth(0.8, 5, d));
      const main = 11.8 * Math.max(0, 1 - lean / 11.2) ** 1.32 + Math.abs(noise(x * 1.1, z * 1.1 + 7)) * 0.55 * smooth(0.6, 3, d) * smooth(11, 8, d);
      return 0.5 + Math.max(main, crag(x, z, -7, -4.8, 5.4, 6.6, 6, 0.4), crag(x, z, 7.2, -4.4, 5.2, 5.4, 5, 2.2)) + noise(x * 0.4, z * 0.4) * 0.25;
    },
    path: [
      [-6.4, 7.4], [-4, 7.4], [0, 8], [4.4, 7], [6.8, 4.6], [3, 4.4], [-1.6, 5], [-5.4, 3.4], [-4.4, 1.6],
      [-0.6, 2.8], [3.2, 1.8], [3, 0.2], [0, 0.9], [-2.4, -0.4], [-1.8, -1.8], [-0.2, -2.4],
    ],
    goal: { at: [0.5, -3.5], anchor: [5.6, -0.4], yaw: 0, scale: 0.42 },
    snowline: 4.9,
    plants: [['pinoNevado', 96, 0.34], ['rocaNevada', 16, 0.5], ['arbustoSeco', 40, 0.45, ['#8f9a80', '#a5a588']]],
  },
};

const TALL = new Set<PropName>(['roble', 'haya', 'pino', 'pinoNevado', 'pinoPiñonero', 'pita', 'chumbera']);

/** Cuánto mar se ve alrededor de la costa antes de perderse en la niebla. */
const SEA_REACH = 1.55;
const RINGS = 62;
const SECTORS = 176;

class Island {
  readonly group = new THREE.Group();
  readonly route: Route;
  readonly plan: IslandPlan;
  /** Camino ya ajustado al relieve, con la distancia acumulada. */
  readonly track: { points: THREE.Vector3[]; lengths: number[]; total: number };
  private readonly flags: Fabric[] = [];

  constructor(route: Route, fog: THREE.Fog) {
    this.route = route;
    const plan = (this.plan = PLANS[route.id]);
    const biome = BIOMES[route.id];
    const { goal, lake } = plan;

    const curve = new THREE.CatmullRomCurve3(plan.path.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    const flatSpots: [number, number, number, number][] = [[goal.at[0], goal.at[1], lake ? lake.y + 0.2 : plan.height(...goal.at), 1.9]];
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
      for (let i = 1; i < raw.length; i++) {
        const [p, n] = [raw[i - 1]!, raw[i]!];
        const [dx, dz] = [n.x - p.x, n.z - p.z];
        const f = clamp(((x - p.x) * dx + (z - p.z) * dz) / (dx * dx + dz * dz || 1), 0, 1);
        const d = (p.x + dx * f - x) ** 2 + (p.z + dz * f - z) ** 2;
        if (d < best) {
          best = d;
          y = lerp(p.y, n.y, f);
        }
      }
      return lerp(y, shaped(x, z), smooth(0.45, 1.15, Math.sqrt(best)));
    };
    const lengths = [0];
    for (let i = 1; i < raw.length; i++) lengths.push(lengths[i - 1]! + raw[i]!.distanceTo(raw[i - 1]!));
    this.track = { points: raw, lengths, total: lengths.at(-1)! };

    this.group.add(this.surface(ground, biome));

    // La meta y las paradas intermedias.
    const mark = landmark(route.stops.at(-1)!.kind);
    const building = drawn(mark.body);
    const holder = new THREE.Group();
    building.position.set(-goal.anchor[0], 0, -goal.anchor[1]);
    holder.add(building);
    if (mark.flag) {
      const size = mark.flag.size * 1.35;
      const flag = new Fabric({ w: 1.5 * size, h: 0.9 * size, color: mark.flag.color, band: '#fff6e2' });
      flag.mesh.position.set(mark.flag.at[0] - goal.anchor[0] + 0.04, mark.flag.at[1] - 0.4 * size, mark.flag.at[2] - goal.anchor[1]);
      holder.add(flag.mesh);
      this.flags.push(flag);
    }
    holder.position.set(goal.at[0], ground(...goal.at) - 0.02, goal.at[1]);
    holder.rotation.y = goal.yaw;
    holder.scale.setScalar(goal.scale);
    this.group.add(holder);

    const n = route.stops.length;
    for (let i = 1; i < n; i++) {
      const p = this.along((i / n) * this.track.total, new THREE.Vector3());
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 1.1, 5), flat(INK));
      pole.position.set(p.x, p.y + 0.55, p.z);
      const cloth = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.52, -0.16), new THREE.Vector2(0, -0.32)]);
      const pennant = new THREE.Mesh(new THREE.ShapeGeometry(cloth), flat(BLAZE_COLOR[route.blaze], THREE.DoubleSide));
      pennant.position.set(0.02, 0.54, 0);
      pole.add(pennant);
      this.group.add(pole);
    }

    this.plant(ground, biome.camSide);
    if (plan.sea !== undefined && biome.sea) {
      const sea = new THREE.Mesh(
        new THREE.CircleGeometry(plan.radius * SEA_REACH, 64).rotateX(-Math.PI / 2),
        waterMaterial(biome.sea.color, biome.sea.light, fog, { value: new THREE.Vector2() }, { reach: plan.radius * SEA_REACH }),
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

  private surface(ground: (x: number, z: number) => number, biome: (typeof BIOMES)[RouteId]): THREE.Object3D {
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
        if (r === RINGS + 1) y -= 3;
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

    const mesh = new THREE.Mesh(geo, this.surfaceMaterial(biome));
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    return mesh;
  }

  /** El camino se pinta en una textura vista desde arriba; el resto lo decide el sombreador. */
  private surfaceMaterial(biome: (typeof BIOMES)[RouteId]): THREE.Material {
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
    c.filter = 'blur(1.5px)';
    stroke(0.6, biome.path);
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
      uSand: { value: new THREE.Color('#ead7b0') },
    };
    const material = new THREE.MeshToonMaterial({ color: biome.ground[0], gradientMap: ramp, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      world.uBrush.value ??= brush();
      Object.assign(shader.uniforms, world, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vSpot, vLean; varying float vRise;')
        .replace('#include <project_vertex>', 'vSpot = position; vLean = normal; vRise = (modelMatrix * vec4(position, 1.0)).y;\n#include <project_vertex>');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <gradientmap_pars_fragment>', edgePars(1.4))
        .replace('#include <common>', /* glsl */ `#include <common>
          uniform sampler2D uTrack, uBrush; uniform float uSpan, uStrata, uSnow, uSea, uTime; uniform vec3 uPatch, uRock, uRock2, uSand;
          ${PRINT_PARS}
          varying vec3 vSpot, vLean; float gEdge = 0.0, gSoft = 0.0;
          vec3 side;
          vec4 daub(float k) {
            return texture2D(uBrush, vSpot.zy * k) * side.x + texture2D(uBrush, vSpot.xz * k) * side.y + texture2D(uBrush, vSpot.xy * k + 0.37) * side.z - 0.5;
          }`)
        .replace('#include <color_fragment>', /* glsl */ `
          {
            side = pow(abs(normalize(vLean)), vec3(4.0));
            side /= side.x + side.y + side.z;
            vec4 broad = texture2D(uBrush, vSpot.xz * 0.045 + 0.2) - 0.5;
            vec4 wide = daub(0.13);
            vec4 fine = daub(0.42);
            vec4 dab = daub(1.2);
            gEdge = fine.r * 0.13 + dab.b * 0.05;
            float up = vLean.y;

            // Prado: una aguada de dos verdes con pinceladas claras y oscuras.
            vec3 field = mix(diffuseColor.rgb, uPatch, smoothstep(-0.03, 0.07, broad.r * 0.8 + wide.r * 0.7 + fine.b * 0.3) * 0.6);
            field = mix(field, field * 1.13 + vec3(0.03, 0.024, 0.0), smoothstep(0.08, 0.17, wide.b * 0.6 + fine.r * 0.7) * 0.7);
            field = mix(field, field * vec3(0.84, 0.88, 0.9), smoothstep(0.1, 0.18, -fine.r * 0.7 - dab.b * 0.4) * 0.6);
            field *= 1.0 + (texture2D(uBrush, vSpot.xz * vec2(0.9, 0.55)).g - 0.5) * 0.24;

            // Roca: capas con repisa clara y pie oscuro, caras a dos tonos y grietas.
            float layer = vSpot.y * mix(0.8, 0.95, uStrata) + wide.r * 1.5 + fine.r * 0.4;
            float bed = fract(layer);
            float tilt = mix(smoothstep(-0.05, 0.07, wide.b * 0.7 + fine.r * 0.8), step(0.45, fract(floor(layer) * 0.61 + 0.2)), uStrata);
            vec3 rock = mix(uRock, uRock2, tilt * 0.8 + 0.1);
            rock *= 1.0 + smoothstep(0.84, 1.0, bed) * 0.17 - smoothstep(0.14, 0.0, bed) * 0.25;
            rock *= 1.0 + fine.b * 0.3 + dab.r * 0.2;
            rock *= 1.0 - smoothstep(0.12, 0.3, -fine.a) * 0.2 * (1.0 - uStrata * 0.6);
            vec3 col = mix(field, rock, smoothstep(0.77, 0.69, up + fine.r * 0.16 + dab.b * 0.05));

            // La nieve se agarra a las repisas y deja ver la roca donde la pared es más tiesa.
            float cover = (vSpot.y - uSnow) * 0.36 + (up - 0.6) * 1.25 + wide.r * 0.8 + fine.r * 0.65 + dab.b * 0.16;
            vec3 snow = mix(vec3(0.95, 0.975, 1.0), vec3(0.74, 0.83, 0.95), smoothstep(0.04, 0.2, wide.b * 0.7 + broad.r * 0.6) * 0.5 + smoothstep(0.14, 0.02, cover) * 0.45);
            col = mix(col, snow, smoothstep(0.0, 0.07, cover));

            col = mix(col, uSand, smoothstep(uSea + 0.75, uSea + 0.35, vSpot.y + fine.r * 0.5));
            vec4 track = texture2D(uTrack, vSpot.xz / uSpan + 0.5);
            float path = track.a + fine.r * 0.4 + dab.r * 0.25;
            col *= 1.0 - smoothstep(0.12, 0.4, path) * 0.14;
            col = mix(col, track.rgb / max(track.a, 0.001) * (1.0 + dab.r * 0.25), smoothstep(0.4, 0.56, path) * step(0.01, track.a));
            diffuseColor.rgb = col;
          }`)
        .replace('#include <fog_fragment>', 'gl_FragColor.rgb = mix(printed(gl_FragColor.rgb), uMist, smoothstep(uMistTop, uMistTop - uMistDepth, vRise + (texture2D(uBrush, vSpot.xz * 0.05 + uTime * 0.004).r - 0.5) * 1.1));');
    };
    material.customProgramCacheKey = () => 'island';
    return material;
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
      const stamps = new Stamps(propGeometry(prop, this.route.blaze), count, stampOptions(prop));
      const tall = TALL.has(prop);
      const gap = small ? 0 : tall ? 0.62 : 0.5;
      for (let i = 0; i < count; i++) {
        for (let tries = 0; tries < 24; tries++) {
          const a = random() * TAU;
          const d = Math.sqrt(random()) * plan.radius * 0.88;
          const x = Math.cos(a) * d;
          const z = Math.sin(a) * d;
          const y = ground(x, z);
          const clear = small ? 0.36 : prop === 'oveja' ? 1 : 0.7;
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
      this.group.add(stamps.mesh);
    }
  }

  animate(time: number): void {
    for (const flag of this.flags) flag.update(time);
  }
}

export class IslandsScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(46, 1, 1, 1400);
  readonly mood = new Mood();
  private readonly other = new Mood();
  private readonly islands: Island[] = [];
  private readonly sky = new Sky(-0.95, 0.24);
  private readonly far = new FarLand(HORIZON, 41, -1);
  private readonly mist = new MistSea(0.42);
  private readonly sun = new THREE.DirectionalLight();
  private readonly ambient = new THREE.HemisphereLight();
  private readonly fog = new THREE.Fog('#ffffff', 900, 1000);
  private readonly walker = new THREE.Group();
  private readonly hiker = new Hiker();
  private readonly dog = new Dog();
  private walked = 0;
  private host = -1;
  private cheer = 0;
  private readonly distances = ROUTES.map(() => 40);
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
    this.scene.add(this.sky.group, this.far.mesh, this.mist.mesh, this.sun, this.sun.target, this.ambient);
    this.walker.add(this.hiker.root, this.dog.root);
    this.hiker.root.scale.setScalar(0.72);
    this.dog.root.scale.setScalar(0.78);
  }

  wear(look: Look): void {
    this.hiker.wear(look);
    this.dog.wear(look);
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
    // Que cada isla llene el hueco libre, a lo ancho o a lo alto.
    const half = Math.tan((this.camera.fov * Math.PI) / 360);
    ROUTES.forEach(({ id }, i) => {
      const { radius, tall } = PLANS[id];
      this.distances[i] = Math.max((radius * 1.98) / (2 * half * this.camera.aspect), tall / (2 * half * (free / height)));
    });
    this.camera.setViewOffset(width, height, 0, (inset - top) / 2, width, height);
    this.camera.updateProjectionMatrix();
  }

  update(dt: number): void {
    const time = world.uTime.value;
    world.uBend.value = world.uCloud.value = 0;
    world.uCap.value.w = 0;
    world.uShift.value.set(0, 0);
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
      island.group.position.y = (island.plan.sea === undefined ? 0.35 : 0.6) - Math.abs(off) * 2.5;
      island.group.rotation.y = Math.sin(time * 0.1 + i * 2) * 0.09 - off * 0.7 + this.look.x * 0.16;
      if (Math.abs(off) < 0.6) island.animate(time);
    });

    const x = pos * SPACING;
    this.look.x = damp(this.look.x, this.pointer.x, 3, dt);
    this.look.y = damp(this.look.y, this.pointer.y, 3, dt);
    const pitch = 0.135 + this.look.y * 0.03;
    const d = lerp(this.distances[left]!, this.distances[next]!, blend) * lerp(1, 0.3, this.dive * this.dive);
    const target = lerp(PLANS[ROUTES[left]!.id].focus, PLANS[ROUTES[next]!.id].focus, blend) + this.dive * 1.5;
    this.camera.position.set(x, target + Math.sin(pitch) * d, Math.cos(pitch) * d);
    this.camera.lookAt(x, target, 0);

    this.sun.color.copy(this.mood.sun);
    this.sun.intensity = this.mood.sunPower;
    this.ambient.color.copy(this.mood.shade);
    this.ambient.groundColor.copy(this.mood.shade).multiplyScalar(0.94);
    this.ambient.intensity = this.mood.shadePower;
    this.mood.ink();
    this.mist.tint(world.uMist.value);
    world.uMistTop.value = 1.1;
    world.uMistDepth.value = 0.8;
    world.uClear.value = 0;
    this.sky.update(this.mood, this.camera);
    this.far.update(this.mood, this.camera, this.sky.sunDirection, pos * 0.1, 0.85);
    this.mist.update(this.mood, this.camera.position);
    this.sun.target.position.set(x, 1, 0);
    // Un sol de tarde, siempre de lado, para que el relieve se lea bien.
    this.sun.position.set(x - 30, 24, 13);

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
    this.hiker.update(dt, cheering ? 'cheer' : 'walk', cheering ? 0 : speed * dt);
    this.dog.root.visible = this.dog.present;
    const lead = Math.min(d + 1.15, total);
    island.along(lead, this.dog.root.position);
    island.along(Math.min(lead + 0.4, total), b);
    if (b.distanceToSquared(this.dog.root.position) > 1e-4) {
      this.dog.root.rotation.y = Math.atan2(b.x - this.dog.root.position.x, b.z - this.dog.root.position.z);
    }
    this.dog.root.scale.setScalar(Math.max(0.001, 0.78 * grow));
    this.dog.update(dt, cheering ? 0 : speed * dt, cheering ? 'happy' : 'stand');
  }
}

const a = new THREE.Vector3();
const b = new THREE.Vector3();

/** Sierras del fondo: se tiñen con la luz de la ruta elegida. */
const HORIZON: Ridge[] = [
  { shape: 'peaks', color: '#8ba3b0', lit: '#b9c4c4', height: 40, haze: 0.5 },
  { shape: 'peaks', color: '#6d8896', lit: '#a3b0b0', height: 21, haze: 0.3 },
];

const SHOWCASE: Record<RouteId, number> = { fuente: 0, hayedo: 0.7, faro: 0.3, ibon: 0.5, barrancos: 0.62, cumbre: 0.24 };
