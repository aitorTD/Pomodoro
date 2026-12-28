/** Lo que se mueve solo en las paradas: fuego, humo, telas, agua que cae y la luz del faro. */
import * as THREE from 'three';
import { brush, packed } from './brush.ts';
import type { Vec3 } from './geo.ts';
import { clamp, lerp, TAU } from './math.ts';
import { BEND_PARS, toon, world } from './toon.ts';

/** Cuadro que gira sobre su eje vertical para mirar siempre a la cámara. */
const BILLBOARD = /* glsl */ `
vec4 facing(vec3 center, vec2 corner) {
  vec4 c = modelMatrix * vec4(center, 1.0);
  vec3 side = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]));
  c.xyz += side * corner.x;
  c.y += corner.y;
  return c;
}`;

const quad = (w: number, h: number) => new THREE.PlaneGeometry(w, h).translate(0, h / 2, 0);

/** Hoguera: lenguas pintadas en cuatro tintas, chispas y su resplandor en el suelo. */
export class Fire {
  readonly group = new THREE.Group();
  private readonly glow: THREE.Mesh<THREE.CircleGeometry, THREE.MeshBasicMaterial>;

  constructor(at: Vec3) {
    world.uBrush.value ??= brush();
    const flame = new THREE.Mesh(quad(1.9, 2.7), new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      uniforms: world,
      vertexShader: /* glsl */ `${BEND_PARS}${BILLBOARD}
        varying vec2 vP;
        void main() {
          vP = position.xy;
          vec4 p = facing(vec3(0.0), position.xy);
          // Un paso hacia la cámara, para que la leña no la corte.
          p.xyz += normalize(cameraPosition - p.xyz) * 0.3;
          gl_Position = projectionMatrix * viewMatrix * bendWorld(p);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uTime; uniform sampler2D uBrush; varying vec2 vP;
        float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
        void main() {
          float h = vP.y / 1.25;
          float n = texture2D(uBrush, vec2(vP.x * 0.34, vP.y * 0.27 - uTime * 0.62)).r - 0.5;
          float m = texture2D(uBrush, vec2(vP.x * 0.8 + 0.3, vP.y * 0.5 - uTime * 1.05)).r - 0.5;
          float x = vP.x + (n * 0.46 + m * 0.2) * min(h, 1.1) + sin(uTime * 2.3 + h * 4.0) * 0.05 * h;
          // Tres lenguas: la de en medio, más alta.
          float body = -1.0;
          for (int i = 0; i < 3; i++) {
            float k = float(i) - 1.0;
            float tall = (i == 1 ? 1.0 : 0.64) * (0.88 + 0.16 * sin(uTime * (3.1 + k) + k * 2.0) + n * 0.5);
            float v = h / tall;
            float w = (i == 1 ? 0.34 : 0.22) * sqrt(clamp(v * 5.0, 0.0, 1.0)) * pow(max(1.0 - v, 0.0), 0.75);
            body = max(body, (w - abs(x - k * 0.21 * (1.0 - v * 0.5))) / 0.34 - step(1.0, v));
          }
          body += m * 0.24 * smoothstep(0.1, 0.8, h);
          float aa = fwidth(body) + 0.012;
          vec3 col = vec3(0.86, 0.27, 0.13);
          col = mix(col, vec3(0.97, 0.5, 0.17), smoothstep(-aa, aa, body - 0.16));
          col = mix(col, vec3(1.0, 0.76, 0.3), smoothstep(-aa, aa, body - 0.36));
          col = mix(col, vec3(1.0, 0.95, 0.72), smoothstep(-aa, aa, body - 0.6 + h * 0.3));
          float a = smoothstep(-aa, aa, body) * smoothstep(0.0, 0.05, vP.y);
          // Chispas que suben y se apagan.
          for (int i = 0; i < 9; i++) {
            float id = float(i);
            float life = fract(uTime * (0.32 + hash(id) * 0.2) + hash(id + 9.0));
            vec2 at = vec2((hash(id + 3.0) - 0.5) * 0.5 + sin(uTime * 2.0 + id * 2.4) * 0.16 * life + (hash(id + 5.0) - 0.4) * 0.7 * life, 0.35 + life * 2.2);
            float spark = smoothstep(0.02 * (1.0 - life * 0.6), 0.006, distance(vP, at)) * (1.0 - life * life);
            col = mix(col, vec3(1.0, 0.72, 0.32), spark * (1.0 - a));
            a = max(a, spark);
          }
          if (a < 0.01) discard;
          gl_FragColor = vec4(col, a);
        }`,
    }));
    flame.position.set(...at);
    flame.renderOrder = 4;
    flame.frustumCulled = false;
    this.glow = new THREE.Mesh(new THREE.CircleGeometry(2.6, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: halo(), color: '#ff9a4c', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 }));
    this.glow.position.set(at[0], 0.05, at[2]);
    this.glow.renderOrder = 1;
    this.group.add(this.glow, flame);
  }

  /** `dark` va de 0, pleno sol, a 1, noche cerrada. */
  update(time: number, dark: number): number {
    const flicker = 0.86 + Math.sin(time * 11) * 0.06 + Math.sin(time * 17.3 + 1) * 0.05 + Math.sin(time * 5.1) * 0.05;
    this.glow.material.opacity = flicker * lerp(0.16, 0.42, dark);
    this.glow.scale.setScalar(0.94 + flicker * 0.08);
    return flicker;
  }

  dispose(): void {
    disposeAll(this.group);
  }
}

