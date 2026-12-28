/**
 * Arcilla: volúmenes que se funden unos con otros en una sola piel continua.
 * Es para lo que no tiene costuras, como el cuerpo de un animal. Cada volumen
 * lleva el hueso que lo mueve, y la piel se reparte entre los más cercanos.
 */
import * as THREE from 'three';
import type { Vec3 } from './geo.ts';

interface Lump<B extends string> {
  bone: B;
  /** Cuánto se funde con lo que ya hay. */
  melt: number;
  /** Vacía en vez de llenar: cuencas, pliegues. */
  carve: boolean;
  low: Vec3;
  high: Vec3;
  distance: (x: number, y: number, z: number) => number;
}

/** Unión redondeada de dos distancias. */
const melted = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

export class Clay<B extends string> {
  private readonly lumps: Lump<B>[] = [];
  private readonly melt: number;
  /** Relieve fino de la superficie, en metros: pelo largo, lana. */
  rough: ((x: number, y: number, z: number) => number) | null = null;

  constructor(melt: number) {
    this.melt = melt;
  }

  /** Huso entre dos puntos, con un radio en cada extremo. */
  limb(bone: B, a: Vec3, b: Vec3, ra: number, rb = ra, melt = this.melt): this {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = dx * dx + dy * dy + dz * dz || 1e-9;
    const r = Math.max(ra, rb);
    this.lumps.push({
      bone, melt, carve: false,
      low: [Math.min(a[0], b[0]) - r, Math.min(a[1], b[1]) - r, Math.min(a[2], b[2]) - r],
      high: [Math.max(a[0], b[0]) + r, Math.max(a[1], b[1]) + r, Math.max(a[2], b[2]) + r],
      distance: (x, y, z) => {
        const px = x - a[0];
        const py = y - a[1];
        const pz = z - a[2];
        const t = Math.min(1, Math.max(0, (px * dx + py * dy + pz * dz) / l2));
        const ex = px - dx * t;
        const ey = py - dy * t;
        const ez = pz - dz * t;
        return Math.sqrt(ex * ex + ey * ey + ez * ez) - (ra + (rb - ra) * (t * t * (3 - 2 * t) * 0.5 + t * 0.5));
      },
    });
    return this;
  }

