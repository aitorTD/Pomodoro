/**
 * Láminas de vegetación pintadas a pincel, todas en un mismo atlas de 4 × 4.
 * Se pintan casi en blanco: el color lo pone cada planta. Las sombras del
 * interior tiran a azul y las puntas a amarillo, como hojas al sol.
 */
import * as THREE from 'three';
import { lerp, rng, TAU } from './math.ts';
import type { Rng } from './math.ts';

const CELL = 256;
const GRID = 4;
const NAMES = [
  'broad', 'beech', 'needle', 'sprig',
  'pine', 'fern', 'heath', 'blossom',
  'solid', 'grass', 'spike', 'dry',
  'snow', 'daisy', 'thistle', 'clover',
] as const;
export type LeafKind = Exclude<(typeof NAMES)[number], 'solid'>;

/** Centro y medio ancho de cada casilla, en coordenadas de textura. */
export const CELLS = Object.fromEntries(
  NAMES.map((name, i) => [name, [((i % GRID) + 0.5) / GRID, (Math.floor(i / GRID) + 0.5) / GRID, 0.486 / GRID]]),
) as unknown as Record<(typeof NAMES)[number], readonly [number, number, number]>;
/** El blanco liso solo necesita un punto. */
(CELLS as Record<string, readonly number[]>).solid = [0.5 / GRID, 2.5 / GRID];

type Pen = CanvasRenderingContext2D;

/** 0 es la sombra del interior; 1, la hoja al sol. */
const tone = (light: number, alpha = 1): string => {
  const f = Math.min(1, Math.max(0, light));
  return `rgb(${Math.round(lerp(140, 255, f))} ${Math.round(lerp(160, 255, f))} ${Math.round(lerp(158, 228, f))} / ${alpha})`;
};

/** Hoja con nervio: dos curvas y una línea. */
function blade(c: Pen, x: number, y: number, angle: number, length: number, width: number, light: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.fillStyle = tone(light);
  c.beginPath();
  c.moveTo(-length * 0.5, 0);
  c.quadraticCurveTo(-length * 0.05, -width, length * 0.5, 0);
  c.quadraticCurveTo(-length * 0.05, width, -length * 0.5, 0);
  c.fill();
  // La mitad de abajo, algo más oscura, le da volumen.
  c.fillStyle = tone(light - 0.16, 0.75);
  c.beginPath();
  c.moveTo(-length * 0.5, 0);
  c.quadraticCurveTo(-length * 0.05, width, length * 0.5, 0);
  c.closePath();
  c.fill();
  c.restore();
}

/** Trazo que nace grueso y muere en punta. */
function stroke(c: Pen, points: readonly (readonly [number, number])[], from: number, to: number, style: string): void {
  const n = 14;
  const at = (t: number): [number, number] => {
    const [a, b, d] = points as [readonly [number, number], readonly [number, number], readonly [number, number]];
    const k = 1 - t;
    return [k * k * a[0] + 2 * k * t * b[0] + t * t * d[0], k * k * a[1] + 2 * k * t * b[1] + t * t * d[1]];
  };
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const [x, y] = at(t);
    const [x1, y1] = at(Math.min(1, t + 0.02));
    const [x0, y0] = at(Math.max(0, t - 0.02));
    const l = Math.hypot(x1 - x0, y1 - y0) || 1;
    const w = lerp(from, to, t) / 2;
    left.push([x - ((y1 - y0) / l) * w, y + ((x1 - x0) / l) * w]);
    right.push([x + ((y1 - y0) / l) * w, y - ((x1 - x0) / l) * w]);
  }
  c.fillStyle = style;
  c.beginPath();
  [...left, ...right.reverse()].forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
  c.fill();
}

/** Mata de hojas: ramilletes repartidos, de atrás adelante, con huecos en el borde. */
function clump(c: Pen, random: Rng, { sprays, leaves, length, width, reach }: { sprays: number; leaves: number; length: number; width: number; reach: number }): void {
  const spots = Array.from({ length: sprays }, (_, i) => {
    const a = i * 2.399 + random() * 0.6;
    const r = Math.sqrt((i + 0.3) / sprays) * reach;
    return { x: Math.cos(a) * r, y: Math.sin(a) * r * 0.94, z: random() + (1 - r / reach) * 0.55 };
  }).sort((a, b) => a.z - b.z);
  spots.forEach(({ x, y }, i) => {
    const depth = i / sprays;
    const high = 0.5 - y / reach / 2;
    for (let k = 0; k < leaves; k++) {
      const a = Math.atan2(y, x) + (random() - 0.5) * 3.4;
      const d = length * (0.25 + random() * 0.6);
      blade(c, x + Math.cos(a) * d, y + Math.sin(a) * d, a + (random() - 0.5) * 0.7, length * (0.75 + random() * 0.45), width * (0.8 + random() * 0.4), 0.08 + depth * 0.52 + high * 0.24 + (k / leaves) * 0.18 + (random() - 0.5) * 0.14);
    }
  });
}