let haloMap: THREE.CanvasTexture | undefined;
/** Mancha redonda que se apaga hacia fuera. */
export function halo(): THREE.CanvasTexture {
  if (haloMap) return haloMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const fade = c.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (const [at, alpha] of [[0, 1], [0.3, 0.62], [0.65, 0.18], [1, 0]] as const) fade.addColorStop(at, `rgb(255 255 255 / ${alpha})`);
  c.fillStyle = fade;
  c.fillRect(0, 0, 128, 128);
  haloMap = new THREE.CanvasTexture(canvas);
  return haloMap;
}

let puffMap: THREE.CanvasTexture | undefined;
/** Voluta: varias bolas juntas, con la luz arriba y la barriga en sombra. */
function puff(): THREE.CanvasTexture {
  if (puffMap) return puffMap;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  const blobs = [[64, 66, 36], [40, 74, 23], [88, 72, 25], [54, 46, 24], [78, 48, 21], [66, 90, 22]] as const;
  for (const [pass, tone] of ['#b9bcc0', '#e8e5de', '#ffffff'].entries()) {
    c.fillStyle = tone;
    c.filter = `blur(${pass ? 3 : 2}px)`;
    for (const [x, y, r] of blobs) {
      c.beginPath();
      c.arc(x - pass * r * 0.12, y - pass * r * 0.2, r * (1 - pass * 0.2), 0, TAU);
      c.fill();
    }
  }
  puffMap = new THREE.CanvasTexture(canvas);
  return puffMap;
}

