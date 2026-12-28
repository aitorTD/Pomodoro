import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { openings, packed } from './brush.ts';
import type { Stuff } from './brush.ts';
import { CELLS } from './leaves.ts';
import type { LeafKind } from './leaves.ts';
import { clamp, lerp, noise, rng } from './math.ts';
import type { Rng } from './math.ts';

export type Vec3 = readonly [number, number, number];

export interface Placement {
  at?: Vec3;
  rot?: Vec3;
  scale?: number | Vec3;
  /** Color de la parte alta: pinta un degradado vertical. */
  top?: THREE.ColorRepresentation;
  /** Caras planas, para picos y cristales. */
  flat?: boolean;
  /** Normales hacia arriba: hierba y flores reciben la misma luz que el suelo. */
  lit?: boolean;
  /** Irregularidad de la superficie, en unidades. */
  rough?: number;
  /** De qué está hecho. */
  stuff?: Stuff;
}

export interface Puff {
  at: Vec3;
  /** Hacia dónde mira la copa en ese punto: decide si le da el sol. */
  normal: Vec3;
  size: number;
  turn?: number;
  color: THREE.ColorRepresentation;
  kind?: LeafKind;
  /** Alto respecto al ancho. */
  tall?: number;
  /** Conserva su color aunque la copia lleve tinte: tallos bajo una flor. */
  fixed?: boolean;
}

const matrix = new THREE.Matrix4();
const normalMatrix = new THREE.Matrix3();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler();
const color = new THREE.Color();
const colorTop = new THREE.Color();
const v = new THREE.Vector3();

const compose = ({ at = [0, 0, 0], rot = [0, 0, 0], scale = 1 }: Placement): THREE.Matrix4 => {
  const s: Vec3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
  return matrix.compose(new THREE.Vector3(...at), quaternion.setFromEuler(euler.set(...rot)), new THREE.Vector3(...s));
};

/** Mezcla dos colores; el resultado sirve de tinte. */
const mixer = new THREE.Color();
export const blend = (from: THREE.ColorRepresentation, to: THREE.ColorRepresentation, f: number): number =>
  mixer.set(from).lerp(color.set(to), clamp(f, 0, 1)).getHex();

/**
 * Modela un objeto sumando piezas pintadas y lo funde en una sola geometría,
 * para dibujarlo de una sola vez. El color va en los vértices; el material y
 * la sombra de contacto, en `spot`.
 */
export class Sculpt {
  private position: number[] = [];
  private normal: number[] = [];
  private tint: number[] = [];
  private spot: number[] = [];
  private index: number[] = [];
  /** Despliegue de cada vértice: cero en lo sólido, el cuadro en las hojas que vienen de otra pieza. */
  private spread: number[] = [];
  private uv: number[] = [];
  private readonly puffs: Puff[] = [];
  private leafy = false;
  private stuff: Stuff = 'liso';
  /** Azar propio de cada escultura: siempre sale igual. */
  readonly random: Rng;

  constructor(seed = 1) {
    this.random = rng(seed);
  }

  /** Material de las piezas que vengan después. */
  of(stuff: Stuff): this {
    this.stuff = stuff;
    return this;
  }

  /** Una mata de hojas: un cuadro que mira a la cámara, con la luz de la copa entera. */
  leaf(puff: Puff): this {
    this.puffs.push(puff);
    return this;
  }

