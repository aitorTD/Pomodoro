/** El senderista: piezas articuladas y poses que se mezclan entre sí. */
import * as THREE from 'three';
import { Sculpt } from './geo.ts';
import { damp, TAU } from './math.ts';
import { drawn } from './toon.ts';

export type Pose = 'walk' | 'stand' | 'sit' | 'cheer';

const SKIN = '#ffc9a0';
const JACKET = '#e5383b';
const JACKET_DARK = '#c2272f';
const TROUSERS = '#3c4f86';
const BOOT = '#7a4a2e';
const HAT = '#ffc629';
const INKY = '#22304f';
const HAIR = '#5b3423';

/** Metros que avanza en un ciclo completo de dos pasos. */
const STRIDE = 1.5;
const HIP = 0.74;

const torsoGeo = () => new Sculpt()
  .ball(0.3, JACKET, { at: [0, 0.3, 0], scale: [1, 1.16, 0.88] }, 18)
  .tube(0.27, 0.285, 0.12, JACKET_DARK, { at: [0, 0.03, 0], scale: [1, 1, 0.9] }, 18)
  .box([0.035, 0.42, 0.03], '#fff6e2', { at: [0, 0.3, 0.262], rot: [-0.04, 0, 0] })
  .ring(0.155, 0.075, '#fff6e2', { at: [0, 0.6, 0.01], rot: [Math.PI / 2, 0, 0] })
  .ball(0.08, '#fff6e2', { at: [0.1, 0.55, 0.2], scale: [0.8, 1.3, 0.6] }, 8)
  // Tirantes de la mochila.
  .ring(0.21, 0.035, '#2b7d73', { at: [0.16, 0.33, 0.02], rot: [0, Math.PI / 2, 0], scale: [1.25, 1.1, 1] })
  .ring(0.21, 0.035, '#2b7d73', { at: [-0.16, 0.33, 0.02], rot: [0, Math.PI / 2, 0], scale: [1.25, 1.1, 1] })
  .build();

const packGeo = () => new Sculpt()
  .soft([0.5, 0.58, 0.3], 0.12, '#2f9d8f', { at: [0, 0.33, 0], top: '#45bba9' })
  .soft([0.52, 0.2, 0.34], 0.09, '#24857a', { at: [0, 0.59, 0] })
  .soft([0.34, 0.25, 0.12], 0.05, '#24857a', { at: [0, 0.23, -0.17] })
  .box([0.07, 0.07, 0.02], '#ffd23f', { at: [0, 0.49, -0.18] })
  .tube(0.12, 0.12, 0.62, '#ff8a3d', { at: [0, 0.8, 0], rot: [0, 0, Math.PI / 2] }, 14)
  .tube(0.125, 0.125, 0.05, INKY, { at: [0.18, 0.8, 0], rot: [0, 0, Math.PI / 2] }, 14)
  .tube(0.125, 0.125, 0.05, INKY, { at: [-0.18, 0.8, 0], rot: [0, 0, Math.PI / 2] }, 14)
  .tube(0.06, 0.055, 0.12, '#e8edf5', { at: [0.31, 0.2, 0] }, 10)
  .build();

/** Cabeza y gorro. Sin `face` sirve de silueta para el contorno. */
const headGeo = (face: boolean) => {
  const s = new Sculpt()
    .ball(0.33, SKIN, { at: [0, 0.3, 0], scale: [1.02, 0.95, 0.95] }, 22)
    .ball(0.34, HAIR, { at: [0, 0.31, -0.045], scale: [1.02, 0.96, 0.95] }, 18);
  for (const x of [-1, 1]) s.ball(0.075, SKIN, { at: [x * 0.335, 0.26, 0.02], scale: [0.55, 1, 0.9] }, 10);
  if (face) {
    s.ball(0.05, '#ffab7d', { at: [0, 0.255, 0.325], scale: [1.05, 0.85, 0.9] }, 10);
    for (const x of [-1, 1]) {
      s.ball(0.05, INKY, { at: [x * 0.125, 0.305, 0.287], scale: [0.8, 1.25, 0.5] }, 12);
      s.ball(0.017, '#ffffff', { at: [x * 0.125 + 0.016, 0.332, 0.312] }, 6);
      s.ball(0.052, '#ff9d86', { at: [x * 0.205, 0.215, 0.243], scale: [1.1, 0.72, 0.4], rot: [0, x * 0.65, 0] }, 10);
      s.pill(0.011, 0.045, HAIR, { at: [x * 0.13, 0.392, 0.296], rot: [0.3, 0, Math.PI / 2 - x * 0.16] });
    }
    // Media luna: una sonrisa ancha y fina.
    s.ring(0.062, 0.011, '#8f3a33', { at: [0, 0.2, 0.303], rot: [0.16, 0, Math.PI + 0.35] }, Math.PI - 0.7);
  }
  // Gorro con borla.
  s.add(new THREE.SphereGeometry(0.365, 22, 10, 0, TAU, 0, Math.PI / 2), HAT, { at: [0, 0.38, -0.02], scale: [1, 0.98, 0.98], rot: [-0.12, 0, 0] });
  s.ring(0.345, 0.062, '#fff6e2', { at: [0, 0.395, -0.02], rot: [Math.PI / 2 - 0.12, 0, 0] });
  s.ball(0.1, '#fff6e2', { at: [0, 0.77, -0.06] }, 10);
  return s.build();
};

