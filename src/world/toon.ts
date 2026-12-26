import * as THREE from 'three';
import { leafAtlas } from './leaves.ts';

/** Tinta de la interfaz y de los detalles oscuros del mundo. */
export const INK = '#1d2f38';

/**
 * Valores que comparten todos los materiales. El horizonte se curva como si
 * el mundo fuera un rodillo, con el senderista siempre en lo más alto.
 */
export const world = {
  uTime: { value: 0 },
  uFocus: { value: new THREE.Vector3() },
  uBend: { value: 0 },
  /** Tintas del cartel: a qué color tiran las sombras y a cuál las luces. */
  uDeep: { value: new THREE.Vector3(0.12, 0.2, 0.25) },
  uPale: { value: new THREE.Vector3(1, 0.96, 0.88) },
  uGrade: { value: 0.24 },
  /** Banco de niebla: color, altura del techo y grosor. */
  uMist: { value: new THREE.Vector3(1, 1, 1) },
  uMistTop: { value: -1e4 },
  uMistDepth: { value: 1 },
  /** Dónde está la cámara, y si hay que despejar lo que se ponga delante. */
  uEye: { value: new THREE.Vector3() },
  uClear: { value: 0 },
};

/** Sombra lisa, un borde blando y una luz que crece despacio, como pintura aplicada en dos manos. */
const gradient = (from: number, width: number) => {
  const n = 64;
  const steps = Array.from({ length: n }, (_, i) => {
    const x = i / (n - 1);
    const edge = Math.min(1, Math.max(0, (x - from) / width));
    const rise = Math.min(1, Math.max(0, (x - from - width) / 0.4));
    return edge * edge * (3 - 2 * edge) * 0.62 + rise * 0.38;
  });
  const texture = new THREE.DataTexture(new Uint8Array(steps.map((v) => Math.round(v * 255))), n, 1, THREE.RedFormat);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
};
const ramp = gradient(0.47, 0.07);
/** Las hojas dejan pasar la luz: su sombra empieza más tarde y es más suave. */
const leafRamp = gradient(0.2, 0.3);

export const BEND_PARS = /* glsl */ `
uniform float uTime;
uniform vec3 uFocus, uEye;
uniform float uBend, uClear;
varying float vRise;
vec4 bendWorld(vec4 p) {
  vRise = p.y;
  vec2 d = p.xz - uFocus.xz;
  p.y -= dot(d, d) * uBend;
  return p;
}
`;

/** Último paso de todos los materiales: pocas tintas, distancia y niebla baja. */
export const PRINT_PARS = /* glsl */ `
uniform vec3 uDeep, uPale, uMist; uniform float uGrade, uMistTop, uMistDepth; varying float vRise;
vec3 printed(vec3 c) {
  float l = dot(c, vec3(0.3, 0.59, 0.11));
  return mix(c, mix(uDeep, uPale, smoothstep(0.02, 0.98, l)), uGrade);
}
vec3 misted(vec3 c) {
  return mix(c, uMist, smoothstep(uMistTop, uMistTop - uMistDepth, vRise));
}
`;

const projectBent = (sway: number, leafy: boolean) => /* glsl */ `
vec4 bentPosition = vec4(transformed, 1.0);
float grown = 1.0;
#ifdef USE_INSTANCING
  bentPosition = instanceMatrix * bentPosition;
  if (uClear > 0.0) {
    // Lo que se mete entre la cámara y el senderista se agacha para no tapar la vista.
    vec2 root = (modelMatrix * vec4(instanceMatrix[3].xyz, 1.0)).xz;
    vec2 look = uFocus.xz - uEye.xz;
    float along = dot(root - uEye.xz, look) / max(dot(look, look), 0.01);
    float away = distance(root, uEye.xz + look * clamp(along, 0.0, 1.0));
    grown = smoothstep(3.0, 7.5, distance(root, uEye.xz)) * mix(smoothstep(0.7, 2.6, away), 1.0, smoothstep(0.62, 0.86, along));
    bentPosition.xyz = instanceMatrix[3].xyz + (bentPosition.xyz - instanceMatrix[3].xyz) * grown;
  }
#endif
bentPosition = modelMatrix * bentPosition;
${
  sway > 0
    ? `{
  float reach = max(position.y, 0.0) * ${sway.toFixed(3)};
  bentPosition.x += sin(uTime * 1.3 + bentPosition.x * 0.35 + bentPosition.z * 0.21) * reach;
  bentPosition.z += cos(uTime * 1.0 + bentPosition.z * 0.4) * reach * 0.6;
}`
    : ''
}
bentPosition = bendWorld(bentPosition);
vec4 mvPosition = viewMatrix * bentPosition;
${
  leafy
    ? `{
  // Cada mata de hojas mira siempre a la cámara, con un temblor propio.
  float k = length(modelMatrix[0].xyz);
  #ifdef USE_INSTANCING
    k *= length(instanceMatrix[0].xyz) * grown;
  #endif
  float w = sin(uTime * 1.6 + position.x * 5.0 + position.z * 7.0 + bentPosition.x) * 0.07 * step(0.001, dot(puff, puff));
  mvPosition.xy += mat2(cos(w), sin(w), -sin(w), cos(w)) * puff * k;
}`
    : ''
}
gl_Position = projectionMatrix * mvPosition;
`;