/** Rama de abeto vista de frente: dedos que cuelgan y acaban en punta. */
function bough(c: Pen, random: Rng, fingers: number, snow: boolean): void {
  const order = Array.from({ length: fingers }, (_, i) => i).sort((a, b) => Math.abs(b - (fingers - 1) / 2) - Math.abs(a - (fingers - 1) / 2) + (random() - 0.5) * 2.4);
  for (const pass of [0, 1]) {
    order.forEach((i, k) => {
      const f = (i / (fingers - 1)) * 2 - 1;
      const back = pass === 0;
      const long = (back ? 0.86 : 1) * (0.84 + random() * 0.16);
      const end: [number, number] = [f * 116 * long, -40 + (136 - Math.abs(f) * 74) * long + (random() - 0.5) * 12];
      const knee: [number, number] = [f * 84, -78 + Math.abs(f) * 14];
      const light = back ? 0.05 + random() * 0.1 : 0.34 + (k / fingers) * 0.26;
      if (snow) {
        if (!back) stroke(c, [[f * 26, -84], [knee[0] * 0.95, knee[1] - 4], [end[0] * 0.8, lerp(-70, end[1], 0.52)]], 27, 8, 'rgb(255 255 255)');
        return;
      }
      stroke(c, [[f * 10, -88], knee, end], back ? 30 : 23, 1.5, tone(light));
      // Las agujas, a los dos lados del ramillo.
      for (let j = 0; j < 26; j++) {
        const t = 0.1 + (j / 26) * 0.88;
        const q = 1 - t;
        const x = q * q * f * 10 + 2 * q * t * knee[0] + t * t * end[0];
        const y = q * q * -88 + 2 * q * t * knee[1] + t * t * end[1];
        const down = Math.atan2(2 * q * (knee[1] + 88) + 2 * t * (end[1] - knee[1]), 2 * q * (knee[0] - f * 10) + 2 * t * (end[0] - knee[0]));
        const a = down + (j % 2 ? 0.62 : -0.62) + (random() - 0.5) * 0.3;
        const l = (back ? 19 : 17) * (1.1 - t * 0.55);
        stroke(c, [[x, y], [x + Math.cos(a) * l * 0.5, y + Math.sin(a) * l * 0.5 + 1], [x + Math.cos(a) * l, y + Math.sin(a) * l + 3]], 4.6, 0.8, tone(light + (back ? 0.04 : 0.1 + t * 0.32) + (random() - 0.5) * 0.12));
      }
    });
  }
}