const upperArmGeo = () => new Sculpt().pill(0.088, 0.17, JACKET, { at: [0, -0.1, 0] }).build();
const foreArmGeo = () => new Sculpt()
  .pill(0.08, 0.14, JACKET, { at: [0, -0.08, 0] })
  .tube(0.088, 0.088, 0.05, JACKET_DARK, { at: [0, -0.18, 0] }, 12)
  .ball(0.088, SKIN, { at: [0, -0.26, 0] }, 12)
  .build();
const thighGeo = () => new Sculpt().pill(0.115, 0.2, TROUSERS, { at: [0, -0.15, 0] }).build();
const shinGeo = () => new Sculpt()
  .pill(0.095, 0.16, TROUSERS, { at: [0, -0.1, 0] })
  .tube(0.1, 0.1, 0.07, '#fff6e2', { at: [0, -0.215, 0] }, 12)
  .tube(0.105, 0.11, 0.13, BOOT, { at: [0, -0.28, 0] }, 12)
  .soft([0.19, 0.14, 0.33], 0.06, BOOT, { at: [0, -0.335, 0.06], top: '#9a6440' })
  .soft([0.2, 0.05, 0.35], 0.02, INKY, { at: [0, -0.4, 0.06] })
  .build();
const poleGeo = () => new Sculpt()
  .tube(0.016, 0.014, 1.02, '#dfe6f2', { at: [0, -0.36, 0] }, 7)
  .tube(0.026, 0.026, 0.17, INKY, { at: [0, 0.07, 0] }, 8)
  .tube(0.045, 0.045, 0.015, INKY, { at: [0, -0.8, 0] }, 10)
  .build();
const mugGeo = () => new Sculpt()
  .tube(0.07, 0.06, 0.13, '#4aa3df', { at: [0, 0, 0] }, 12)
  .tube(0.058, 0.058, 0.01, '#7a4a2e', { at: [0, 0.063, 0] }, 12)
  .ring(0.04, 0.012, '#4aa3df', { at: [0.085, 0, 0] })
  .build();

let shared: ReturnType<typeof makeGeometries> | undefined;
const makeGeometries = () => ({
  torso: torsoGeo(), pack: packGeo(), head: headGeo(true), headShape: headGeo(false), upperArm: upperArmGeo(), foreArm: foreArmGeo(),
  thigh: thighGeo(), shin: shinGeo(), pole: poleGeo(), mug: mugGeo(),
});

const joint = (
  parent: THREE.Object3D, x: number, y: number, z: number,
  geo?: THREE.BufferGeometry, width?: number, silhouette?: THREE.BufferGeometry,
) => {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  if (geo) group.add(drawn(geo, width, 0, silhouette));
  parent.add(group);
  return group;
};

export class Hiker {
  readonly root = new THREE.Group();
  /** La mochila, para dejarla en el suelo durante los descansos. */
  readonly pack: THREE.Group;
  private readonly body: THREE.Group;
  private readonly torso: THREE.Group;
  private readonly head: THREE.Group;
  private readonly arms: { upper: THREE.Group; fore: THREE.Group }[];
  private readonly legs: { thigh: THREE.Group; shin: THREE.Group }[];
  private readonly pole: THREE.Group;
  private readonly mug: THREE.Group;
  private readonly weights: Record<Pose, number> = { walk: 0, stand: 1, sit: 0, cheer: 0 };
  private phase = 0;
  private time = Math.random() * 10;
  /** Altura del asiento respecto al suelo. */
  seatHeight = 0.48;

  constructor(width = 0.02) {
    const g = (shared ??= makeGeometries());
    this.body = joint(this.root, 0, HIP, 0);
    this.torso = joint(this.body, 0, 0, 0, g.torso, width);
    this.head = joint(this.torso, 0, 0.62, 0, g.head, width, g.headShape);
    this.arms = [1, -1].map((side) => {
      const upper = joint(this.torso, side * 0.31, 0.49, 0, g.upperArm, width);
      return { upper, fore: joint(upper, 0, -0.23, 0, g.foreArm, width) };
    });
    this.legs = [1, -1].map((side) => {
      const thigh = joint(this.body, side * 0.14, 0, 0, g.thigh, width);
      return { thigh, shin: joint(thigh, 0, -0.33, 0, g.shin, width) };
    });
    this.pack = joint(this.torso, 0, 0.02, -0.38, g.pack, width);
    this.pole = joint(this.arms[1]!.fore, 0, -0.27, 0.02, g.pole, width * 0.7);
    this.mug = joint(this.arms[0]!.fore, 0, -0.3, 0.08, g.mug, width * 0.7);
  }

