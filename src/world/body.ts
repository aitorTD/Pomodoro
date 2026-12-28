/**
 * Cuerpos que se doblan. Se modelan como secciones apiladas, cada una con su
 * tinte y con los huesos que la mueven, y todo se funde en una sola malla.
 */
import * as THREE from 'three';
import { openings, packed } from './brush.ts';
import type { Stuff } from './brush.ts';
import type { Placement, Vec3 } from './geo.ts';
import { lerp, smooth } from './math.ts';
import { toon } from './toon.ts';

/** Cuánto manda cada hueso: `[['muslo', 0.5], ['pierna', 0.5]]`. */
export type Grip<B extends string> = B | readonly (readonly [B, number])[];

export interface Ring<B extends string> {
  /** Posición a lo largo del eje. */
  at: number;
  /** Media anchura y medio fondo (o alto, si el eje es z). */
  r: number | readonly [number, number];
  /** Desvío del centro respecto al eje: x y la otra coordenada. */
  off?: readonly [number, number];
  /** Tinte desde aquí hasta la sección siguiente. */
  paint?: THREE.ColorRepresentation;
  grip?: Grip<B>;
  /** 2 es una elipse; más alto, más cuadrado. */
  square?: number;
}

export interface LoftOptions {
  axis?: 'y' | 'z';
  sides?: number;
  /** Secciones intermedias entre dos dadas. */
  detail?: number;
  /** Punto por el que pasa el eje. */
  at?: Vec3;
  /** Color propio para cada cara, para telas con dibujo. */
  weave?: (around: number, along: number) => THREE.ColorRepresentation | null;
  /** Retoca cada punto ya colocado; `f` va de 0 a 1 a lo largo y `a` es el ángulo. */
  shape?: (p: THREE.Vector3, f: number, a: number) => void;
  /** Repinta cada punto: manchas del pelo, colorete, polvo en las botas. */
  dye?: (p: THREE.Vector3, c: THREE.Color, n: THREE.Vector3) => void;
  stuff?: Stuff;
  /** Deja los extremos sin tapar. */
  open?: boolean;
}

const color = new THREE.Color();
const matrix = new THREE.Matrix4();
const point = new THREE.Vector3();
const across = new THREE.Vector3();
const along = new THREE.Vector3();

interface Row {
  p: Float32Array;
  color: THREE.Color;
  grip: [number, number][];
  /** Filas con la misma forma y distinto color comparten normal. */
  twin: boolean;
}

const spline = (a: number, b: number, c: number, d: number, t: number) => {
  const t2 = t * t;
  const t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
};

/**
 * Superficie de una malla de `nu` por `nv` puntos. Con `loop`, el lado final
 * casa con el inicial y comparten normal.
 */