/** Humo: volutas que nacen pequeñas, se hinchan con el viento y se deshacen a jirones. */
export function smoke(at: Vec3, size: number, thin = 1): THREE.Mesh {
  world.uBrush.value ??= brush();
  const count = 16;
  const geo = new THREE.InstancedBufferGeometry();
  const base = new THREE.PlaneGeometry(1, 1);
  geo.setAttribute('position', base.attributes.position!);
  geo.setAttribute('uv', base.attributes.uv!);
  geo.setIndex(base.index);
  geo.instanceCount = count;
  geo.setAttribute('id', new THREE.InstancedBufferAttribute(Float32Array.from({ length: count }, (_, i) => i), 1));
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...world, uPuff: { value: puff() }, uSize: { value: size }, uThin: { value: thin } },
    vertexShader: /* glsl */ `${BEND_PARS}
      attribute float id; uniform float uSize; varying vec2 vUv; varying float vLife, vId;
      void main() {
        vUv = uv; vId = id;
        vLife = fract(uTime * 0.075 + id / ${count}.0);
        float rise = pow(vLife, 0.8);
        vec3 c = vec3(sin(uTime * 0.35 + vLife * 5.0) * 0.28 * vLife + vLife * vLife * 1.9, rise * 4.4, cos(uTime * 0.28 + id) * 0.2 * vLife) * uSize;
        vec4 p = bendWorld(modelMatrix * vec4(c, 1.0));
        vec4 mv = viewMatrix * p;
        float a = id * 2.4 + uTime * (mod(id, 2.0) < 0.5 ? 0.16 : -0.13);
        mv.xy += mat2(cos(a), sin(a), -sin(a), cos(a)) * position.xy * uSize * (0.34 + vLife * 1.7);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform sampler2D uPuff, uBrush; uniform vec3 uMist; uniform float uThin; varying vec2 vUv; varying float vLife, vId;
      void main() {
        vec4 t = texture2D(uPuff, vUv);
        float rag = texture2D(uBrush, vUv * 0.42 + vId * 0.37).r;
        // Se come los bordes según envejece.
        float a = smoothstep(vLife * 0.95, vLife * 0.95 + 0.22, t.a * (0.62 + rag * 0.75));
        a *= smoothstep(0.0, 0.08, vLife) * pow(1.0 - vLife, 0.8) * 0.62 * uThin;
        if (a < 0.004) discard;
        gl_FragColor = vec4(mix(t.rgb, uMist, 0.25 + vLife * 0.45), a);
      }`,
  }));
  mesh.position.set(...at);
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;
  return mesh;
}

interface ClothOptions {
  w: number;
  h: number;
  color: string;
  /** Segundo color y dónde va. */
  band?: string;
  /** Cuelga del borde de arriba o va atada por un lado, como una bandera. */
  hung?: boolean;
}

/** Tela al viento, con sus pliegues iluminados. */
export class Fabric {
  readonly mesh: THREE.Mesh;
  private readonly nu = 18;
  private readonly nv = 8;
  private readonly options: ClothOptions;

  constructor(options: ClothOptions) {
    this.options = options;
    const { nu, nv } = this;
    const geo = new THREE.PlaneGeometry(options.w, options.h, nu, nv);
    const count = geo.attributes.position!.count;
    const tint = new Float32Array(count * 3);
    const spot = new Float32Array(count * 4);
    const main = new THREE.Color(options.color);
    const band = new THREE.Color(options.band ?? options.color);
    for (let i = 0; i < count; i++) {
      const v = Math.floor(i / (nu + 1)) / nv;
      const inside = options.hung ? v > 0.74 && v < 0.9 : v > 0.32 && v < 0.68;
      (inside ? band : main).toArray(tint, i * 3);
      spot.set([geo.attributes.position!.getX(i), geo.attributes.position!.getY(i), 0, packed('tela')], i * 4);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(tint, 3));
    geo.setAttribute('spot', new THREE.BufferAttribute(spot, 4));
    this.mesh = new THREE.Mesh(geo, toon({ side: THREE.DoubleSide }));
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.update(0);
  }

