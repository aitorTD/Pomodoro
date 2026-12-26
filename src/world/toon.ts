import * as THREE from 'three';
import { hullOf } from './geo.ts';

/** Color del trazo, compartido con la interfaz. */
export const INK = '#22304f';

/**
 * Valores que comparten todos los materiales. El horizonte se curva como si
 * el mundo fuera un rodillo, con el senderista siempre en lo más alto.
 */
export const world = {
  uTime: { value: 0 },
  uFocus: { value: new THREE.Vector3() },
  uBend: { value: 0 },
};

/** Dos tonos y medio: sombra, una franja estrecha de medio tono y luz. */
const ramp = (() => {
  const steps = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0.55, 1, 1, 1, 1, 1, 1];
  const texture = new THREE.DataTexture(
    new Uint8Array(steps.map((v) => Math.round(v * 255))),
    steps.length,
    1,
    THREE.RedFormat,
  );
  texture.minFilter = texture.magFilter = THREE.NearestFilter;
  texture.needsUpdate = true;
  return texture;
})();

export const BEND_PARS = /* glsl */ `
uniform float uTime;
uniform vec3 uFocus;
uniform float uBend;
vec4 bendWorld(vec4 p) {
  vec2 d = p.xz - uFocus.xz;
  p.y -= dot(d, d) * uBend;
  return p;
}
`;

const projectBent = (sway: number, outline: number) => /* glsl */ `
vec4 bentPosition = vec4(transformed, 1.0);
#ifdef USE_INSTANCING
  bentPosition = instanceMatrix * bentPosition;
#endif
bentPosition = modelMatrix * bentPosition;
${
  sway > 0
    ? `{
  float reach = max(position.y, 0.0) * ${sway.toFixed(3)};
  bentPosition.x += sin(uTime * 1.7 + bentPosition.x * 0.35 + bentPosition.z * 0.21) * reach;
  bentPosition.z += cos(uTime * 1.3 + bentPosition.z * 0.4) * reach * 0.6;
}`
    : ''
}
bentPosition = bendWorld(bentPosition);
${
  outline > 0
    ? `{
  vec3 n = normal;
  #ifdef USE_INSTANCING
    n = mat3(instanceMatrix) * n;
  #endif
  n = normalize(mat3(modelMatrix) * n);
  float away = distance(bentPosition.xyz, cameraPosition);
  bentPosition.xyz += n * ${outline.toFixed(4)} * clamp(away * 0.13, 0.45, 3.2);
}`
    : ''
}
vec4 mvPosition = viewMatrix * bentPosition;
gl_Position = projectionMatrix * mvPosition;
`;

function patch(material: THREE.Material, sway: number, outline: number, tintFrom = 0): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, world);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND_PARS}`)
      .replace('#include <project_vertex>', projectBent(sway, outline));
    if (tintFrom > 0) {
      shader.vertexShader = shader.vertexShader.replace(
        '#include <color_vertex>',
        `#include <color_vertex>\nif (position.y < ${tintFrom.toFixed(2)}) vColor.rgb = color.rgb;`,
      );
    }
  };
  material.customProgramCacheKey = () => `bent:${sway}:${outline}:${tintFrom}`;
}

export interface ToonOptions {
  /** Cuánto lo mueve el viento por metro de altura. */
  sway?: number;
  color?: THREE.ColorRepresentation;
  side?: THREE.Side;
  map?: THREE.Texture;
  /** Por debajo de esta altura se ignora el tinte de la copia. */
  tintFrom?: number;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();

/** Material mate con luz en escalones. El color sale de los vértices. */
export function toon({ sway = 0, color, side = THREE.FrontSide, map, tintFrom = 0 }: ToonOptions = {}): THREE.MeshToonMaterial {
  const key = map ? '' : `${sway}|${color ?? ''}|${side}|${tintFrom}`;
  const hit = key && toonCache.get(key);
  if (hit) return hit;
  const material = new THREE.MeshToonMaterial({
    gradientMap: ramp,
    side,
    ...(color !== undefined ? { color } : { vertexColors: !map }),
    ...(map && { map }),
  });
  patch(material, sway, 0, tintFrom);
  if (key) toonCache.set(key, material);
  return material;
}

const inkCache = new Map<string, THREE.MeshBasicMaterial>();

/** El trazo de tinta: la misma figura, más gorda y vista por dentro. */
export function ink(width = 0.022, sway = 0): THREE.MeshBasicMaterial {
  const key = `${width}|${sway}`;
  const hit = inkCache.get(key);
  if (hit) return hit;
  const material = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  patch(material, sway, width);
  inkCache.set(key, material);
  return material;
}

const flatCache = new Map<string, THREE.MeshBasicMaterial>();

/** Color plano sin luz, para fuego, humo y banderas. */
export function flat(color: string, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicMaterial {
  const key = `${color}|${side}`;
  const hit = flatCache.get(key);
  if (hit) return hit;
  const material = new THREE.MeshBasicMaterial({ color, side });
  patch(material, 0, 0);
  flatCache.set(key, material);
  return material;
}

/** Malla con sombreado de dibujo y su contorno, que puede salir de una figura más simple. */
export function drawn(geo: THREE.BufferGeometry, width = 0.022, sway = 0, silhouette = geo): THREE.Mesh {
  const mesh = new THREE.Mesh(geo, toon({ sway }));
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  if (width > 0) {
    const outline = new THREE.Mesh(hullOf(silhouette), ink(width, sway));
    outline.frustumCulled = false;
    mesh.add(outline);
  }
  return mesh;
}

/** Conjunto de copias de un objeto, con un contorno que comparte las matrices. */
export class Stamps {
  readonly group = new THREE.Group();
  readonly mesh: THREE.InstancedMesh;

  constructor(geo: THREE.BufferGeometry, count: number, { width = 0.03, sway = 0, tinted = false, tintFrom = 0, shadow = true } = {}) {
    this.mesh = new THREE.InstancedMesh(geo, toon({ sway, tintFrom }), count);
    this.mesh.castShadow = shadow;
    this.mesh.receiveShadow = false;
    this.mesh.frustumCulled = false;
    this.mesh.instanceMatrix.array.fill(0);
    if (tinted) {
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(count * 3).fill(1), 3);
    }
    this.group.add(this.mesh);
    if (width > 0) {
      const outline = new THREE.InstancedMesh(hullOf(geo), ink(width, sway), 0);
      outline.instanceMatrix = this.mesh.instanceMatrix;
      outline.count = count;
      outline.frustumCulled = false;
      this.group.add(outline);
    }
  }
}

export { ramp };
