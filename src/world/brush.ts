/**
 * De qué está hecho cada cosa. Una sola textura guarda cuatro trazos (aguada,
 * veta, mota y grieta) y cada material los mezcla en su medida, pegados al
 * objeto para que no resbalen al moverlo.
 */
import * as THREE from 'three';
import { rng } from './math.ts';

const SIZE = 256;

/** Ruido que casa por los cuatro lados. */
function lattice(fx: number, fy: number, seed: number): (u: number, v: number) => number {
  const random = rng(seed);
  const grid = Float32Array.from({ length: fx * fy }, random);
  return (u, v) => {
    const x = u * fx;
    const y = v * fy;
    const x0 = Math.floor(x);
    const y0 = Math.floor(y);
    const a = x - x0;
    const b = y - y0;
    const s = a * a * (3 - 2 * a);
    const t = b * b * (3 - 2 * b);
    const at = (i: number, j: number) => grid[(((j % fy) + fy) % fy) * fx + (((i % fx) + fx) % fx)]!;
    const top = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * s;
    const low = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * s;
    return top + (low - top) * t;
  };
}

function octaves(fx: number, fy: number, count: number, seed: number, fade = 0.5): (u: number, v: number) => number {
  const layers = Array.from({ length: count }, (_, i) => lattice(fx << i, fy << i, seed + i * 7));
  return (u, v) => layers.reduce((sum, layer, i) => sum + layer(u, v) * fade ** i, 0);
}

/** Placas de corteza: distancia a la junta más cercana entre celdas altas y estrechas. */
function plates(fx: number, fy: number, seed: number): (u: number, v: number) => number {
  const random = rng(seed);
  const spots = Array.from({ length: fx * fy }, () => [random(), random()] as const);
  return (u, v) => {
    const x = u * fx;
    const y = v * fy;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    let near = 9;
    let next = 9;
    for (let j = -1; j <= 1; j++) {
      for (let i = -1; i <= 1; i++) {
        const [px, py] = spots[(((cy + j) % fy + fy) % fy) * fx + ((cx + i) % fx + fx) % fx]!;
        const d = Math.hypot(cx + i + px - x, cy + j + py - y);
        if (d < near) [near, next] = [d, near];
        else if (d < next) next = d;
      }
    }
    return Math.min(1, (next - near) * 3.4);
  };
}

let texture: THREE.DataTexture | undefined;

export function brush(): THREE.DataTexture {
  if (texture) return texture;
  const wash = octaves(4, 4, 4, 3);
  const grain = octaves(28, 2, 3, 41, 0.62);
  const speck = octaves(40, 40, 2, 77);
  const crack = plates(11, 4, 13);
  const warp = octaves(5, 5, 2, 95);
  const layers = [wash, (u: number, v: number) => grain(u + (warp(u, v) - 0.7) * 0.035, v), speck, (u: number, v: number) => crack(u + (warp(u, v) - 0.7) * 0.06, v)];
  const data = new Uint8Array(SIZE * SIZE * 4);
  layers.forEach((layer, k) => {
    const values = new Float32Array(SIZE * SIZE);
    let sum = 0;
    for (let i = 0; i < values.length; i++) sum += values[i] = layer((i % SIZE) / SIZE, Math.floor(i / SIZE) / SIZE);
    const mean = sum / values.length;
    let spread = 0;
    for (const v of values) spread += (v - mean) ** 2;
    const k2 = 0.19 / Math.sqrt(spread / values.length);
    // Media en 0,5: de lejos el dibujo se promedia y desaparece solo.
    for (let i = 0; i < values.length; i++) data[i * 4 + k] = Math.round(Math.min(1, Math.max(0, 0.5 + (values[i]! - mean) * k2)) * 255);
  });
  texture = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 4;
  texture.needsUpdate = true;
  return texture;
}