  update(time: number): void {
    const { nu, nv, options: { w, h, hung } } = this;
    const position = this.mesh.geometry.attributes.position as THREE.BufferAttribute;
    const wind = 0.75 + Math.sin(time * 0.5) * 0.25;
    for (let j = 0; j <= nv; j++) {
      for (let i = 0; i <= nu; i++) {
        const [u, v] = [i / nu, j / nv];
        if (hung) {
          // Ropa tendida: se hincha y vuelve.
          const free = v * v;
          const swing = (Math.sin(time * 1.7 + w * 7) * 0.5 + 0.6) * wind;
          const fold = Math.sin(u * 11 + time * 0.8) * 0.025 * (0.4 + v);
          position.setXYZ(j * (nu + 1) + i, (u - 0.5) * w * (1 - free * 0.05), -v * h * (1 - swing * free * 0.12) - Math.sin(u * Math.PI) * 0.025, swing * free * h * 0.42 + fold + Math.sin(time * 5 + u * 6) * 0.02 * v);
        } else {
          const free = Math.min(1, u * 1.6);
          const phase = u * w * 3.6 - time * 6.2 + v * 0.9;
          position.setXYZ(j * (nu + 1) + i, u * w * (0.97 - 0.03 * Math.sin(phase)), (0.5 - v) * h - u * u * h * 0.24 * (1.25 - wind) + Math.sin(phase * 0.6) * 0.03 * free, Math.sin(phase) * 0.12 * free * wind + Math.sin(phase * 1.7 + v * 3) * 0.035 * free);
        }
      }
    }
    position.needsUpdate = true;
    this.mesh.geometry.computeVertexNormals();
  }
}