  /** Bola achatada por ejes, girada si hace falta. */
  ball(bone: B, at: Vec3, radii: Vec3 | number, { rot, melt = this.melt, carve = false }: { rot?: Vec3; melt?: number; carve?: boolean } = {}): this {
    const [a, b, c] = typeof radii === 'number' ? [radii, radii, radii] : radii;
    const r = Math.max(a, b, c);
    const e = rot && new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...rot)).invert().elements;
    this.lumps.push({
      bone, melt, carve,
      low: [at[0] - r, at[1] - r, at[2] - r], high: [at[0] + r, at[1] + r, at[2] + r],
      distance: (x, y, z) => {
        const dx = x - at[0];
        const dy = y - at[1];
        const dz = z - at[2];
        const px = (e ? e[0]! * dx + e[4]! * dy + e[8]! * dz : dx) / a;
        const py = (e ? e[1]! * dx + e[5]! * dy + e[9]! * dz : dy) / b;
        const pz = (e ? e[2]! * dx + e[6]! * dy + e[10]! * dz : dz) / c;
        const k0 = Math.sqrt(px * px + py * py + pz * pz);
        const k1 = Math.sqrt((px * px) / (a * a) + (py * py) / (b * b) + (pz * pz) / (c * c));
        return k1 < 1e-9 ? -Math.min(a, b, c) : (k0 * (k0 - 1)) / k1;
      },
    });
    return this;
  }

  private distance(x: number, y: number, z: number): number {
    let d = 1e3;
    for (const lump of this.lumps) {
      // Lo que queda más lejos que la fusión no cambia nada: basta con mirar su caja.
      const { low, high } = lump;
      const bx = Math.max(low[0] - x, x - high[0], 0);
      const by = Math.max(low[1] - y, y - high[1], 0);
      const bz = Math.max(low[2] - z, z - high[2], 0);
      const reach = (lump.carve ? -d : d) + lump.melt;
      if (reach < 0 || bx * bx + by * by + bz * bz > reach * reach) continue;
      const one = lump.distance(x, y, z);
      d = lump.carve ? -melted(-d, one, lump.melt) : melted(d, one, lump.melt);
    }
    return this.rough ? d - this.rough(x, y, z) : d;
  }

  /** Lleva un punto a `gap` de la piel; con `out`, solo si está más dentro. Para vestir lo modelado. */
  settle([x, y, z]: Vec3, gap = 0, out = false): Vec3 {
    const e = 0.002;
    for (let i = 0; i < 4; i++) {
      const d = this.distance(x, y, z);
      if (Math.abs(d - gap) < e * 0.2 || (out && d >= gap)) break;
      const [gx, gy, gz] = [this.distance(x + e, y, z) - this.distance(x - e, y, z), this.distance(x, y + e, z) - this.distance(x, y - e, z), this.distance(x, y, z + e) - this.distance(x, y, z - e)];
      const l = Math.hypot(gx, gy, gz) || 1;
      const k = (gap - d) / l;
      [x, y, z] = [x + gx * k, y + gy * k, z + gz * k];
    }
    return [x, y, z];
  }

  /** Qué huesos mandan en un punto: los de los volúmenes que tiene más cerca. */
  grip(soft: number): (p: THREE.Vector3) => readonly (readonly [B, number])[] {
    const solid = this.lumps.filter((lump) => !lump.carve);
    const near = new Float64Array(solid.length);
    return ({ x, y, z }) => {
      let best = Infinity;
      solid.forEach(({ low, high, distance }, i) => {
        // A más de esta distancia de su caja ya no pesaría nada.
        const [bx, by, bz] = [Math.max(low[0] - x, x - high[0], 0), Math.max(low[1] - y, y - high[1], 0), Math.max(low[2] - z, z - high[2], 0)];
        const reach = best + soft * 4.7;
        near[i] = reach > 0 && bx * bx + by * by + bz * bz > reach * reach ? Infinity : distance(x, y, z);
        best = Math.min(best, near[i]!);
      });
      const sum = new Map<B, number>();
      solid.forEach(({ bone }, i) => {
        const w = Math.exp(-(near[i]! - best) / soft);
        // Dos volúmenes del mismo hueso no suman el doble.
        if (w > 0.01) sum.set(bone, Math.max(sum.get(bone) ?? 0, w));
      });
      return [...sum];
    };
  }

  /** Saca la piel con triángulos del tamaño de `cell`, pintada punto a punto. */
  skin(cell: number, paint: (p: THREE.Vector3, n: THREE.Vector3) => THREE.ColorRepresentation): THREE.BufferGeometry {
    const low = [0, 1, 2].map((k) => Math.min(...this.lumps.map((l) => l.low[k]!)) - cell * 2);
    const size = [0, 1, 2].map((k) => Math.ceil((Math.max(...this.lumps.map((l) => l.high[k]!)) + cell * 2 - low[k]!) / cell));
    const [nx, ny, nz] = size as [number, number, number];
    const [sx, sy] = [nx + 1, (nx + 1) * (ny + 1)];
    const field = new Float32Array(sy * (nz + 1)).fill(1);
    // Primero a bulto: solo se mira de cerca lo que cae junto a la piel.
    const block = 5;
    for (let k = 0; k <= nz; k += block) {
      for (let j = 0; j <= ny; j += block) {
        for (let i = 0; i <= nx; i += block) {
          const c = (block - 1) / 2;
          const d = this.distance(low[0]! + (i + c) * cell, low[1]! + (j + c) * cell, low[2]! + (k + c) * cell);
          const far = Math.abs(d) > cell * block * 1.15;
          for (let kk = k; kk < Math.min(k + block, nz + 1); kk++) {
            for (let jj = j; jj < Math.min(j + block, ny + 1); jj++) {
              for (let ii = i; ii < Math.min(i + block, nx + 1); ii++) {
                field[ii + jj * sx + kk * sy] = far ? d : this.distance(low[0]! + ii * cell, low[1]! + jj * cell, low[2]! + kk * cell);
              }
            }
          }
        }
      }
    }
    const id = new Int32Array(field.length).fill(-1);
    const position: number[] = [];
    const index: number[] = [];
    const corner = [0, 1, sx, sx + 1, sy, sy + 1, sy + sx, sy + sx + 1];
    const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]] as const;
    for (let k = 0; k < nz; k++) {
      for (let j = 0; j < ny; j++) {
        for (let i = 0; i < nx; i++) {
          const o = i + j * sx + k * sy;
          let [x, y, z, n] = [0, 0, 0, 0];
          for (const [a, b] of edges) {
            const [da, db] = [field[o + corner[a]!]!, field[o + corner[b]!]!];
            if (da < 0 === db < 0) continue;
            const t = da / (da - db);
            x += (a & 1) + ((b & 1) - (a & 1)) * t;
            y += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
            z += (a >> 2) + ((b >> 2) - (a >> 2)) * t;
            n++;
          }
          if (!n) continue;
          id[o] = position.length / 3;
          position.push(low[0]! + (i + x / n) * cell, low[1]! + (j + y / n) * cell, low[2]! + (k + z / n) * cell);
        }
      }
    }
    // Cada arista que cruza la piel junta los cuatro cuadros que la rodean.
    for (let k = 1; k < nz; k++) {
      for (let j = 1; j < ny; j++) {
        for (let i = 1; i < nx; i++) {
          const o = i + j * sx + k * sy;
          const inside = field[o]! < 0;
          for (const [step, u, w] of [[1, sx, sy], [sx, sy, 1], [sy, 1, sx]] as const) {
            if (inside === field[o + step]! < 0) continue;
            const [a, b, c, d] = [id[o - u - w]!, id[o - w]!, id[o]!, id[o - u]!];
            if (inside) index.push(a, b, c, a, c, d);
            else index.push(a, c, b, a, d, c);
          }
        }
      }
    }
    const normal = new Float32Array(position.length);
    const tint = new Float32Array(position.length);
    const [p, n, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
    const e = cell * 0.35;
    for (let i = 0; i < position.length; i += 3) {
      p.fromArray(position, i);
      // Dos empujones hacia la superficie exacta quitan el escalón de la rejilla.
      for (let pass = 0; pass < 2; pass++) {
        n.set(
          this.distance(p.x + e, p.y, p.z) - this.distance(p.x - e, p.y, p.z),
          this.distance(p.x, p.y + e, p.z) - this.distance(p.x, p.y - e, p.z),
          this.distance(p.x, p.y, p.z + e) - this.distance(p.x, p.y, p.z - e),
        ).normalize();
        if (pass < 1) p.addScaledVector(n, -this.distance(p.x, p.y, p.z) * 0.9);
      }
      p.toArray(position, i);
      n.toArray(normal, i);
      c.set(paint(p, n)).toArray(tint, i);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    geo.setIndex(index);
    return geo;
  }
}