/** Por material: cuánto pesan aguada, veta, mota y grieta, y repeticiones por metro. */
const MIX = {
  hoja: [0, 0, 0, 0, 1],
  liso: [0.16, 0, 0.05, 0, 1.1],
  madera: [0.16, 0.5, 0.06, 0, 0.85],
  corteza: [0.24, 0.22, 0.1, 0.62, 0.95],
  piedra: [0.2, 0, 0.24, 0.13, 0.62],
  cal: [0.16, 0.05, 0.05, 0, 0.42],
  teja: [0.26, 0.1, 0.16, 0, 1.3],
  tela: [0.13, 0.05, 0.05, 0, 2.6],
  punto: [0.1, 0, 0.05, 0, 3],
  cuero: [0.28, 0, 0.16, 0.05, 4],
  pelo: [0.13, 0.42, 0.04, 0, 4.4],
  muro: [0.24, 0, 0.17, 0.08, 0.8],
  tablas: [0.14, 0.06, 0.05, 0, 0.8],
  luz: [0, 0, 0, 0, 1],
  piel: [0.05, 0, 0.02, 0, 3],
  metal: [0.1, 0.12, 0, 0, 2],
  paja: [0.12, 0.85, 0.1, 0, 1.5],
  musgo: [0.34, 0, 0.42, 0, 1.7],
  estrato: [0.12, 0.16, 0.16, 0.1, 0.5],
  cuadros: [0.1, 0.05, 0.05, 0, 2.6],
  pelaje: [0.12, 0.17, 0.09, 0, 7],
} as const satisfies Record<string, readonly [number, number, number, number, number]>;

export type Stuff = keyof typeof MIX;
const NAMES = Object.keys(MIX) as Stuff[];
const kinds = Object.fromEntries(NAMES.map((name, i) => [name, i])) as Record<Stuff, number>;

/**
 * Material y sombra de contacto en un solo número: la parte entera es el
 * material y los decimales, lo tapado que está ese punto.
 */
export const packed = (stuff: Stuff, open = 1): number => kinds[stuff] + (1 - open) * 0.98;

const n = (v: number) => v.toFixed(3);

