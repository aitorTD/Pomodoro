/** El senderista: piezas articuladas y poses que se mezclan entre sí. */
import * as THREE from 'three';
import { Sculpt } from './geo.ts';
import { damp, TAU } from './math.ts';
import { drawn } from './toon.ts';

export type Pose = 'walk' | 'stand' | 'sit' | 'cheer';

const SKIN = '#dba884';
const HAIR = '#40312e';
const HAT = '#d99b3a';
const HAT_CUFF = '#bd7f2c';
const JACKET = '#c04a32';
const JACKET_DARK = '#983726';
const TROUSERS = '#3d4d5c';
const BOOT = '#5c4334';
const PACK = '#4a6a5c';
const PACK_DARK = '#38544a';
const ROLL = '#d8c39a';
const INKY = '#1d2f38';

/** Metros que avanza en un ciclo completo de dos pasos. */
const STRIDE = 1.5;
const HIP = 0.88;
const THIGH = 0.41;

const torsoGeo = () => new Sculpt()
  .add(new THREE.LatheGeometry([
    [0, -0.08], [0.2, -0.08], [0.215, 0.02], [0.2, 0.2], [0.215, 0.36], [0.19, 0.47], [0.1, 0.55], [0, 0.56],
  ].map(([r, y]) => new THREE.Vector2(r, y)), 16), JACKET, { scale: [1, 1, 0.72] })
  .tube(0.212, 0.222, 0.07, JACKET_DARK, { at: [0, -0.06, 0], scale: [1, 1, 0.74] }, 16)
  .ring(0.085, 0.035, JACKET_DARK, { at: [0, 0.54, 0.005], rot: [Math.PI / 2, 0, 0] })
  // Tirantes de la mochila.
  .ring(0.17, 0.02, PACK_DARK, { at: [0.115, 0.3, 0.005], rot: [0, Math.PI / 2, 0], scale: [1, 1.3, 1] })
  .ring(0.17, 0.02, PACK_DARK, { at: [-0.115, 0.3, 0.005], rot: [0, Math.PI / 2, 0], scale: [1, 1.3, 1] })
  .build();

const packGeo = () => new Sculpt()
  .soft([0.36, 0.52, 0.22], 0.09, PACK, { at: [0, 0.3, 0] })
  .soft([0.37, 0.14, 0.25], 0.06, PACK_DARK, { at: [0, 0.52, 0] })
  .soft([0.25, 0.2, 0.09], 0.04, PACK_DARK, { at: [0, 0.2, -0.13] })
  .tube(0.075, 0.075, 0.44, ROLL, { at: [0, 0.66, 0], rot: [0, 0, Math.PI / 2] }, 12)
  .tube(0.079, 0.079, 0.025, INKY, { at: [0.12, 0.66, 0], rot: [0, 0, Math.PI / 2] }, 12)
  .tube(0.079, 0.079, 0.025, INKY, { at: [-0.12, 0.66, 0], rot: [0, 0, Math.PI / 2] }, 12)
  .tube(0.038, 0.036, 0.16, '#c9ced0', { at: [0.215, 0.17, 0] }, 8)
  .build();

/** Cara de pocos trazos: a esta escala basta con dos puntos y el gorro. */
const headGeo = () => {
  const s = new Sculpt()
    .tube(0.06, 0.065, 0.12, SKIN, { at: [0, -0.02, 0] }, 10)
    .ball(0.158, SKIN, { at: [0, 0.15, 0.005], scale: [0.94, 1.06, 0.98] }, 18)
    .ball(0.163, HAIR, { at: [0, 0.158, -0.028], scale: [0.98, 1.02, 0.94] }, 16)
    .ball(0.022, SKIN, { at: [0, 0.135, 0.163], scale: [0.9, 1.1, 1] }, 8);
  for (const x of [-1, 1]) {
    s.ball(0.014, INKY, { at: [x * 0.055, 0.165, 0.147], scale: [1, 1.35, 0.6] }, 8);
    s.ball(0.03, SKIN, { at: [x * 0.155, 0.14, -0.005], scale: [0.5, 1, 0.8] }, 8);
  }
  s.add(new THREE.SphereGeometry(0.178, 18, 9, 0, TAU, 0, Math.PI / 2), HAT, { at: [0, 0.2, -0.014], scale: [1, 1.02, 1], rot: [-0.16, 0, 0] });
  s.ring(0.163, 0.026, HAT_CUFF, { at: [0, 0.205, -0.012], rot: [Math.PI / 2 - 0.16, 0, 0], scale: [1, 1, 1.35] });
  return s.build();
};