const painters: Partial<Record<(typeof NAMES)[number], (c: Pen, random: Rng) => void>> = {
  broad: (c, random) => clump(c, random, { sprays: 30, leaves: 6, length: 25, width: 9.5, reach: 92 }),
  beech: (c, random) => clump(c, random, { sprays: 34, leaves: 7, length: 20, width: 7.5, reach: 96 }),
  heath: (c, random) => clump(c, random, { sprays: 46, leaves: 8, length: 20, width: 7, reach: 98 }),
  needle: (c, random) => bough(c, random, 11, false),
  snow: (c, random) => bough(c, random, 9, true),
  sprig: (c, random) => {
    for (let i = 0; i < 46; i++) {
      const t = i / 46;
      const y = 112 - t * 196;
      const w = 44 * (1 - t) ** 0.8 + 5;
      const s = i % 2 ? 1 : -1;
      stroke(c, [[0, y], [s * w * 0.6, y - 4], [s * w, y + 9 - t * 26]], 9 - t * 4, 1, tone(0.18 + random() * 0.3 + t * 0.2));
    }
    stroke(c, [[0, 118], [0, 0], [0, -118]], 9, 1, tone(0.3));
  },
  pine: (c, random) => {
    // Pinochas en abanico, cada ramillete como un erizo.
    for (let i = 0; i < 26; i++) {
      const a = i * 2.399;
      const r = Math.sqrt((26 - i) / 26) * 84;
      const [x, y] = [Math.cos(a) * r, Math.sin(a) * r * 0.86];
      const light = 0.05 + (i / 26) * 0.42 + (0.5 - y / 170) * 0.22;
      for (let j = 0; j < 34; j++) {
        const b = random() * TAU;
        const l = 24 + random() * 14;
        stroke(c, [[x, y], [x + Math.cos(b) * l * 0.5, y + Math.sin(b) * l * 0.5 - 3], [x + Math.cos(b) * l, y + Math.sin(b) * l]], 3.6, 0.6, tone(light + random() * 0.24 - Math.sin(b) * 0.1));
      }
    }
  },
  fern: (c, random) => {
    const fronds = [-1.25, 1.2, -0.95, 0.9, -0.55, 0.6, -0.2, 0.22];
    fronds.forEach((lean, k) => {
      const base: [number, number] = [lean * 5, 118];
      const long = 206 - Math.abs(lean) * 44;
      const knee: [number, number] = [lean * 42, 118 - long * 0.78];
      const end: [number, number] = [lean * 96, 118 - long * (0.95 - Math.abs(lean) * 0.42)];
      const light = 0.3 + (k / fronds.length) * 0.4;
      stroke(c, [base, knee, end], 4, 1, tone(light - 0.05));
      for (let j = 2; j < 26; j++) {
        const t = j / 26;
        const q = 1 - t;
        const x = q * q * base[0] + 2 * q * t * knee[0] + t * t * end[0];
        const y = q * q * base[1] + 2 * q * t * knee[1] + t * t * end[1];
        const along = Math.atan2(2 * q * (knee[1] - base[1]) + 2 * t * (end[1] - knee[1]), 2 * q * (knee[0] - base[0]) + 2 * t * (end[0] - knee[0]));
        const l = 30 * Math.sin(Math.min(1, t * 1.25 + 0.12) * Math.PI) ** 0.7 * (1 - t * 0.35);
        for (const s of [1, -1]) blade(c, x + Math.cos(along + s * 1.15) * l * 0.5, y + Math.sin(along + s * 1.15) * l * 0.5, along + s * 1.15, l, 3.9, light + t * 0.24 + (s > 0 ? 0.1 : 0) + random() * 0.08);
      }
    });
  },
  blossom: (c, random) => {
    for (let i = 0; i < 120; i++) {
      const a = random() * TAU;
      const r = Math.sqrt(random()) * 100;
      const [x, y] = [Math.cos(a) * r, Math.sin(a) * r];
      const size = 9 + random() * 5;
      const light = 0.42 + (i / 120) * 0.42 + random() * 0.16;
      for (let k = 0; k < 4; k++) blade(c, x + Math.cos(k * 1.57 + a) * size * 0.6, y + Math.sin(k * 1.57 + a) * size * 0.6, k * 1.57 + a, size * 1.5, size * 0.62, light);
    }
  },
  grass: (c, random) => {
    for (let i = 0; i < 46; i++) {
      const f = (random() * 2 - 1) * 0.94;
      const h = (118 + random() * 100) * (1 - Math.abs(f) * 0.42);
      const x = f * 46;
      const lean = f * 46 + (random() - 0.5) * 46;
      stroke(c, [[x, 124], [x + lean * 0.25, 124 - h * 0.62], [x + lean, 124 - h]], 7.5 + random() * 3, 0.8, tone(0.36 + (i / 46) * 0.5 + (random() - 0.5) * 0.16));
    }
  },
  spike: (c, random) => {
    for (let i = 0; i < 24; i++) {
      const f = random() * 2 - 1;
      const h = (170 + random() * 66) * (1 - Math.abs(f) * 0.24);
      const x = f * 26;
      const lean = f * 58 + (random() - 0.5) * 34;
      const end: [number, number] = [x + lean, 124 - h];
      const light = 0.45 + (i / 24) * 0.4;
      stroke(c, [[x, 124], [x + lean * 0.2, 124 - h * 0.6], end], 3.6, 1.4, tone(light));
      if (i % 2) continue;
      const a = Math.atan2(-h * 0.4, lean * 0.8);
      for (let k = 0; k < 9; k++) blade(c, end[0] - Math.cos(a) * k * 5.2, end[1] - Math.sin(a) * k * 5.2, a + (k % 2 ? 0.5 : -0.5), 14 - k * 0.4, 3.6, light + 0.22);
    }
    for (let i = 0; i < 18; i++) {
      const f = random() * 2 - 1;
      stroke(c, [[f * 34, 124], [f * 46, 124 - 50], [f * 74 + (random() - 0.5) * 20, 124 - 60 - random() * 50]], 6, 0.8, tone(0.35 + random() * 0.3));
    }
  },
  dry: (c, random) => {
    // Mata seca: ramillas quebradas y pocas hojas.
    for (let i = 0; i < 40; i++) {
      const f = (random() * 2 - 1) * 0.98;
      const h = (90 + random() * 112) * (1 - Math.abs(f) * 0.36);
      const [x, bend] = [f * 28, (random() - 0.5) * 40];
      const end: [number, number] = [f * 104 + bend * 0.4, 124 - h];
      stroke(c, [[x, 124], [x + f * 20 + bend, 124 - h * 0.55], end], 4.2, 1, tone(0.3 + (i / 40) * 0.5));
      if (i % 3 === 0) stroke(c, [[(x + end[0]) / 2, 124 - h * 0.5], [end[0] + 9, 124 - h * 0.7], [end[0] + 20 * Math.sign(bend), 124 - h * 0.84]], 2.6, 0.8, tone(0.4 + random() * 0.4));
    }
  },
  daisy: (c, random) => {
    // Solo las cabezuelas; los tallos son una lámina de hierba aparte.
    for (let i = 0; i < 11; i++) {
      const [x, y] = [(random() * 2 - 1) * 92, -100 + random() * 118];
      const r = 11 + random() * 5;
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * TAU;
        blade(c, x + Math.cos(a) * r * 0.66, y + Math.sin(a) * r * 0.42, a, r * 1.05, r * 0.26, 0.82 + Math.sin(a) * -0.16);
      }
      c.fillStyle = 'rgb(236 176 62)';
      c.beginPath();
      c.ellipse(x, y, r * 0.36, r * 0.27, 0, 0, TAU);
      c.fill();
    }
  },
  thistle: (c, random) => {
    // Espigas de lavanda y cardo: tallos rectos con la flor a trozos.
    for (let i = 0; i < 17; i++) {
      const f = (random() * 2 - 1) * 0.92;
      const h = 150 + random() * 78;
      const end: [number, number] = [f * 88, 124 - h * (1 - Math.abs(f) * 0.2)];
      const light = 0.4 + (i / 17) * 0.5;
      for (let k = 0; k < 12; k++) {
        const t = k / 12;
        const [x, y] = [lerp(end[0], f * 60, t * 0.42), lerp(end[1], 124, t * 0.42)];
        blade(c, x + (k % 2 ? 4 : -4), y, k % 2 ? -0.7 : -2.4, 13 - t * 2, 4.6, light + 0.2 - t * 0.12);
      }
    }
  },
  clover: (c, random) => {
    // Hojas anchas a ras de suelo, vistas de lado.
    for (let i = 0; i < 48; i++) {
      const f = i / 48;
      const [x, y] = [(random() * 2 - 1) * 112, 20 + f * 88 - random() * 26];
      for (let k = 0; k < 3; k++) {
        const a = k * 2.09 + random() * 0.6;
        blade(c, x + Math.cos(a) * 8, y + Math.sin(a) * 4.5, a * 0.6, 18, 7.4, 0.2 + f * 0.56 + random() * 0.18);
      }
    }
  },
};