export const BRUSH_PARS = /* glsl */ `
uniform sampler2D uBrush;
uniform vec4 uCap;
varying vec4 vSpot;
float gEdge = 0.0, gSoft = 0.0;
const vec4 MIX[${NAMES.length}] = vec4[](${NAMES.map((k) => `vec4(${MIX[k].slice(0, 4).map(n).join(',')})`).join(',')});
const float GRAIN[${NAMES.length}] = float[](${NAMES.map((k) => n(MIX[k][4])).join(',')});
/** Pinta el material sobre el color liso. */
vec3 brushed(vec3 c, float up) {
  int kind = int(vSpot.w + 0.004);
  if (kind == 0) return c;
  vec3 p = vSpot.xyz * GRAIN[kind];
  vec3 side = abs(cross(dFdx(vSpot.xyz), dFdy(vSpot.xyz)));
  side = pow(side / max(max(side.x, max(side.y, side.z)), 1e-9), vec3(5.0));
  side /= side.x + side.y + side.z;
  vec4 t = texture2D(uBrush, p.zy) * side.x + texture2D(uBrush, p.xz) * side.y + texture2D(uBrush, p.xy + 0.37) * side.z - 0.5;
  float mark = dot(t, MIX[kind]);
  if (kind == ${kinds.punto}) {
    // Punto del derecho: hileras de uves alrededor de la cabeza.
    float rows = vSpot.y * 105.0;
    float turn = atan(vSpot.x, vSpot.z) * 13.0;
    float v = abs(fract(turn) - 0.5);
    float line = abs(fract(rows + v * 1.3) - 0.5) * 2.0;
    float fade = 1.0 - smoothstep(0.35, 0.9, fwidth(rows));
    mark += ((line - 0.5) * 0.3 - smoothstep(0.4, 0.5, v) * 0.16) * fade;
  }
  if (kind == ${kinds.cuadros}) {
    // Franela: franjas cruzadas y un hilo claro.
    vec2 q = vec2(side.x > 0.5 ? vSpot.z : vSpot.x, vSpot.y) / 0.056;
    vec2 f = abs(fract(q) - 0.5);
    vec2 e = fwidth(q) * 0.7 + 0.01;
    vec2 wide = smoothstep(vec2(0.2) + e, vec2(0.2) - e, f);
    vec2 thin = smoothstep(vec2(0.035) + e, vec2(0.035) - e, abs(f - 0.36));
    float fade = 1.0 - smoothstep(0.35, 0.8, max(e.x, e.y));
    c = mix(c, c * mix(vec3(1.0), vec3(0.62, 0.62, 0.7), (wide.x + wide.y) * 0.62), fade);
    c = mix(c, mix(c, vec3(1.0, 0.94, 0.82), 0.4), max(thin.x, thin.y) * fade);
  }
  // La piel y el pelo dejan pasar luz: su sombra es más suave y empieza más tarde.
  gSoft = kind == ${kinds.piel} ? 1.0 : kind == ${kinds.punto} ? 0.7 : kind == ${kinds.pelo} || kind == ${kinds.pelaje} ? 0.45 : 0.0;
  // Una mancha ancha por encima, para que el trazo no se repita en lo grande.
  if (kind == ${kinds.piedra} || kind == ${kinds.cal} || kind == ${kinds.estrato}) mark += (texture2D(uBrush, p.xz * 0.19 + p.y * vec2(0.13, 0.21)).r - 0.5) * 0.3;
  if (kind == ${kinds.estrato}) {
    // Capas de arenisca: cada una con su tono y una repisa que da sombra a la de abajo.
    float bed = vSpot.y * 1.25 + (texture2D(uBrush, vSpot.xz * 0.045 + vSpot.y * 0.02).r - 0.5) * 2.6 + t.r * 0.16;
    float layer = floor(bed);
    float part = fract(bed);
    float tone = fract(layer * 0.618 + 0.3);
    c = mix(c, tone > 0.62 ? c * vec3(1.2, 1.16, 1.08) : tone < 0.3 ? c * vec3(0.84, 0.74, 0.72) : c, 0.8);
    mark += smoothstep(0.86, 0.95, part) * 0.13 - smoothstep(0.2, 0.0, part) * 0.17 + smoothstep(0.02, 0.09, t.g) * (1.0 - side.y) * -0.07;
  }
  // Pinceladas con borde, como gouache: manchas más claras y más oscuras.
  if (kind == ${kinds.piedra} || kind == ${kinds.cal} || kind == ${kinds.musgo} || kind == ${kinds.estrato}) mark += (smoothstep(-0.05, 0.02, t.r + t.b * 0.3) + smoothstep(0.1, 0.16, t.r + t.b * 0.3) - 0.9) * 0.085;
  if (kind == ${kinds.muro} || kind == ${kinds.tablas}) {
    // Sillares y tablones pintados: cada pieza con su tono, su canto claro arriba y su junta oscura.
    bool board = kind == ${kinds.tablas};
    vec2 q = vec2(side.x > 0.5 ? vSpot.z : vSpot.x, side.y > 0.6 ? vSpot.z : vSpot.y);
    q += board ? vec2(0.0, t.r * 0.012) : t.rb * 0.045;
    float tall = board ? 0.19 : 0.27;
    float row = floor(q.y / tall);
    float shift = fract(row * 0.618 + 0.21);
    float wide = board ? 2.3 : 0.4 + 0.26 * shift;
    float column = floor(q.x / wide + shift * 5.0);
    vec2 f = vec2(fract(q.x / wide + shift * 5.0) * wide, fract(q.y / tall) * tall);
    float piece = fract(row * 0.7548 + column * 0.5698 + 0.13);
    float seam = min(min(f.x, wide - f.x), min(f.y, tall - f.y));
    float fade = 1.0 - smoothstep(0.03, 0.14, fwidth(q.y));
    if (board) mark += texture2D(uBrush, vec2(q.y * 0.9 + piece, q.x * 0.35)).g * 0.42 - 0.21;
    c *= 1.0 + (piece - 0.5) * (board ? 0.2 : 0.3) * fade;
    c = mix(c, c * vec3(1.06, 1.0, 0.92), step(0.6, fract(piece * 7.0)) * 0.6 * fade);
    mark += (smoothstep(0.045, 0.02, tall - f.y) * 0.12 - smoothstep(0.05, 0.015, f.y) * 0.1 - smoothstep(0.017, 0.006, seam) * (board ? 0.34 : 0.26)) * fade;
    // Un clavo en cada extremo de la tabla.
    if (board) mark -= smoothstep(0.016, 0.01, length(vec2(min(f.x, wide - f.x) - 0.07, abs(f.y - tall * 0.5) - 0.045))) * 0.4 * fade;
  }
  gEdge = t.r * 0.16 + t.b * 0.06;
  vec3 col = c * (1.0 + mark);
  // Lo oscuro de la veta tira a frío: no es negro, es otro tono.
  col = mix(col, col * vec3(0.86, 0.95, 1.08), clamp(-mark * 1.2, 0.0, 0.5));
  // Nieve o musgo sobre lo que mira al cielo: solo en piedra, madera, corteza y teja.
  if (uCap.a > 0.0 && (kind == ${kinds.piedra} || kind == ${kinds.madera} || kind == ${kinds.corteza} || kind == ${kinds.teja} || kind == ${kinds.paja})) {
    col = mix(col, uCap.rgb, smoothstep(0.02, 0.1, up + t.r * 0.5 + t.b * 0.18 - (1.12 - uCap.a * 0.62)));
  }
  return col;
}
bool lamp() { return int(vSpot.w + 0.004) == ${kinds.luz}; }
float openness() { return 1.0 - fract(vSpot.w + 0.004) / 0.98; }
`;