  add(geo: THREE.BufferGeometry, paint: THREE.ColorRepresentation, place: Placement = {}): this {
    const own = geo.attributes.color as THREE.BufferAttribute | undefined;
    if (place.rough) geo = roughen(geo, place.rough);
    if (place.flat) {
      if (geo.index) geo = geo.toNonIndexed();
      geo.computeVertexNormals();
    } else if (place.rough) geo.computeVertexNormals();
    const p = geo.attributes.position!;
    const n = geo.attributes.normal!;
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox!;
    color.set(paint);
    colorTop.set(place.top ?? paint);
    const { scale = 1 } = place;
    const s: Vec3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
    const spread = [(max.x - min.x) * s[0], (max.y - min.y) * s[1], (max.z - min.z) * s[2]] as const;
    // La veta corre a lo largo: el eje más largo pasa a ser la vertical del dibujo.
    const long = spread[0] > spread[1] * 1.15 && spread[0] > spread[2] ? 0 : spread[2] > spread[1] * 1.15 && spread[2] > spread[0] ? 2 : 1;
    const order = [[1, 0, 2], [0, 1, 2], [0, 2, 1]][place.stuff === 'muro' || place.stuff === 'tablas' || place.stuff === 'estrato' ? 1 : long]!;
    const stuff = place.stuff ?? this.stuff;
    // Muros y tablas llevan su propio aparejo: se dibujan donde están.
    const laid = stuff === 'muro' || stuff === 'tablas' || stuff === 'estrato';
    const shift = laid ? [0, 0, 0] : [this.random() * 7, this.random() * 7, this.random() * 7];
    compose(place);
    normalMatrix.getNormalMatrix(matrix);
    const start = this.position.length / 3;
    const kind = packed(stuff);
    const flip = s[0] * s[1] * s[2] < 0;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const local = [v.x * Math.abs(s[0]), v.y * Math.abs(s[1]), v.z * Math.abs(s[2])];
      const t = place.top ? (v.y - min.y) / (max.y - min.y || 1) : 0;
      if (own) this.tint.push(own.getX(i), own.getY(i), own.getZ(i));
      else this.tint.push(lerp(color.r, colorTop.r, t), lerp(color.g, colorTop.g, t), lerp(color.b, colorTop.b, t));
      this.spot.push(local[order[0]!]! + shift[0]!, local[order[1]!]! + shift[1]!, local[order[2]!]! + shift[2]!, kind);
      this.spread.push(0, 0);
      this.uv.push(...CELLS.solid);
      v.applyMatrix4(matrix);
      this.position.push(v.x, v.y, v.z);
      if (place.lit) this.normal.push(0, 1, 0);
      else {
        v.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize();
        this.normal.push(v.x, v.y, v.z);
      }
    }
    const total = geo.index ? geo.index.count : p.count;
    for (let i = 0; i < total; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => start + (geo.index ? geo.index.getX(i + k) : i + k)) as [number, number, number];
      if (flip) this.index.push(a, c, b);
      else this.index.push(a, b, c);
    }
    geo.dispose();
    return this;
  }

  box([w, h, d]: Vec3, paint: THREE.ColorRepresentation, place?: Placement): this {
    // Caras grandes con vértices por medio, para que la sombra de contacto tenga dónde apoyarse.
    const cut = (x: number) => clamp(Math.round(x / 0.55), 1, 12);
    return this.add(new THREE.BoxGeometry(w, h, d, cut(w), cut(h), cut(d)), paint, place);
  }

  soft(size: Vec3, radius: number, paint: THREE.ColorRepresentation, place?: Placement): this {
    return this.add(new RoundedBoxGeometry(...size, 2, radius), paint, place);
  }

  /** Tabla, sillar o teja: un bloque de cantos matados, con `skew` metros de mano poco firme. */
  slab(size: Vec3, paint: THREE.ColorRepresentation, place: Placement = {}, bevel = 0.018, skew = 0): this {
    return this.add(chamfer(size, Math.min(bevel, Math.min(...size) * 0.42), skew, this.random), paint, place);
  }

  ball(radius: number, paint: THREE.ColorRepresentation, place?: Placement, detail = 14): this {
    return this.add(new THREE.SphereGeometry(radius, detail, Math.max(4, Math.round(detail * 0.7))), paint, place);
  }

  tube(top: number, bottom: number, height: number, paint: THREE.ColorRepresentation, place?: Placement, sides = 10): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, sides, clamp(Math.round(height / 0.5), 1, 10)), paint, place);
  }

  cone(radius: number, height: number, paint: THREE.ColorRepresentation, place?: Placement, sides = 9): this {
    return this.add(new THREE.ConeGeometry(radius, height, sides), paint, place);
  }

  pill(radius: number, length: number, paint: THREE.ColorRepresentation, place?: Placement): this {
    return this.add(new THREE.CapsuleGeometry(radius, length, 4, 10), paint, place);
  }

  ring(radius: number, tube: number, paint: THREE.ColorRepresentation, place?: Placement, arc = Math.PI * 2): this {
    return this.add(new THREE.TorusGeometry(radius, tube, 7, 20, arc), paint, place);
  }

  /** Perfil que da la vuelta al eje vertical: pares de radio y altura. */
  turned(profile: readonly (readonly [number, number])[], paint: THREE.ColorRepresentation, place?: Placement, sides = 18): this {
    // Lo que se cierra en el eje mira siempre hacia fuera, venga el perfil como venga.
    const [first, last] = [profile[0]!, profile.at(-1)!];
    if (Math.min(first[0], last[0]) < 0.002) {
      const volume = profile.reduce((sum, [r, y], i) => (i ? sum + (r + profile[i - 1]![0]) ** 2 * (y - profile[i - 1]![1]) : 0), 0);
      if (volume < -1e-7 || (Math.abs(volume) <= 1e-7 && first[0] < last[0])) profile = [...profile].reverse();
    }
    return this.add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides), paint, place);
  }

  /**
   * Roca: un bloque cortado por varios planos con los cantos gastados. Las
   * aristas quedan algo más claras, como en una acuarela.
   */
  rock(radius: number, paint: THREE.ColorRepresentation, place: Placement = {}, detail = 2): this {
    const tall = place.top;
    const geo = boulder(radius, detail, this.random, paint, tall ?? paint);
    return this.add(geo, paint, { stuff: 'piedra', ...place });
  }

  /** Rama, raíz, cuerda o viga curva: un tubo que pasa por varios puntos con grosor variable. */
  limb(points: readonly Vec3[], radii: readonly number[], paint: THREE.ColorRepresentation, { sides = 8, steps = 4, rough = 0, twist = 0, ...place }: Placement & { sides?: number; steps?: number; twist?: number } = {}): this {
    return this.add(limbGeometry(points, radii, sides, steps, rough, twist), paint, place);
  }

  /** Superficie que da una función de dos coordenadas entre 0 y 1. Se ve por las dos caras. */
  sheet(nu: number, nv: number, shape: (u: number, v: number) => Vec3, paint: THREE.ColorRepresentation | ((u: number, v: number) => THREE.ColorRepresentation), place: Placement & { single?: boolean } = {}): this {
    const position: number[] = [];
    const tint: number[] = [];
    const index: number[] = [];
    const uv: number[] = [];
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const [a, b] = [i / nu, j / nv];
        position.push(...shape(a, b));
        uv.push(a, b);
        color.set(typeof paint === 'function' ? paint(a, b) : paint).toArray(tint, tint.length);
        if (i < nu && j < nv) {
          const k = j * (nu + 1) + i;
          index.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1);
        }
      }
    }
    const make = (order: number[]) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
      geo.setIndex(order);
      geo.computeVertexNormals();
      return geo;
    };
    this.add(make(index), '#ffffff', place);
    if (!place.single) this.add(make([...index].reverse()), '#ffffff', place);
    return this;
  }

  /** Añade otra escultura ya terminada, recolocada. */
  include(other: THREE.BufferGeometry, place: Placement = {}): this {
    compose(place);
    normalMatrix.getNormalMatrix(matrix);
    const start = this.position.length / 3;
    const [p, n, c, s] = [other.attributes.position!, other.attributes.normal!, other.attributes.color!, other.attributes.spot!];
    const { puff, uv } = other.attributes;
    const size = typeof place.scale === 'number' ? place.scale : 1;
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i).applyMatrix4(matrix);
      this.position.push(v.x, v.y, v.z);
      v.fromBufferAttribute(n, i).applyMatrix3(normalMatrix).normalize();
      this.normal.push(v.x, v.y, v.z);
      this.tint.push(c.getX(i), c.getY(i), c.getZ(i));
      this.spot.push(s.getX(i), s.getY(i), s.getZ(i), s.getW(i));
      this.spread.push(puff ? puff.getX(i) * size : 0, puff ? puff.getY(i) * size : 0);
      this.uv.push(...(uv ? [uv.getX(i), uv.getY(i)] : CELLS.solid));
      this.leafy ||= !!puff;
    }
    for (let i = 0; i < other.index!.count; i++) this.index.push(start + other.index!.getX(i));
    return this;
  }

  /** Repinta cada vértice según dónde ha quedado: musgo, hollín, polvo. */
  wash(paint: THREE.ColorRepresentation, amount: (x: number, y: number, z: number, up: number) => number): this {
    color.set(paint);
    for (let i = 0; i < this.position.length; i += 3) {
      const k = clamp(amount(this.position[i]!, this.position[i + 1]!, this.position[i + 2]!, this.normal[i + 1]!), 0, 1);
      this.tint[i] = lerp(this.tint[i]!, color.r, k);
      this.tint[i + 1] = lerp(this.tint[i + 1]!, color.g, k);
      this.tint[i + 2] = lerp(this.tint[i + 2]!, color.b, k);
    }
    return this;
  }

  /** Lo sólido usa la casilla blanca del atlas y no se despliega; las hojas, sí. */
  private leaves(): { puff: number[]; uv: number[] } {
    const { spread: puff, uv } = this;
    this.puffs.forEach(({ at, normal, size, turn = 0, color: tint, kind = 'broad', tall = 1, fixed }) => {
      v.set(...normal).normalize();
      color.set(tint);
      const [cu, cv, half] = CELLS[kind];
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      const start = this.position.length / 3;
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
        this.position.push(...at);
        this.normal.push(v.x, v.y, v.z);
        this.tint.push(color.r, color.g, color.b);
        this.spot.push(fixed ? 1 : 0, 0, 0, 0);
        puff.push((x * cos - y * tall * sin) * size, (x * sin + y * tall * cos) * size);
        uv.push(cu! + x * half!, cv! - y * half!);
      }
      this.index.push(start, start + 1, start + 2, start, start + 2, start + 3);
    });
    return { puff, uv };
  }

  /** `shade` hornea la sombra de contacto; `cells` es la finura de la rejilla. */
  build({ shade = true, cells = 44, ground = true, reach = 1 } = {}): THREE.BufferGeometry {
    if (shade && this.position.length) {
      const { position, normal, index } = this;
      const open = openings({ position, normal, index }, { cells, ground, reach });
      for (let i = 0; i < open.length; i++) {
        const packed = this.spot[i * 4 + 3]!;
        const kind = Math.floor(packed + 0.004);
        // Las piezas que ya venían con su sombra la conservan si es más honda.
        if (kind) this.spot[i * 4 + 3] = kind + Math.max(packed - kind, (1 - open[i]!) * 0.98);
      }
    }
    const geo = new THREE.BufferGeometry();
    if (this.puffs.length || this.leafy) {
      const { puff, uv } = this.leaves();
      geo.setAttribute('puff', new THREE.Float32BufferAttribute(puff, 2));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.tint, 3));
    geo.setAttribute('spot', new THREE.Float32BufferAttribute(this.spot, 4));
    geo.setIndex(this.index);
    geo.computeBoundingSphere();
    this.position = this.normal = this.tint = this.spot = this.index = this.spread = this.uv = [];
    return geo;
  }
}