  /** Lleva la mochila puesta o la deja en `ground`, en coordenadas de su padre. */
  carry(on: boolean, ground?: { parent: THREE.Object3D; position: THREE.Vector3; yaw: number }): void {
    if (on && this.pack.parent !== this.torso) {
      this.torso.add(this.pack);
      this.pack.position.set(0, 0.02, -0.38);
      this.pack.rotation.set(0, 0, 0);
    } else if (!on && ground) {
      if (this.pack.parent !== ground.parent) ground.parent.add(this.pack);
      this.pack.position.copy(ground.position);
      this.pack.rotation.set(-0.12, ground.yaw, 0);
    }
  }

  snap(pose: Pose): void {
    for (const key of Object.keys(this.weights) as Pose[]) this.weights[key] = key === pose ? 1 : 0;
  }

  /** `moved` son los metros recorridos desde el fotograma anterior. */
  update(dt: number, pose: Pose, moved: number): void {
    this.time += dt;
    this.phase = (this.phase + (moved / STRIDE) * TAU) % TAU;
    const w = this.weights;
    for (const key of Object.keys(w) as Pose[]) w[key] = damp(w[key], key === pose ? 1 : 0, 7, dt);

    const t = this.time;
    const p = this.phase;
    const sin = Math.sin(p);
    const breath = Math.sin(t * 1.9);
    // Cada tanto mira a los lados.
    const glance = Math.sin(t * 0.45) * Math.max(0, Math.sin(t * 0.17));
    const sip = Math.max(0, Math.sin(t * 0.62) - 0.72) / 0.28;
    const hop = Math.abs(Math.sin(t * 5.4));

    const mix = (walk: number, stand: number, sit: number, cheer: number) =>
      walk * w.walk + stand * w.stand + sit * w.sit + cheer * w.cheer;

    this.body.position.y = mix(HIP - 0.035 + Math.cos(p * 2) * 0.03, HIP, this.seatHeight + 0.08, HIP + hop * 0.3);
    this.body.rotation.x = mix(0.07, 0, -0.06, 0);
    this.body.rotation.y = mix(sin * 0.09, 0, 0, Math.sin(t * 2.7) * 0.25);
    this.body.rotation.z = mix(Math.cos(p) * 0.025, 0, 0, 0);
    this.torso.rotation.y = mix(-sin * 0.18, glance * 0.2, glance * 0.1, 0);
    this.torso.rotation.x = mix(0.03, breath * 0.012, 0.06 + breath * 0.012, -0.08);
    this.torso.rotation.z = 0;
    this.head.rotation.x = mix(-0.08 + Math.cos(p * 2) * 0.03, -0.05, -0.05 - sip * 0.18, -0.25);
    this.head.rotation.y = mix(sin * 0.1 + glance * 0.45, glance * 0.8, glance * 0.7, 0);
    this.head.rotation.z = mix(0, 0, glance * 0.08, Math.sin(t * 5.4) * 0.08);

    this.legs.forEach(({ thigh, shin }, i) => {
      const s = i === 0 ? sin : -sin;
      const swing = Math.max(0, i === 0 ? Math.cos(p) : -Math.cos(p));
      const kick = i === 0 ? hop : 1 - hop;
      thigh.rotation.x = mix(-s * 0.56 - swing * 0.18, 0, -1.42, -hop * 0.25 * kick);
      thigh.rotation.z = mix(0, (i ? -1 : 1) * 0.05, (i ? -1 : 1) * 0.12, (i ? -1 : 1) * 0.12);
      shin.rotation.x = mix(0.1 + swing * 0.95, 0.02, 1.3, hop * 0.7 * kick);
    });

    const [left, right] = this.arms as [{ upper: THREE.Group; fore: THREE.Group }, { upper: THREE.Group; fore: THREE.Group }];
    left.upper.rotation.x = mix(sin * 0.55, breath * 0.03, -0.62 - sip * 0.75, -2.75 + Math.sin(t * 10.8) * 0.14);
    left.upper.rotation.z = mix(0.13, 0.16, 0.05 - sip * 0.3, 0.42);
    left.fore.rotation.x = mix(-0.5 - Math.max(0, -sin) * 0.4, -0.18, -1.05 - sip * 0.75, -0.25);
    right.upper.rotation.x = mix(-sin * 0.42 - 0.18, -0.34, -0.45, -2.75 - Math.sin(t * 10.8) * 0.14);
    right.upper.rotation.z = mix(-0.15, -0.24, -0.18, -0.42);
    right.fore.rotation.x = mix(-0.72, -0.9, -0.75, -0.25);

    // El bastón se mantiene casi vertical aunque se balancee el brazo.
    this.pole.rotation.x = -(right.upper.rotation.x + right.fore.rotation.x) - 0.12 + mix(sin * 0.32, 0, 0, 0);
    this.pole.rotation.z = -right.upper.rotation.z;
    this.pole.scale.setScalar(Math.max(0.001, Math.min(1, (w.walk + w.stand) * 1.4 - 0.2)));
    this.mug.rotation.x = -(left.upper.rotation.x + left.fore.rotation.x) - sip * 0.7;
    this.mug.scale.setScalar(Math.max(0.001, w.sit * 1.3 - 0.3));
  }
}