const upperArmGeo = () => new Sculpt().pill(0.062, 0.2, JACKET, { at: [0, -0.12, 0] }).build();
const foreArmGeo = () => new Sculpt()
  .pill(0.054, 0.17, JACKET, { at: [0, -0.1, 0] })
  .tube(0.057, 0.057, 0.035, JACKET_DARK, { at: [0, -0.2, 0] }, 10)
  .ball(0.05, SKIN, { at: [0, -0.255, 0.004], scale: [0.85, 1.2, 0.9] }, 10)
  .build();
const thighGeo = () => new Sculpt().pill(0.083, 0.3, TROUSERS, { at: [0, -0.19, 0] }).build();
const shinGeo = () => new Sculpt()
  .pill(0.066, 0.24, TROUSERS, { at: [0, -0.14, 0] })
  .tube(0.07, 0.07, 0.05, '#cfc6b4', { at: [0, -0.3, 0] }, 10)
  .tube(0.072, 0.078, 0.1, BOOT, { at: [0, -0.36, 0] }, 10)
  .soft([0.125, 0.1, 0.25], 0.045, BOOT, { at: [0, -0.405, 0.045] })
  .soft([0.13, 0.03, 0.26], 0.012, INKY, { at: [0, -0.452, 0.045] })
  .build();
const poleGeo = () => new Sculpt()
  .tube(0.009, 0.008, 1.12, '#c9ced0', { at: [0, -0.4, 0] }, 6)
  .tube(0.016, 0.016, 0.15, INKY, { at: [0, 0.08, 0] }, 7)
  .tube(0.026, 0.026, 0.01, INKY, { at: [0, -0.88, 0] }, 9)
  .build();
const mugGeo = () => new Sculpt()
  .tube(0.042, 0.038, 0.085, '#e8e2d2', { at: [0, 0, 0] }, 12)
  .tube(0.036, 0.036, 0.008, '#4a352b', { at: [0, 0.04, 0] }, 12)
  .ring(0.024, 0.007, '#e8e2d2', { at: [0.052, 0, 0] })
  .build();

const PACKED = [0, -0.02, -0.26] as const;

let shared: ReturnType<typeof makeGeometries> | undefined;
const makeGeometries = () => ({
  torso: torsoGeo(), pack: packGeo(), head: headGeo(), upperArm: upperArmGeo(), foreArm: foreArmGeo(),
  thigh: thighGeo(), shin: shinGeo(), pole: poleGeo(), mug: mugGeo(),
});

const joint = (parent: THREE.Object3D, x: number, y: number, z: number, geo?: THREE.BufferGeometry) => {
  const group = new THREE.Group();
  group.position.set(x, y, z);
  if (geo) group.add(drawn(geo));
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

  constructor() {
    const g = (shared ??= makeGeometries());
    this.body = joint(this.root, 0, HIP, 0);
    this.torso = joint(this.body, 0, 0.04, 0, g.torso);
    this.head = joint(this.torso, 0, 0.6, 0.01, g.head);
    this.arms = [1, -1].map((side) => {
      const upper = joint(this.torso, side * 0.235, 0.46, 0, g.upperArm);
      return { upper, fore: joint(upper, 0, -0.27, 0, g.foreArm) };
    });
    this.legs = [1, -1].map((side) => {
      const thigh = joint(this.body, side * 0.095, 0, 0, g.thigh);
      return { thigh, shin: joint(thigh, 0, -THIGH, 0, g.shin) };
    });
    this.pack = joint(this.torso, ...PACKED, g.pack);
    this.pole = joint(this.arms[1]!.fore, 0, -0.26, 0.015, g.pole);
    this.mug = joint(this.arms[0]!.fore, 0, -0.28, 0.055, g.mug);
  }

  /** Lleva la mochila puesta o la deja en `ground`, en coordenadas de su padre. */
  carry(on: boolean, ground?: { parent: THREE.Object3D; position: THREE.Vector3; yaw: number }): void {
    if (on && this.pack.parent !== this.torso) {
      this.torso.add(this.pack);
      this.pack.position.set(...PACKED);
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

    this.body.position.y = mix(HIP - 0.035 + Math.cos(p * 2) * 0.03, HIP, this.seatHeight + 0.07, HIP + hop * 0.2);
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
      thigh.rotation.x = mix(-s * 0.46 - swing * 0.16, 0, -1.42, -hop * 0.25 * kick);
      thigh.rotation.z = mix(0, (i ? -1 : 1) * 0.05, (i ? -1 : 1) * 0.12, (i ? -1 : 1) * 0.12);
      shin.rotation.x = mix(0.08 + swing * 0.82, 0.02, 1.36, hop * 0.7 * kick);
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
