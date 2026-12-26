import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { noise } from './math.ts';

export type Vec3 = readonly [number, number, number];

export interface Placement {
  at?: Vec3;
  rot?: Vec3;
  scale?: number | Vec3;
  /** Color de la parte alta: pinta un degradado vertical. */
  top?: THREE.ColorRepresentation;
  /** Caras planas, para rocas y picos. */
  flat?: boolean;
  /** Normales hacia arriba: hierba y flores reciben la misma luz que el suelo. */
  lit?: boolean;
  /** Irregularidad de la superficie, en unidades. */
  rough?: number;
}

const matrix = new THREE.Matrix4();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler();
const color = new THREE.Color();
const colorTop = new THREE.Color();

/**
 * Modela un objeto sumando piezas pintadas y lo funde en una sola geometría
 * con el color en los vértices, para dibujarlo de una sola vez.
 */
export class Sculpt {
  private readonly parts: THREE.BufferGeometry[] = [];

  add(source: THREE.BufferGeometry, paint: THREE.ColorRepresentation, place: Placement = {}): this {
    let geo = source.index ? source.toNonIndexed() : source.clone();
    source.dispose();
    for (const name of Object.keys(geo.attributes)) {
      if (name !== 'position' && name !== 'normal') geo.deleteAttribute(name);
    }
    geo.clearGroups();
    if (place.rough) geo = roughen(geo, place.rough);
    if (place.flat) geo.computeVertexNormals();

    const position = geo.attributes.position!;
    geo.computeBoundingBox();
    const { min, max } = geo.boundingBox!;
    const colors = new Float32Array(position.count * 3);
    color.set(paint);
    colorTop.set(place.top ?? paint);
    const c = new THREE.Color();
    for (let i = 0; i < position.count; i++) {
      const t = place.top ? (position.getY(i) - min.y) / (max.y - min.y || 1) : 0;
      c.copy(color).lerp(colorTop, t).toArray(colors, i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = place;
    const s: Vec3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
    matrix.compose(
      new THREE.Vector3(...at),
      quaternion.setFromEuler(euler.set(...rot)),
      new THREE.Vector3(...s),
    );
    geo.applyMatrix4(matrix);
    if (place.lit) {
      const normal = geo.attributes.normal!;
      for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
    }
    this.parts.push(geo);
    return this;
  }

  box(size: Vec3, paint: THREE.ColorRepresentation, place?: Placement): this {
    return this.add(new THREE.BoxGeometry(...size), paint, place);
  }

  soft(size: Vec3, radius: number, paint: THREE.ColorRepresentation, place?: Placement): this {
    return this.add(new RoundedBoxGeometry(...size, 2, radius), paint, place);
  }

  ball(radius: number, paint: THREE.ColorRepresentation, place?: Placement, detail = 14): this {
    return this.add(new THREE.SphereGeometry(radius, detail, Math.max(4, Math.round(detail * 0.7))), paint, place);
  }

  tube(top: number, bottom: number, height: number, paint: THREE.ColorRepresentation, place?: Placement, sides = 10): this {
    return this.add(new THREE.CylinderGeometry(top, bottom, height, sides), paint, place);
  }

  cone(radius: number, height: number, paint: THREE.ColorRepresentation, place?: Placement, sides = 9): this {
    return this.add(new THREE.ConeGeometry(radius, height, sides), paint, place);
  }

  pill(radius: number, length: number, paint: THREE.ColorRepresentation, place?: Placement): this {
    return this.add(new THREE.CapsuleGeometry(radius, length, 5, 12), paint, place);
  }

  ring(radius: number, tube: number, paint: THREE.ColorRepresentation, place?: Placement, arc = Math.PI * 2): this {
    return this.add(new THREE.TorusGeometry(radius, tube, 7, 18, arc), paint, place);
  }

  rock(radius: number, paint: THREE.ColorRepresentation, place: Placement = {}, detail = 1): this {
    return this.add(new THREE.IcosahedronGeometry(radius, detail), paint, {
      rough: radius * 0.28,
      flat: true,
      ...place,
    });
  }

  /** Añade otra escultura ya terminada, recolocada. */
  include(other: THREE.BufferGeometry, place: Placement = {}): this {
    const geo = other.index ? other.toNonIndexed() : other.clone();
    const { at = [0, 0, 0], rot = [0, 0, 0], scale = 1 } = place;
    const s: Vec3 = typeof scale === 'number' ? [scale, scale, scale] : scale;
    geo.applyMatrix4(
      matrix.compose(
        new THREE.Vector3(...at),
        quaternion.setFromEuler(euler.set(...rot)),
        new THREE.Vector3(...s),
      ),
    );
    this.parts.push(geo);
    return this;
  }

  build(): THREE.BufferGeometry {
    const merged = mergeGeometries(this.parts);
    this.parts.forEach((p) => p.dispose());
    const indexed = mergeVertices(merged, 1e-4);
    merged.dispose();
    indexed.computeBoundingSphere();
    return indexed;
  }
}

/** Desplaza los vértices según su posición, así las caras vecinas no se separan. */
function roughen(geo: THREE.BufferGeometry, amount: number): THREE.BufferGeometry {
  const p = geo.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const y = p.getY(i);
    const z = p.getZ(i);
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

const hulls = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

/** Casco con normales continuas: se dibuja del revés y engordado para hacer el contorno. */
export function hullOf(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  const hit = hulls.get(geo);
  if (hit) return hit;
  const bare = new THREE.BufferGeometry();
  bare.setAttribute('position', geo.attributes.position!.clone());
  if (geo.index) bare.setIndex(geo.index.clone());
  const hull = mergeVertices(bare, 2e-3);
  hull.computeVertexNormals();
  hull.computeBoundingSphere();
  hulls.set(geo, hull);
  return hull;
}