export function grid(nu: number, nv: number, shape: (u: number, v: number) => Vec3, paint?: (u: number, v: number) => THREE.ColorRepresentation, { loop = false, flip = false } = {}): THREE.BufferGeometry {
  const position: number[] = [];
  const tint: number[] = [];
  const index: number[] = [];
  for (let j = 0; j <= nv; j++) {
    for (let i = 0; i <= nu; i++) {
      position.push(...shape(i / nu, j / nv));
      if (paint) color.set(paint(i / nu, j / nv)).toArray(tint, tint.length);
      if (i < nu && j < nv) {
        const k = j * (nu + 1) + i;
        if (flip) index.push(k, k + nu + 1, k + 1, k + 1, k + nu + 1, k + nu + 2);
        else index.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  if (paint) geo.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
  geo.setIndex(index);
  geo.computeVertexNormals();
  if (loop) {
    const n = geo.attributes.normal!;
    for (let j = 0; j <= nv; j++) {
      const [a, b] = [j * (nu + 1), j * (nu + 1) + nu];
      point.set(n.getX(a) + n.getX(b), n.getY(a) + n.getY(b), n.getZ(a) + n.getZ(b)).normalize();
      n.setXYZ(a, point.x, point.y, point.z);
      n.setXYZ(b, point.x, point.y, point.z);
    }
  }
  return geo;
}

/** Cinta con grosor que sigue una superficie: tirantes, cinturones, ribetes. */
export function band(path: readonly { p: Vec3; n: Vec3 }[], width: number | ((t: number) => number), thick: number, steps = path.length * 4): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(path.map(({ p }) => new THREE.Vector3(...p)));
  const face = new THREE.CatmullRomCurve3(path.map(({ n }) => new THREE.Vector3(...n)));
  const [p, d, n, side] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  // Media vuelta por arriba, con los cantos matados.
  const section = [[-1, -0.6], [-1, 0.35], [-0.82, 1], [0.82, 1], [1, 0.35], [1, -0.6]] as const;
  return grid(steps, section.length - 1, (t, v) => {
    const [x, y] = section[Math.round(v * (section.length - 1))]!;
    line.getPoint(t, p);
    line.getTangent(t, d);
    face.getPoint(t, n);
    n.addScaledVector(d, -n.dot(d)).normalize();
    side.crossVectors(d, n);
    const w = (typeof width === 'number' ? width : width(t)) / 2;
    return [p.x + side.x * x * w + n.x * y * thick, p.y + side.y * x * w + n.y * y * thick, p.z + side.z * x * w + n.z * y * thick];
  }, undefined, { flip: true });
}

/** Mechón: una cinta abombada que se afila hacia la punta. */
export function lock(path: readonly Vec3[], out: (p: Vec3) => Vec3, width: number, thick: number, root = 0.5): THREE.BufferGeometry {
  const line = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)));
  const [p, d, n, side] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  return grid(7, 8, (u, v) => {
    line.getPoint(v, p);
    line.getTangent(v, d);
    n.set(...out([p.x, p.y, p.z]));
    n.addScaledVector(d, -n.dot(d)).normalize();
    side.crossVectors(d, n);
    const a = (u - 0.5) * Math.PI * 1.25;
    const full = Math.max(0.04, lerp(root, 1, smooth(0, 0.35, v)) * (1 - v ** 2.4));
    const [x, y] = [Math.sin(a) * width * full * 0.5, (Math.cos(a) - 0.25) * thick * (0.35 + 0.65 * full)];
    return [p.x + side.x * x + n.x * y, p.y + side.y * x + n.y * y, p.z + side.z * x + n.z * y];
  });
}
export class Body<B extends string> {
  private readonly bones: readonly B[];
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly tint: number[] = [];
  private readonly skinIndex: number[] = [];
  private readonly skinWeight: number[] = [];
  private readonly index: number[] = [];
  private readonly spot: number[] = [];
  private stuff: Stuff = 'tela';
  private sealed = 0;
  private sealedIndex = 0;

  constructor(bones: readonly B[]) {
    this.bones = bones;
  }

  /** Material de las piezas que vengan después. */
  of(stuff: Stuff): this {
    this.stuff = stuff;
    return this;
  }

  /**
   * Hornea la sombra de contacto entre las piezas añadidas desde la última
   * vez. Lo que se mueve por separado se sella por separado.
   */
  seal(cells = 40, depth = 0.8, reach = 1): this {
    const from = this.sealed;
    const position = this.position.slice(from * 3);
    if (!position.length) return this;
    const index = this.index.slice(this.sealedIndex).map((i) => i - from);
    const open = openings({ position, normal: this.normal.slice(from * 3), index }, { cells, ground: false, depth, reach });
    for (let i = 0; i < open.length; i++) {
      const k = (from + i) * 4 + 3;
      const kind = Math.floor(this.spot[k]! + 0.004);
      this.spot[k] = kind + Math.max(this.spot[k]! - kind, (1 - open[i]!) * 0.98);
    }
    this.sealed = this.position.length / 3;
    this.sealedIndex = this.index.length;
    return this;
  }

  private grips(grip: Grip<B>): [number, number][] {
    return typeof grip === 'string' ? [[this.bones.indexOf(grip), 1]] : grip.map(([bone, w]) => [this.bones.indexOf(bone), w]);
  }

  private push(p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color, grip: readonly [number, number][]): number {
    this.position.push(p.x, p.y, p.z);
    this.normal.push(n.x, n.y, n.z);
    this.tint.push(c.r, c.g, c.b);
    this.spot.push(p.x, p.y, p.z, packed(this.stuff));
    const top = [...grip].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((sum, [, w]) => sum + w, 0) || 1;
    for (let i = 0; i < 4; i++) {
      this.skinIndex.push(top[i]?.[0] ?? 0);
      this.skinWeight.push((top[i]?.[1] ?? 0) / total);
    }
    return this.position.length / 3 - 1;
  }