/** Chorro de agua: dos hebras que caen en arco y brillan. */
export function spout(from: Vec3, to: Vec3): THREE.Mesh {
  world.uBrush.value ??= brush();
  const points = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return new THREE.Vector3(lerp(from[0], to[0], Math.sqrt(t) * 0.35 + t * 0.65), from[1] + (to[1] - from[1]) * t ** 1.5, lerp(from[2], to[2], t));
  });
  const geo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 10, 0.032, 7);
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true,
    uniforms: world,
    vertexShader: /* glsl */ `${BEND_PARS}
      varying vec2 vUv; varying float vEdge;
      void main() {
        vUv = uv;
        vec3 p = position + normal * (sin(uTime * 14.0 - uv.x * 16.0 + uv.y * 6.0) * 0.006 + uv.x * 0.008);
        vec4 q = bendWorld(modelMatrix * vec4(p, 1.0));
        vEdge = abs(dot(normalize(cameraPosition - q.xyz), normalize(mat3(modelMatrix) * normal)));
        gl_Position = projectionMatrix * viewMatrix * q;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D uBrush; varying vec2 vUv; varying float vEdge;
      void main() {
        float streak = texture2D(uBrush, vec2(vUv.y * 0.6, vUv.x * 0.3 - uTime * 0.9)).g;
        vec3 col = mix(vec3(0.56, 0.75, 0.8), vec3(0.97, 0.99, 1.0), smoothstep(0.46, 0.62, streak) * 0.8 + smoothstep(0.5, 0.15, vEdge) * 0.35);
        gl_FragColor = vec4(col, 0.86);
      }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

/** Agua de pila o abrevadero: rectángulo con anillos donde cae el chorro. */
export function trough(w: number, d: number, drop?: readonly [number, number]): THREE.Mesh {
  world.uBrush.value ??= brush();
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({
    uniforms: { ...world, uHalf: { value: new THREE.Vector2(w / 2, d / 2) }, uDrop: { value: new THREE.Vector3(drop?.[0] ?? 0, drop?.[1] ?? 0, drop ? 1 : 0) } },
    vertexShader: /* glsl */ `${BEND_PARS}
      varying vec2 vP; varying vec3 vRay;
      void main() {
        vP = position.xz;
        vec4 p = bendWorld(modelMatrix * vec4(position, 1.0));
        vRay = p.xyz - cameraPosition;
        gl_Position = projectionMatrix * viewMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec2 uHalf; uniform vec3 uDrop, uMist, uDeep; uniform sampler2D uBrush; varying vec2 vP; varying vec3 vRay;
      void main() {
        float wave = texture2D(uBrush, vP * 0.35 + uTime * 0.03).r + texture2D(uBrush, vP * 0.5 - uTime * 0.025).r - 1.0;
        float glance = pow(1.0 - clamp(-normalize(vRay).y, 0.0, 1.0), 2.0);
        vec3 col = mix(vec3(0.2, 0.42, 0.45), uMist, 0.2 + glance * 0.6);
        col = mix(col, col * 0.78, smoothstep(0.05, 0.2, -wave));
        col = mix(col, vec3(0.97), smoothstep(0.2, 0.26, wave) * 0.55);
        float r = distance(vP, uDrop.xy);
        float ring = sin(r * 42.0 - uTime * 9.0 + wave * 2.0);
        col = mix(col, vec3(0.97, 0.99, 1.0), uDrop.z * smoothstep(0.55, 0.9, ring) * smoothstep(0.62, 0.05, r) * 0.7);
        col = mix(col, vec3(0.99), uDrop.z * smoothstep(0.1 + wave * 0.08, 0.05, r));
        // El borde moja la piedra.
        vec2 e = uHalf - abs(vP);
        col = mix(col * 0.66, col, smoothstep(0.0, 0.06, min(e.x, e.y) + wave * 0.03));
        gl_FragColor = vec4(col, 1.0);
      }`,
  }));
  mesh.frustumCulled = false;
  return mesh;
}

/** Haz del faro: dos conos de luz que giran y un destello en la lente. */
export class Beam {
  readonly group = new THREE.Group();
  private readonly rays: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  private readonly flash: THREE.Sprite;

  constructor(at: Vec3) {
    const cone = new THREE.CylinderGeometry(2.6, 0.24, 46, 20, 1, true).translate(0, 23, 0).rotateZ(-Math.PI / 2);
    const other = cone.clone().rotateY(Math.PI);
    const position = new Float32Array([...cone.attributes.position!.array, ...other.attributes.position!.array]);
    const normal = new Float32Array([...cone.attributes.normal!.array, ...other.attributes.normal!.array]);
    const n = cone.attributes.position!.count;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    geo.setIndex([...cone.index!.array, ...[...other.index!.array].map((i) => i + n)]);
    this.rays = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { ...world, uPower: { value: 0 } },
      vertexShader: /* glsl */ `${BEND_PARS}
        varying float vFar, vEdge;
        void main() {
          vFar = abs(position.x) / 46.0;
          vec4 p = bendWorld(modelMatrix * vec4(position, 1.0));
          vEdge = abs(dot(normalize(cameraPosition - p.xyz), normalize(mat3(modelMatrix) * normal)));
          gl_Position = projectionMatrix * viewMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uPower; varying float vFar, vEdge;
        void main() { gl_FragColor = vec4(vec3(1.0, 0.88, 0.62) * uPower * pow(1.0 - vFar, 1.6) * smoothstep(0.0, 0.9, vEdge), 1.0); }`,
    }));
    this.rays.frustumCulled = false;
    this.rays.renderOrder = 6;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: halo(), color: '#ffe7ae', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.group.position.set(...at);
    this.group.add(this.rays, this.flash);
  }

  update(time: number, dark: number, camera: THREE.Vector3): void {
    this.rays.rotation.y = time * 0.7;
    this.rays.visible = dark > 0.02;
    this.rays.material.uniforms.uPower!.value = dark * 0.34;
    // El destello crece cuando el haz pasa por delante de quien mira.
    this.group.getWorldPosition(eye);
    const toward = Math.atan2(-(camera.z - eye.z), camera.x - eye.x) - this.group.getWorldQuaternion(turn).angleTo(still);
    const face = Math.abs(Math.cos(this.rays.rotation.y - toward)) ** 24;
    this.flash.scale.setScalar(lerp(1.5, 2.4, dark) + face * lerp(1, 6, dark));
    this.flash.material.opacity = clamp(0.25 + dark * 0.4 + face * 0.6, 0, 1);
  }
}

const eye = new THREE.Vector3();
const turn = new THREE.Quaternion();
const still = new THREE.Quaternion();

export function disposeAll(root: THREE.Object3D): void {
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.geometry.dispose();
  });
}