/* ------------------------------------------------------------------ */
/* Sombra de contacto                                                   */
/* ------------------------------------------------------------------ */

/** Direcciones repartidas por la esfera. */
const RAYS = Array.from({ length: 22 }, (_, i) => {
  const y = 1 - ((i + 0.5) / 22) * 2;
  const r = Math.sqrt(1 - y * y);
  const a = i * Math.PI * (3 - Math.sqrt(5));
  return [Math.cos(a) * r, y, Math.sin(a) * r] as const;
});

export interface Occluder {
  position: ArrayLike<number>;
  normal: ArrayLike<number>;
  index: ArrayLike<number>;
}

/**
 * Lo despejado que está cada vértice, de 0 a 1. Reparte la superficie en una
 * rejilla y mira cuántas direcciones tropiezan con algo cerca.
 */
export function openings({ position, normal, index }: Occluder, { cells = 44, ground = true, reach = 1, depth = 0.85 } = {}): Float32Array {
  const count = position.length / 3;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i++) {
    const v = position[i]!;
    if (v < lo[i % 3]!) lo[i % 3] = v;
    if (v > hi[i % 3]!) hi[i % 3] = v;
  }
  const cell = Math.max(hi[0]! - lo[0]!, hi[1]! - lo[1]!, hi[2]! - lo[2]!) / cells || 1;
  const pad = 2;
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k]! - lo[k]!) / cell) + pad * 2 + 1) as [number, number, number];
  const grid = new Uint8Array(n[0] * n[1] * n[2]);
  const at = (x: number, y: number, z: number) => {
    const i = Math.floor((x - lo[0]!) / cell) + pad;
    const j = Math.floor((y - lo[1]!) / cell) + pad;
    const k = Math.floor((z - lo[2]!) / cell) + pad;
    return i < 0 || j < 0 || k < 0 || i >= n[0] || j >= n[1] || k >= n[2] ? -1 : (k * n[1] + j) * n[0] + i;
  };
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [index[t]! * 3, index[t + 1]! * 3, index[t + 2]! * 3];
    const [ax, ay, az] = [position[a]!, position[a + 1]!, position[a + 2]!];
    const [ux, uy, uz] = [position[b]! - ax, position[b + 1]! - ay, position[b + 2]! - az];
    const [vx, vy, vz] = [position[c]! - ax, position[c + 1]! - ay, position[c + 2]! - az];
    const steps = Math.min(60, Math.ceil(Math.max(Math.hypot(ux, uy, uz), Math.hypot(vx, vy, vz)) / (cell * 0.7)));
    for (let i = 0; i <= steps; i++) {
      for (let j = 0; j <= steps - i; j++) {
        const [f, g] = steps ? [i / steps, j / steps] : [0, 0];
        const k = at(ax + ux * f + vx * g, ay + uy * f + vy * g, az + uz * f + vz * g);
        if (k >= 0) grid[k] = 1;
      }
    }
  }
  const open = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const [nx, ny, nz] = [normal[i * 3]!, normal[i * 3 + 1]!, normal[i * 3 + 2]!];
    const [px, py, pz] = [position[i * 3]! + nx * cell * 1.3, position[i * 3 + 1]! + ny * cell * 1.3, position[i * 3 + 2]! + nz * cell * 1.3];
    let shut = 0;
    let total = 0;
    for (const [dx, dy, dz] of RAYS) {
      const face = dx * nx + dy * ny + dz * nz;
      if (face < 0.12) continue;
      total += face;
      for (const step of [1, 2.2, 3.8, 6]) {
        const d = step * cell * reach;
        const y = py + dy * d;
        if ((ground && y < Math.max(0, lo[1]!)) || grid[at(px + dx * d, y, pz + dz * d)] === 1) {
          shut += face * (1 - (step - 1) / 8);
          break;
        }
      }
    }
    open[i] = 1 - (total ? shut / total : 0) * depth;
  }
  return open;
}