  /** Un tubo de sección variable que pasa por las secciones dadas. */
  loft(rings: readonly Ring<B>[], { axis = 'y', sides = 18, detail = 3, at = [0, 0, 0], weave, shape, dye, stuff, open = false }: LoftOptions = {}): this {
    const before = this.stuff;
    if (stuff) this.stuff = stuff;
    let paint: THREE.ColorRepresentation = '#ffffff';
    let grip = this.grips(this.bones[0]!);
    const full = rings.map((ring) => {
      paint = ring.paint ?? paint;
      grip = ring.grip ? this.grips(ring.grip) : grip;
      const [a, b] = typeof ring.r === 'number' ? [ring.r, ring.r] : ring.r;
      return { at: ring.at, a, b, x: ring.off?.[0] ?? 0, o: ring.off?.[1] ?? 0, square: ring.square ?? 2, paint: new THREE.Color(paint), grip };
    });

    const rows: Row[] = [];
    const row = (i: number, t: number, twin: boolean, tint: THREE.Color) => {
      const [r0, r1, r2, r3] = [full[Math.max(0, i - 1)]!, full[i]!, full[Math.min(full.length - 1, i + 1)]!, full[Math.min(full.length - 1, i + 2)]!];
      const mix = (key: 'at' | 'a' | 'b' | 'x' | 'o' | 'square') => spline(r0[key], r1[key], r2[key], r3[key], t);
      const [h, a, b, x, o] = [mix('at'), Math.max(0, mix('a')), Math.max(0, mix('b')), mix('x'), mix('o')];
      const power = 2 / Math.max(1.6, mix('square'));
      const p = new Float32Array(sides * 3);
      for (let k = 0; k < sides; k++) {
        const angle = (k / sides) * Math.PI * 2;
        const cos = Math.cos(angle);
        const sin = Math.sin(angle);
        const u = x + Math.sign(cos) * Math.abs(cos) ** power * a;
        const v = o + Math.sign(sin) * Math.abs(sin) ** power * b;
        if (axis === 'y') point.set(at[0] + u, at[1] + h, at[2] + v);
        else point.set(at[0] + u, at[1] + v, at[2] + h);
        shape?.(point, (i + t) / (full.length - 1), angle);
        p.set([point.x, point.y, point.z], k * 3);
      }
      const held = new Map<number, number>();
      for (const [bone, w] of r1.grip) held.set(bone, w * (1 - t));
      for (const [bone, w] of r2.grip) held.set(bone, (held.get(bone) ?? 0) + w * t);
      rows.push({ p, color: tint, grip: [...held].filter(([, w]) => w > 0.001), twin });
    };
    full.forEach((ring, i) => {
      const last = full[i - 1];
      if (last && !last.paint.equals(ring.paint)) row(i, 0, false, last.paint);
      row(i, 0, !!last && !last.paint.equals(ring.paint), ring.paint);
      if (i < full.length - 1) for (let k = 1; k <= detail; k++) row(i, k / (detail + 1), false, ring.paint);
    });

    // Sentido de las caras: hacia fuera tanto si se modela de arriba abajo como al revés.
    const rising = full.at(-1)!.at > full[0]!.at;
    const out = (axis === 'y') === rising ? 1 : -1;
    const get = (r: number, k: number, v: THREE.Vector3) => v.fromArray(rows[r]!.p, ((k + sides) % sides) * 3);
    const normals = rows.map((_, r) => {
      let lo = r - 1;
      let hi = r + 1;
      if (rows[r]!.twin) lo--;
      if (rows[r + 1]?.twin) hi++;
      lo = Math.max(0, lo);
      hi = Math.min(rows.length - 1, hi);
      return Array.from({ length: sides }, (_, k) => {
        get(hi, k, along).sub(get(lo, k, point));
        get(r, k + 1, across).sub(get(r, k - 1, point));
        const n = new THREE.Vector3().crossVectors(along, across).multiplyScalar(out);
        if (n.lengthSq() < 1e-12) {
          // En la punta del tubo no hay vuelta que medir: mira a lo largo del eje.
          const end = r < rows.length / 2 ? -1 : 1;
          return axis === 'y' ? n.set(0, rising ? end : -end, 0) : n.set(0, 0, rising ? end : -end);
        }
        return n.normalize();
      });
    });

    if (weave) {
      for (let r = 0; r < rows.length - 1; r++) {
        if (rows[r + 1]!.twin) continue;
        for (let k = 0; k < sides; k++) {
          const c = weave(k, r);
          const tint = c ? color.set(c).clone() : rows[r]!.color;
          const corner = (rr: number, kk: number) => this.push(get(rr, kk, point), normals[rr]![(kk + sides) % sides]!, tint, rows[rr]!.grip);
          this.quad(corner(r, k), corner(r, k + 1), corner(r + 1, k), corner(r + 1, k + 1), out);
        }
      }
      this.stuff = before;
      return this;
    }
    const start = this.position.length / 3;
    rows.forEach((data, r) => {
      for (let k = 0; k < sides; k++) {
        get(r, k, point);
        color.copy(data.color);
        dye?.(point, color, normals[r]![k]!);
        this.push(point, normals[r]![k]!, color, data.grip);
      }
    });
    for (let r = 0; r < rows.length - 1; r++) {
      if (rows[r + 1]!.twin) continue;
      for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides;
        this.quad(start + r * sides + k, start + r * sides + next, start + (r + 1) * sides + k, start + (r + 1) * sides + next, out);
      }
    }
    if (!open) {
      for (const [r, step] of [[0, 1], [rows.length - 1, -1]] as const) {
        // La punta se redondea un poco: el centro sobresale respecto al último anillo.
        const middle = new THREE.Vector3();
        const inner = new THREE.Vector3();
        for (let k = 0; k < sides; k++) {
          middle.add(get(r, k, point));
          inner.add(get(r + step, k, point));
        }
        middle.divideScalar(sides);
        inner.divideScalar(sides);
        const size = get(r, 0, point).distanceTo(middle);
        if (size < 1e-4) continue;
        const n = middle.clone().sub(inner).normalize();
        const data = rows[r]!;
        color.copy(data.color);
        dye?.(middle, color, n);
        const c = this.push(middle.addScaledVector(n, size * 0.12), n, color, data.grip);
        for (let k = 0; k < sides; k++) {
          const [a, b] = [start + r * sides + k, start + r * sides + ((k + 1) % sides)];
          if ((step > 0) === out > 0) this.index.push(a, b, c);
          else this.index.push(b, a, c);
        }
      }
    }
    this.stuff = before;
    return this;
  }

  private quad(a: number, b: number, c: number, d: number, out: number): void {
    if (out > 0) this.index.push(a, c, b, b, c, d);
    else this.index.push(a, b, c, b, d, c);
  }

  /** Suma una pieza rígida, o repartida si `grip` es una función de la posición. */
  add(geo: THREE.BufferGeometry, paint: THREE.ColorRepresentation, grip: Grip<B> | ((p: THREE.Vector3) => Grip<B>), { at = [0, 0, 0], rot = [0, 0, 0], scale = 1, top, stuff }: Placement = {}): this {
    const before = this.stuff;
    if (stuff) this.stuff = stuff;
    const own = geo.attributes.color as THREE.BufferAttribute | undefined;
    const made = geo.attributes.spot as THREE.BufferAttribute | undefined;
    const s: Vec3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
    geo.applyMatrix4(matrix.compose(new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)), new THREE.Vector3(...s)));
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox!;
    const p = geo.attributes.position!;
    const n = geo.attributes.normal!;
    const low = new THREE.Color(paint);
    const high = new THREE.Color(top ?? paint);
    const start = this.position.length / 3;
    const fixed = typeof grip === 'function' ? null : this.grips(grip);
    for (let i = 0; i < p.count; i++) {
      point.fromBufferAttribute(p, i);
      across.fromBufferAttribute(n, i);
      if (own) color.fromBufferAttribute(own, i);
      else color.copy(low).lerp(high, top ? (point.y - min.y) / (max.y - min.y || 1) : 0);
      const k = this.push(point, across, color, fixed ?? this.grips((grip as (p: THREE.Vector3) => Grip<B>)(point)));
      if (made) for (let j = 0; j < 4; j++) this.spot[k * 4 + j] = made.getComponent(i, j);
    }
    const mirrored = s[0] * s[1] * s[2] < 0;
    const total = geo.index ? geo.index.count : p.count;
    for (let i = 0; i < total; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => start + (geo.index ? geo.index.getX(i + k) : i + k)) as [number, number, number];
      if (mirrored) this.index.push(a, c, b);
      else this.index.push(a, b, c);
    }
    this.stuff = before;
    geo.dispose();
    return this;
  }

  ball(radius: number, paint: THREE.ColorRepresentation, grip: Grip<B>, place?: Placement, detail = 12): this {
    return this.add(new THREE.SphereGeometry(radius, detail, Math.max(5, Math.round(detail * 0.75))), paint, grip, place);
  }

  tube(top: number, bottom: number, height: number, paint: THREE.ColorRepresentation, grip: Grip<B>, place?: Placement, sides = 12): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, sides), paint, grip, place);
  }

  ring(radius: number, thick: number, paint: THREE.ColorRepresentation, grip: Grip<B>, place?: Placement, arc = Math.PI * 2): this {
    return this.add(new THREE.TorusGeometry(radius, thick, 8, 24, arc), paint, grip, place);
  }

  /** Un cordón que pasa por varios puntos. */
  cord(points: readonly Vec3[], radius: number, paint: THREE.ColorRepresentation, grip: Grip<B> | ((p: THREE.Vector3) => Grip<B>), flat = 1, place: Placement = {}, sides = 8, fine = 4): this {
    const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const cuts = Math.round((points.length - 1) * fine);
    const geo = new THREE.TubeGeometry(curve, cuts, radius, sides);
    if (flat !== 1) {
      // Una cinta: se aplasta hacia su propio centro en la dirección que mira al cuerpo.
      const p = geo.attributes.position!;
      const rows = cuts + 1;
      for (let r = 0; r < rows; r++) {
        curve.getPointAt(r / (rows - 1), along);
        for (let k = 0; k <= sides; k++) {
          const i = r * (sides + 1) + k;
          p.setZ(i, lerp(along.z, p.getZ(i), flat));
        }
      }
      geo.computeVertexNormals();
    }
    return this.add(geo, paint, grip, place);
  }

  build(): THREE.BufferGeometry {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(this.tint, 3));
    geo.setAttribute('spot', new THREE.Float32BufferAttribute(this.spot, 4));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(this.skinIndex, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(this.skinWeight, 4));
    geo.setIndex(this.index);
    return geo;
  }
}