/** Bloque de cantos matados con 24 vértices: caras planas y biseles que redondean la luz. */
function chamfer([w, h, d]: Vec3, bevel: number, skew: number, random: Rng): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const half = [w / 2, h / 2, d / 2];
  // Cada esquina tiene tres vértices, uno por cara.
  const id = (c: number, axis: number) => c * 3 + axis;
  for (let c = 0; c < 8; c++) {
    const sign = [c & 1 ? 1 : -1, c & 2 ? 1 : -1, c & 4 ? 1 : -1];
    const off = [0, 1, 2].map(() => (random() - 0.5) * 2 * skew);
    for (let axis = 0; axis < 3; axis++) {
      for (let k = 0; k < 3; k++) position.push(sign[k]! * (half[k]! - (k === axis ? 0 : bevel)) + off[k]!);
      for (let k = 0; k < 3; k++) normal.push(k === axis ? sign[k]! : 0);
    }
  }
  const p = (i: number) => new THREE.Vector3().fromArray(position, i * 3);
  const face = (...ids: number[]) => {
    const [a, b, c] = [p(ids[0]!), p(ids[1]!), p(ids[2]!)];
    const out = b.sub(a).cross(c.sub(a)).dot(p(ids[0]!).add(p(ids[1]!)).add(p(ids[2]!))) > 0;
    const order = out ? ids : [...ids].reverse();
    for (let i = 1; i < order.length - 1; i++) index.push(order[0]!, order[i]!, order[i + 1]!);
  };
  for (let axis = 0; axis < 3; axis++) {
    const [u, q] = [(axis + 1) % 3, (axis + 2) % 3];
    for (const s of [0, 1]) {
      const c = (a: number, b: number) => (s << axis) | (a << u) | (b << q);
      face(id(c(0, 0), axis), id(c(1, 0), axis), id(c(1, 1), axis), id(c(0, 1), axis));
    }
    // Las cuatro aristas que corren a lo largo de este eje.
    for (const a of [0, 1]) {
      for (const b of [0, 1]) {
        const c = (s: number) => (s << axis) | (a << u) | (b << q);
        face(id(c(0), u), id(c(1), u), id(c(1), q), id(c(0), q));
      }
    }
  }
  for (let c = 0; c < 8; c++) face(id(c, 0), id(c, 1), id(c, 2));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setIndex(index);
  return geo;
}

