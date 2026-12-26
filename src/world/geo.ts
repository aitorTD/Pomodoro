import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { CELLS } from './leaves.ts';
import type { LeafKind } from './leaves.ts';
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

export interface Puff {
  at: Vec3;
  /** Hacia dónde mira la copa en ese punto: decide si le da el sol. */
  normal: Vec3;
  size: number;
  turn?: number;
  color: THREE.ColorRepresentation;
  kind?: LeafKind;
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
  private readonly puffs: Puff[] = [];

  /** Una mata de hojas: un cuadro que mira a la cámara, con la luz de la copa entera. */
  leaf(puff: Puff): this {
    this.puffs.push(puff);
    return this;
  }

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

  private addPuffs(): void {
    // Las piezas sólidas usan la casilla blanca del atlas y no se despliegan.
    for (const part of this.parts) {
      const n = part.attributes.position!.count;
      part.setAttribute('puff', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      const uv = new Float32Array(n * 2);
      for (let i = 0; i < n; i++) uv.set([CELLS.solid[0] + 0.25, CELLS.solid[1] + 0.25], i * 2);
      part.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    }
    const n = this.puffs.length * 6;
    const data = { position: new Float32Array(n * 3), normal: new Float32Array(n * 3), color: new Float32Array(n * 3), puff: new Float32Array(n * 2), uv: new Float32Array(n * 2) };
    const v = new THREE.Vector3();
    this.puffs.forEach(({ at, normal, size, turn = 0, color: tint, kind = 'broad' }, i) => {
      v.set(...normal).normalize();
      color.set(tint);
      const [cu, cv] = CELLS[kind];
      const cos = Math.cos(turn);
      const sin = Math.sin(turn);
      [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]].forEach(([x, y], j) => {
        const k = i * 6 + j;
        data.position.set(at, k * 3);
        data.normal.set([v.x, v.y, v.z], k * 3);
        color.toArray(data.color, k * 3);
        data.puff.set([(x! * cos - y! * sin) * size, (x! * sin + y! * cos) * size], k * 2);
        data.uv.set([cu + 0.25 + x! * 0.242, cv + 0.25 - y! * 0.242], k * 2);
      });
    });
    const geo = new THREE.BufferGeometry();
    for (const [name, width] of [['position', 3], ['normal', 3], ['color', 3], ['puff', 2], ['uv', 2]] as const) {
      geo.setAttribute(name, new THREE.BufferAttribute(data[name], width));
    }
    this.parts.push(geo);
  }

  build(): THREE.BufferGeometry {
    if (this.puffs.length) this.addPuffs();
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