/** Huesos con nombre, colocados en coordenadas del cuerpo en reposo. */
export type Rig<B extends string> = Record<B, THREE.Bone>;

export function skeleton<B extends string>(plan: readonly (readonly [bone: B, parent: B | null, at: Vec3])[], root: THREE.Object3D): Rig<B> {
  const rig = {} as Rig<B>;
  const places = new Map<B, Vec3>();
  for (const [name, parent, at] of plan) {
    const bone = new THREE.Bone();
    const from = parent ? places.get(parent)! : [0, 0, 0];
    bone.position.set(at[0] - from[0]!, at[1] - from[1]!, at[2] - from[2]!);
    (parent ? rig[parent] : root).add(bone);
    rig[name] = bone;
    places.set(name, at);
  }
  return rig;
}

export function skinned<B extends string>(geo: THREE.BufferGeometry, rig: Rig<B>, order: readonly B[], places: readonly Vec3[]): THREE.SkinnedMesh {
  const mesh = new THREE.SkinnedMesh(geo, toon({ rim: 0.5 }));
  // La postura de reposo es la del plano, sin depender de cómo esté puesto ahora.
  const inverses = places.map((p) => new THREE.Matrix4().makeTranslation(-p[0], -p[1], -p[2]));
  mesh.bind(new THREE.Skeleton(order.map((name) => rig[name]), inverses), new THREE.Matrix4());
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;
  return mesh;
}