/**
 * Extiende el color de cada hoja por lo transparente que la rodea. Sin esto,
 * al reducir la lámina el borde se mezcla con el fondo y sale un ribete claro.
 */
function bleed(data: Uint8ClampedArray, size: number): void {
  let level = { n: size, px: Float32Array.from(data, (x, i) => (i % 4 === 3 ? x / 255 : (x * data[i | 3]!) / 255)) };
  const levels = [level];
  while (level.n > 8) {
    const n = level.n / 2;
    const px = new Float32Array(n * n * 4);
    for (let y = 0; y < level.n; y++) {
      for (let x = 0; x < level.n; x++) {
        const [i, o] = [(y * level.n + x) * 4, ((y >> 1) * n + (x >> 1)) * 4];
        for (let k = 0; k < 4; k++) px[o + k]! += level.px[i + k]! / 4;
      }
    }
    levels.push((level = { n, px }));
  }
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (data[i + 3]! > 200) continue;
      for (let l = 1; l < levels.length; l++) {
        const { n, px } = levels[l]!;
        const o = ((y >> l) * n + (x >> l)) * 4;
        if (px[o + 3]! < 0.04) continue;
        for (let k = 0; k < 3; k++) data[i + k] = px[o + k]! / px[o + 3]!;
        break;
      }
    }
  }
}

let atlas: THREE.DataTexture | undefined;

export function leafAtlas(): THREE.DataTexture {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  const size = (canvas.width = canvas.height = CELL * GRID);
  const c = canvas.getContext('2d', { willReadFrequently: true })!;
  NAMES.forEach((name, i) => {
    c.save();
    c.beginPath();
    c.rect((i % GRID) * CELL + 3, Math.floor(i / GRID) * CELL + 3, CELL - 6, CELL - 6);
    c.clip();
    c.translate(((i % GRID) + 0.5) * CELL, (Math.floor(i / GRID) + 0.5) * CELL);
    if (name === 'solid') {
      c.fillStyle = '#fff';
      c.fillRect(-CELL, -CELL, CELL * 2, CELL * 2);
    } else painters[name]!(c, rng(21 + i * 5));
    c.restore();
  });
  const { data } = c.getImageData(0, 0, size, size);
  bleed(data, size);
  atlas = new THREE.DataTexture(new Uint8Array(data.buffer), size, size, THREE.RGBAFormat);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.minFilter = THREE.LinearMipmapLinearFilter;
  atlas.magFilter = THREE.LinearFilter;
  atlas.generateMipmaps = true;
  atlas.anisotropy = 2;
  atlas.needsUpdate = true;
  return atlas;
}
