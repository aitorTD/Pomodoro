/** Trufa, una ratonera que conoce el camino mejor que nadie. */
import * as THREE from 'three';
import { Sculpt } from './geo.ts';
import { damp, TAU } from './math.ts';
import { drawn } from './toon.ts';

const WHITE = '#fffaf0';
const PATCH = '#8a4f2f';
const INKY = '#22304f';

const bodyGeo = () => new Sculpt()
  .ball(0.17, WHITE, { at: [0, 0, 0], scale: [0.88, 0.92, 1.75] }, 14)
  .ball(0.14, PATCH, { at: [0.045, 0.05, -0.08], scale: [0.95, 0.9, 1.15] }, 12)
  .ring(0.115, 0.028, '#e5383b', { at: [0, 0.075, 0.26], rot: [-0.65, 0, 0] })
  .ball(0.03, '#ffd23f', { at: [0, -0.05, 0.32] }, 8)
  .build();
const headGeo = () => {
  const s = new Sculpt()
    .ball(0.15, WHITE, { at: [0, 0.08, 0.05] }, 14)
    .ball(0.1, WHITE, { at: [0, 0.035, 0.17], scale: [0.72, 0.62, 1.1] }, 12)
    .ball(0.032, INKY, { at: [0, 0.065, 0.275] }, 8);
  for (const x of [-1, 1]) {
    s.ball(0.115, PATCH, { at: [x * 0.066, 0.115, 0.045], scale: [0.85, 1, 1.02] }, 12);
    s.ball(0.024, INKY, { at: [x * 0.07, 0.115, 0.158] }, 8);
    s.ball(0.009, '#ffffff', { at: [x * 0.07 + 0.008, 0.126, 0.177] }, 5);
    s.ball(0.07, PATCH, { at: [x * 0.13, 0.19, 0.01], scale: [0.42, 1.05, 0.75], rot: [0.25, 0, x * -0.5] }, 9);
  }
  return s.build();
};
const legGeo = () => new Sculpt()
  .pill(0.04, 0.17, WHITE, { at: [0, -0.11, 0] })
  .ball(0.048, WHITE, { at: [0, -0.22, 0.02], scale: [1, 0.7, 1.3] }, 8)
  .build();
const tailGeo = () => new Sculpt()
  .pill(0.026, 0.17, WHITE, { at: [0, 0.1, 0] })
  .ball(0.034, PATCH, { at: [0, 0.22, 0] }, 8)
  .build();

let shared: { body: THREE.BufferGeometry; head: THREE.BufferGeometry; leg: THREE.BufferGeometry; tail: THREE.BufferGeometry } | undefined;

export class Dog {
  readonly root = new THREE.Group();
  private readonly trunk = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly tail = new THREE.Group();
  private readonly legs: THREE.Group[] = [];
  private phase = 0;
  private time = 3;
  private moving = 0;
  private sitting = 0;

  constructor(width = 0.016) {
    const g = (shared ??= { body: bodyGeo(), head: headGeo(), leg: legGeo(), tail: tailGeo() });
    this.root.add(this.trunk);
    this.trunk.position.y = 0.36;
    this.trunk.add(drawn(g.body, width));
    this.head.position.set(0, 0.13, 0.27);
    this.head.add(drawn(g.head, width));
    this.trunk.add(this.head);
    this.tail.position.set(0, 0.08, -0.27);
    this.tail.add(drawn(g.tail, width));
    this.trunk.add(this.tail);
    for (const [x, z] of [[0.085, 0.19], [-0.085, 0.19], [0.085, -0.18], [-0.085, -0.18]] as const) {
      const leg = new THREE.Group();
      leg.position.set(x, -0.08, z);
      leg.add(drawn(g.leg, width));
      this.trunk.add(leg);
      this.legs.push(leg);
    }
  }

  update(dt: number, moved: number, sit: boolean, happy = false): void {
    this.time += dt;
    const speed = dt > 0 ? moved / dt : 0;
    this.phase = (this.phase + moved * 1.75 * TAU) % TAU;
    this.moving = damp(this.moving, Math.min(1, speed / 0.7), 8, dt);
    this.sitting = damp(this.sitting, sit && speed < 0.15 ? 1 : 0, 6, dt);
    const m = this.moving;
    const s = this.sitting;
    const t = this.time;
    const hop = happy ? Math.abs(Math.sin(t * 7)) * 0.22 * (1 - s) : 0;

    this.trunk.position.y = 0.36 + Math.abs(Math.sin(this.phase)) * 0.025 * m - s * 0.055 + hop;
    this.trunk.rotation.x = -s * 0.62 + Math.sin(this.phase * 2) * 0.03 * m;
    this.legs.forEach((leg, i) => {
      const diagonal = i === 0 || i === 3 ? 1 : -1;
      const gait = Math.sin(this.phase) * diagonal * 0.75 * m;
      leg.rotation.x = i < 2 ? gait + s * 0.6 : gait - s * 0.72;
    });
    this.head.rotation.x = s * 0.55 + Math.sin(this.phase * 2 + 1) * 0.05 * m;
    this.head.rotation.y = Math.sin(t * 0.6) * 0.5 * (1 - m * 0.6);
    this.head.rotation.z = s * Math.max(0, Math.sin(t * 0.37)) * 0.3;
    this.tail.rotation.x = -0.55 + s * 0.3;
    this.tail.rotation.z = Math.sin(t * (happy ? 22 : 10 + m * 5)) * (0.35 + 0.25 * m);
  }
}