/* ------------------------------------------------------------------ */
/* Dos huesos que llegan a un punto                                     */
/* ------------------------------------------------------------------ */

const reach = new THREE.Vector3();
const bend = new THREE.Vector3();
const middle = new THREE.Vector3();
const X = new THREE.Vector3();
const Y = new THREE.Vector3();
const Z = new THREE.Vector3();
const basis = new THREE.Matrix4();

/** Gira un hueso que en reposo cuelga hacia -y para que apunte de `from` a `to`. */
function aim(from: THREE.Vector3, to: THREE.Vector3, side: THREE.Vector3, out: THREE.Quaternion): void {
  Y.subVectors(from, to).normalize();
  Z.crossVectors(side, Y).normalize();
  X.crossVectors(Y, Z);
  out.setFromRotationMatrix(basis.makeBasis(X, Y, Z));
}

/**
 * Coloca muslo y pierna (o brazo y antebrazo) para que el extremo toque
 * `target`. `front` es hacia dónde sale la rodilla; con `-front`, el codo.
 */
export function solve(joint: THREE.Vector3, target: THREE.Vector3, upper: number, lower: number, front: THREE.Vector3, flip: 1 | -1, outUpper: THREE.Quaternion, outLower: THREE.Quaternion): void {
  reach.subVectors(target, joint);
  const full = upper + lower;
  // Nunca del todo recta: así la articulación no da tirones al estirarse.
  const d = Math.min(Math.max(reach.length(), Math.abs(upper - lower) + 0.02), full * 0.996);
  reach.normalize();
  bend.copy(front).addScaledVector(reach, -front.dot(reach)).normalize();
  const cos = (upper * upper + d * d - lower * lower) / (2 * upper * d);
  const sin = Math.sqrt(Math.max(0, 1 - cos * cos));
  middle.copy(joint).addScaledVector(reach, upper * cos).addScaledVector(bend, upper * sin);
  const side = across.crossVectors(bend, reach).multiplyScalar(flip).normalize();
  aim(joint, middle, side, outUpper);
  point.copy(joint).addScaledVector(reach, d);
  aim(middle, point, side, outLower);
}
