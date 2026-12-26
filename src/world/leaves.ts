/**
 * Hojas pintadas a pincel. Un atlas de cuatro casillas: mata de hoja ancha,
 * rama de pino, blanco liso (para troncos) y hierba.
 */
import * as THREE from 'three';
import { rng, TAU } from './math.ts';

const CELL = 256;
/** Esquina de cada casilla en el atlas, en coordenadas de textura. */
export const CELLS = { broad: [0, 0], needle: [0.5, 0], solid: [0, 0.5] } as const;
export type LeafKind = 'broad' | 'needle';

let atlas: THREE.CanvasTexture | undefined;

export function leafAtlas(): THREE.CanvasTexture {
  if (atlas) return atlas;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = CELL * 2;
  const c = canvas.getContext('2d')!;
  const random = rng(21);
  const grey = (v: number) => `rgb(${v} ${v} ${v})`;

  const cell = (x: number, y: number, draw: () => void) => {
    c.save();
    c.beginPath();
    c.rect(x * CELL + 3, y * CELL + 3, CELL - 6, CELL - 6);
    c.clip();
    c.translate((x + 0.5) * CELL, (y + 0.5) * CELL);
    draw();
    c.restore();
  };

  // Hoja ancha: de fuera adentro, para que las de encima queden más claras.
  cell(0, 0, () => {
    for (let i = 0; i < 150; i++) {
      const f = 1 - i / 150;
      const a = random() * TAU;
      const r = Math.sqrt(random()) * 98 * (0.35 + f * 0.68);
      const size = 13 + random() * 9;
      c.save();
      c.translate(Math.cos(a) * r, Math.sin(a) * r);
      c.rotate(a + (random() - 0.5) * 1.7);
      c.fillStyle = grey(205 + Math.round(random() * 50 - f * 22));
      c.beginPath();
      c.moveTo(-size, 0);
      c.quadraticCurveTo(0, -size * 0.62, size, 0);
      c.quadraticCurveTo(0, size * 0.62, -size, 0);
      c.fill();
      c.restore();
    }
  });

  // Rama de pino: trazos que cuelgan desde el centro.
  cell(1, 0, () => {
    for (let i = 0; i < 190; i++) {
      const f = i / 190;
      const x = (random() * 2 - 1) * 92;
      const y = -46 + random() * 62 + Math.abs(x) * 0.28;
      const len = 34 + random() * 30;
      c.strokeStyle = grey(186 + Math.round(f * 50 + random() * 18));
      c.lineWidth = 5.5 + random() * 3.5;
      c.lineCap = 'round';
      c.beginPath();
      c.moveTo(x * 0.8, y - 10);
      c.quadraticCurveTo(x, y + len * 0.35, x * 1.13, y + len);
      c.stroke();
    }
  });

  c.fillStyle = '#fff';
  c.fillRect(0, CELL, CELL, CELL);

  atlas = new THREE.CanvasTexture(canvas);
  atlas.colorSpace = THREE.SRGBColorSpace;
  atlas.flipY = false;
  atlas.anisotropy = 2;
  return atlas;
}