function patch(material: THREE.Material, sway: number, { tintFrom = 0, leafy = false, glow = false, turf = false } = {}): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND_PARS}${leafy ? '\nattribute vec2 puff;' : ''}`)
      .replace('#include <project_vertex>', projectBent(sway, leafy));
    if (tintFrom > 0) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <color_vertex>',
        `#include <color_vertex>\nif (position.y < ${tintFrom.toFixed(2)}) vColor.rgb = color.rgb;`,
      );
    }
    // Una brizna recibe la luz del suelo por las dos caras.
    if (turf) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${PRINT_PARS}`)
      .replace(
        '#include <fog_fragment>',
        `${glow ? '' : 'gl_FragColor.rgb = printed(gl_FragColor.rgb);'}\n#include <fog_fragment>\ngl_FragColor.rgb = misted(gl_FragColor.rgb);`,
      );
  };
  material.customProgramCacheKey = () => `print:${sway}:${tintFrom}:${leafy}:${glow}:${turf}`;
}

export interface ToonOptions {
  /** Cuánto lo mueve el viento por metro de altura. */
  sway?: number;
  side?: THREE.Side;
  /** Por debajo de esta altura se ignora el tinte de la copia. */
  tintFrom?: number;
  leafy?: boolean;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();

/** Material mate. El color sale de los vértices. */
export function toon({ sway = 0, side = THREE.FrontSide, tintFrom = 0, leafy = false }: ToonOptions = {}): THREE.MeshToonMaterial {
  const key = `${sway}|${side}|${tintFrom}|${leafy}`;
  const hit = toonCache.get(key);
  if (hit) return hit;
  const material = new THREE.MeshToonMaterial({
    gradientMap: leafy ? leafRamp : ramp,
    side,
    vertexColors: true,
    ...(leafy && { map: leafAtlas(), alphaTest: 0.4, alphaToCoverage: true, shadowSide: THREE.DoubleSide }),
  });
  patch(material, sway, { tintFrom, leafy, turf: side === THREE.DoubleSide });
  toonCache.set(key, material);
  return material;
}

let leafDepth: THREE.MeshDepthMaterial | undefined;
/** Para que la sombra de un árbol sea de hojas y no de cuadrados. */
function leafShadow(): THREE.MeshDepthMaterial {
  if (leafDepth) return leafDepth;
  leafDepth = new THREE.MeshDepthMaterial({ map: leafAtlas(), alphaTest: 0.4 });
  leafDepth.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND_PARS}\nattribute vec2 puff;`)
      .replace('#include <project_vertex>', projectBent(0, true));
  };
  leafDepth.customProgramCacheKey = () => 'leaf-shadow';
  return leafDepth;
}

const flatCache = new Map<string, THREE.MeshBasicMaterial>();

/** Color plano sin luz, para fuego, humo y banderas. */
export function flat(color: string, side: THREE.Side = THREE.FrontSide, opacity = 1): THREE.MeshBasicMaterial {
  const key = `${color}|${side}|${opacity}`;
  const hit = flatCache.get(key);
  if (hit) return hit;
  const material = new THREE.MeshBasicMaterial({ color, side, opacity, transparent: opacity < 1, depthWrite: opacity === 1 });
  patch(material, 0, { glow: true });
  flatCache.set(key, material);
  return material;
}

const isLeafy = (geo: THREE.BufferGeometry) => !!geo.attributes.puff;

/** Malla con el sombreado del mundo. */
export function drawn(geo: THREE.BufferGeometry): THREE.Mesh {
  const leafy = isLeafy(geo);
  const mesh = new THREE.Mesh(geo, toon({ leafy }));
  if (leafy) mesh.customDepthMaterial = leafShadow();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Conjunto de copias de un objeto. */
export class Stamps {
  readonly mesh: THREE.InstancedMesh;

  constructor(geo: THREE.BufferGeometry, count: number, { sway = 0, tinted = false, tintFrom = 0, shadow = true, side = THREE.FrontSide as THREE.Side } = {}) {
    const leafy = isLeafy(geo);
    this.mesh = new THREE.InstancedMesh(geo, toon({ sway, tintFrom, leafy, side }), count);
    if (leafy) this.mesh.customDepthMaterial = leafShadow();
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = !shadow;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.array.fill(0);
    if (tinted) {
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    }
  }
}

export { ramp };