const spheres = new Map<number, THREE.BufferGeometry>();
function globe(detail: number): THREE.BufferGeometry {
  let hit = spheres.get(detail);
  if (!hit) {
    const raw = new THREE.IcosahedronGeometry(1, detail);
    raw.deleteAttribute('uv');
    raw.deleteAttribute('normal');
    spheres.set(detail, (hit = mergeVertices(raw, 1e-4)));
  }
  return hit;
}

function boulder(radius: number, detail: number, random: Rng, low: THREE.ColorRepresentation, high: THREE.ColorRepresentation): THREE.BufferGeometry {
  const geo = globe(detail + 1).clone();
  // Seis planos la encierran y otros tantos la tallan al bies.
  const cuts: [number, number, number, number][] = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]].map(([x, y, z]) => [x!, y!, z!, 0.86 + random() * 0.14]);
  for (let i = 0; i < 9; i++) {
    const y = random() * 1.5 - 0.5;
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    cuts.push([Math.cos(a) * r, y, Math.sin(a) * r, 0.7 + random() * 0.26]);
  }
  const p = geo.attributes.position!;
  const tint = new Float32Array(p.count * 3);
  const [a, b] = [new THREE.Color(low), new THREE.Color(high)];
  const seed = random() * 50;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let sum = 0;
    let most = 0;
    for (const [x, y, z, h] of cuts) {
      const k = Math.max(0, (v.x * x + v.y * y + v.z * z) / h) ** 17;
      sum += k;
      most = Math.max(most, k);
    }
    const edge = 1 - most / sum;
    const r = radius * sum ** (-1 / 17) * (1 + noise(v.x * 2.3 + seed, v.y * 2.3 + v.z * 1.9) * 0.05);
    p.setXYZ(i, v.x * r, v.y * r, v.z * r);
    color.copy(a).lerp(b, clamp(0.5 + v.y * 0.55 + noise(v.x * 3 + seed, v.z * 3 + v.y) * 0.18, 0, 1)).multiplyScalar(0.94 + edge * 0.32).toArray(tint, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  geo.computeVertexNormals();
  return geo;
}

function limbGeometry(points: readonly Vec3[], radii: readonly number[], sides: number, steps: number, rough: number, twist: number): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
  const rows = Math.max(1, (points.length - 1) * steps);
  const { tangents, normals, binormals } = curve.computeFrenetFrames(rows);
  const position: number[] = [];
  const index: number[] = [];
  const at = new THREE.Vector3();
  const n = radii.length - 1;
  const ring = sides + 1;
  for (let r = 0; r <= rows; r++) {
    const t = r / rows;
    curve.getPointAt(t, at);
    const x = t * n;
    const i = Math.min(Math.floor(x), n - 1);
    const f = x - i;
    const radius = n < 1 ? radii[0]! : lerp(radii[i]!, radii[i + 1]!, f * f * (3 - 2 * f));
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2 + twist * t;
      const wide = radius * (1 + (rough ? noise(Math.cos(a) * 1.6 + r * 0.33 + points[0]![0] * 3, Math.sin(a) * 1.6 + r * 0.21) * rough : 0));
      position.push(
        at.x + (normals[r]!.x * Math.cos(a) + binormals[r]!.x * Math.sin(a)) * wide,
        at.y + (normals[r]!.y * Math.cos(a) + binormals[r]!.y * Math.sin(a)) * wide,
        at.z + (normals[r]!.z * Math.cos(a) + binormals[r]!.z * Math.sin(a)) * wide,
      );
      if (r < rows && k < sides) {
        const i0 = r * ring + k;
        index.push(i0, i0 + 1, i0 + ring, i0 + 1, i0 + ring + 1, i0 + ring);
      }
    }
  }
  // Tapas en los dos extremos.
  for (const [r, out] of [[0, -1], [rows, 1]] as const) {
    curve.getPointAt(r / rows, at).addScaledVector(tangents[r]!, out * (radii[r ? n : 0]! * 0.25));
    const c = position.length / 3;
    position.push(at.x, at.y, at.z);
    for (let k = 0; k < sides; k++) {
      const i0 = r * ring + k;
      if (out > 0) index.push(i0, i0 + 1, c);
      else index.push(i0 + 1, i0, c);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  // La costura comparte normal.
  const m = geo.attributes.normal!;
  for (let r = 0; r <= rows; r++) {
    const [i0, i1] = [r * ring, r * ring + sides];
    v.fromBufferAttribute(m, i0).add(at.fromBufferAttribute(m, i1)).normalize();
    m.setXYZ(i0, v.x, v.y, v.z);
    m.setXYZ(i1, v.x, v.y, v.z);
  }
  return geo;
}

/** Desplaza los vértices según su posición, así las caras vecinas no se separan. */
function roughen(geo: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const p = geo.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const k = 3.1;
    p.setXYZ(
      i,
      x + noise(x * k + 7, y * k + z * 2.3) * amount,
      y + noise(y * k + 19, z * k + x * 1.7) * amount,
      z + noise(z * k + 31, x * k + y * 2.9) * amount,
    );
  }
  return geo;
}
