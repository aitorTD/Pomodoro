import * as THREE from 'three';
import { brush, BRUSH_PARS } from './brush.ts';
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
  /** Lo que se ha movido el origen, para que nubes y rachas no den saltos. */
  uShift: { value: new THREE.Vector2() },
  /** Cuánto oscurecen las nubes que pasan. */
  uCloud: { value: 0 },
  /** Lo que cubre las superficies que miran al cielo: color y cantidad. */
  uCap: { value: new THREE.Vector4(1, 1, 1, 0) },
  /** Color cálido en la frontera entre luz y sombra. */
  uWarm: { value: new THREE.Vector3(0.3, 0.1, 0.02) },
  uBrush: { value: null as THREE.Texture | null },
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
uniform float uBend, uClear, uCloud;
uniform vec2 uShift;
uniform sampler2D uBrush;
varying float vRise, vSun;
/** Sombra de las nubes que cruzan: 1 al sol, menos debajo. */
float underClouds(vec2 p) {
  return 1.0 - uCloud * smoothstep(0.5, 0.68, textureLod(uBrush, (p + uShift) * 0.0047 + uTime * vec2(0.0031, 0.0011), 0.0).r);
}
/** Rachas de viento que recorren el campo, de 0 a 1. */
float gusts(vec2 p) {
  return smoothstep(0.32, 0.74, textureLod(uBrush, (p + uShift) * 0.013 - uTime * vec2(0.022, 0.009), 0.0).r);
}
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

/** La frontera de la sombra se hace a pincel: borde irregular y una pizca de color. */
export const edgePars = (rough = 1) => /* glsl */ `
uniform sampler2D gradientMap;
uniform vec3 uWarm;
vec3 getGradientIrradiance(vec3 normal, vec3 lightDirection) {
  float d = dot(normal, lightDirection) * 0.5 + 0.5 + gEdge * ${rough.toFixed(2)} * (1.0 - gSoft * 0.75);
  float v = textureLod(gradientMap, vec2(d, 0.0), 0.0).r;
  v = mix(v, smoothstep(0.18, 0.78, d) * 0.92, gSoft);
  return vec3(v) + uWarm * smoothstep(0.0, 0.3, v) * smoothstep(0.72, 0.3, v);
}
`;

const projectBent = (sway: number, leafy: boolean, shadow = false) => /* glsl */ `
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
${shadow ? '' : 'vSun = underClouds(bentPosition.xz);'}
${
  sway > 0
    ? `float gust = gusts(bentPosition.xz);
{
  float reach = max(position.y, 0.0) * ${sway.toFixed(3)} * (0.45 + gust * 1.5);
  bentPosition.x += (sin(uTime * 1.3 + bentPosition.x * 0.35 + bentPosition.z * 0.21) + gust * 0.8) * reach;
  bentPosition.z += cos(uTime * 1.0 + bentPosition.z * 0.4) * reach * 0.6;
}`
    : 'float gust = 0.4;'
}
bentPosition = bendWorld(bentPosition);
vec4 mvPosition = viewMatrix * bentPosition;
${
  leafy
    ? `{
  // Cada lámina mira siempre a la cámara, con un temblor propio.
  float k = length(modelMatrix[0].xyz);
  #ifdef USE_INSTANCING
    k *= length(instanceMatrix[0].xyz) * grown;
  #endif
  float w = (sin(uTime * 1.6 + position.x * 5.0 + position.z * 7.0 + bentPosition.x) + sin(uTime * 4.7 + position.y * 9.0 + bentPosition.z * 2.0) * 0.4 * gust) * ${sway > 0.05 ? '0.1 + (gust - 0.35) * 0.3' : '0.055 * (0.5 + gust)'};
  w *= step(0.001, dot(puff, puff));
  mvPosition.xy += mat2(cos(w), sin(w), -sin(w), cos(w)) * puff * k;
}`
    : ''
}
gl_Position = projectionMatrix * mvPosition;
`;

interface Patch { leafy?: boolean; glow?: boolean; turf?: boolean; rim?: number }

function patch(material: THREE.Material, sway: number, { leafy = false, glow = false, turf = false, rim = 0 }: Patch = {}): void {
  material.onBeforeCompile = (shader) => {
    world.uBrush.value ??= brush();
    Object.assign(shader.uniforms, world);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND_PARS}\nattribute vec4 spot; varying vec4 vSpot; varying float vHigh;${leafy ? '\nattribute vec2 puff;' : ''}`)
      .replace('#include <project_vertex>', `vSpot = spot;\n${projectBent(sway, leafy)}\n${turf ? 'vColor.rgb *= 0.9 + gust * 0.24;' : ''}
        ${glow ? 'vHigh = 1.0;' : `vec3 upright = objectNormal;
        #ifdef USE_INSTANCING
          upright = mat3(instanceMatrix) * upright;
        #endif
        vHigh = normalize(mat3(modelMatrix) * upright).y;`}`);
    // El tinte de cada copia es para las hojas: troncos y tallos conservan su color.
    if (leafy) shader.vertexShader = shader.vertexShader.replace('#include <color_vertex>', '#include <color_vertex>\nif (spot.w > 0.5 || spot.x > 0.5) vColor.rgb = color.rgb;');
    if (!glow) {
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <gradientmap_pars_fragment>', edgePars(rim ? 0.45 : 1))
        .replace('#include <color_fragment>', `#include <color_fragment>
          diffuseColor.rgb = brushed(diffuseColor.rgb, vHigh);
          diffuseColor.rgb *= mix(vec3(0.34, 0.38, 0.47), vec3(1.0), openness());`)
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          reflectedLight.directDiffuse *= vSun;
          if (lamp()) { reflectedLight.directDiffuse *= 0.12; reflectedLight.indirectDiffuse = diffuseColor.rgb * 0.94; }
          ${leafy ? `// A contraluz, las hojas dejan pasar el sol.
          reflectedLight.directDiffuse += diffuseColor.rgb * uWarm * vSun * pow(max(dot(normalize(vViewPosition), -directionalLights[0].direction), 0.0), 3.0) * 1.6;` : ''}
          ${rim ? `// Un filo de cielo separa la figura del fondo.
          reflectedLight.indirectDiffuse += hemisphereLights[0].skyColor * pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 3.5) * ${rim.toFixed(2)} * smoothstep(-0.5, 0.7, vHigh);` : ''}`);
    }
    // Una brizna recibe la luz del suelo por las dos caras.
    if (turf) shader.fragmentShader = shader.fragmentShader.replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0; vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vSun, vHigh;\n${glow ? '' : BRUSH_PARS}\n${PRINT_PARS}`)
      .replace(
        '#include <fog_fragment>',
        `${glow ? '' : 'gl_FragColor.rgb = printed(gl_FragColor.rgb);'}\n#include <fog_fragment>\ngl_FragColor.rgb = misted(gl_FragColor.rgb);`,
      );
  };
  material.customProgramCacheKey = () => `print:${sway}:${leafy}:${glow}:${turf}:${rim}`;
}

export interface ToonOptions {
  /** Cuánto lo mueve el viento por metro de altura. */
  sway?: number;
  side?: THREE.Side;
  leafy?: boolean;
  /** Hierba: luz del suelo por las dos caras y brillo con el viento. */
  turf?: boolean;
  /** Filo de luz de cielo, para figuras que se mueven. */
  rim?: number;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();

/** Material mate. El color sale de los vértices. */
export function toon({ sway = 0, side = THREE.FrontSide, leafy = false, turf = false, rim = 0 }: ToonOptions = {}): THREE.MeshToonMaterial {
  const key = `${sway}|${side}|${leafy}|${turf}|${rim}`;
  const hit = toonCache.get(key);
  if (hit) return hit;
  const material = new THREE.MeshToonMaterial({
    gradientMap: leafy ? leafRamp : ramp,
    side,
    vertexColors: true,
    ...(leafy && { map: leafAtlas(), alphaTest: 0.4, alphaToCoverage: true, shadowSide: THREE.DoubleSide }),
  });
  patch(material, sway, { leafy, turf, rim });
  toonCache.set(key, material);
  return material;
}

let leafDepth: THREE.MeshDepthMaterial | undefined;
/** Para que la sombra de un árbol sea de hojas y no de cuadrados. */
function leafShadow(): THREE.MeshDepthMaterial {
  if (leafDepth) return leafDepth;
  leafDepth = new THREE.MeshDepthMaterial({ map: leafAtlas(), alphaTest: 0.4 });
  leafDepth.onBeforeCompile = (shader) => {
    world.uBrush.value ??= brush();
    Object.assign(shader.uniforms, world);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND_PARS}\nattribute vec2 puff;`)
      .replace('#include <project_vertex>', projectBent(0, true, true));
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
export function drawn(geo: THREE.BufferGeometry, rim = 0): THREE.Mesh {
  const leafy = isLeafy(geo);
  const mesh = new THREE.Mesh(geo, toon({ leafy, rim }));
  if (leafy) mesh.customDepthMaterial = leafShadow();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  return mesh;
}

/** Conjunto de copias de un objeto. */
export class Stamps {
  readonly mesh: THREE.InstancedMesh;

  constructor(geo: THREE.BufferGeometry, count: number, { sway = 0, tinted = false, shadow = true, turf = false } = {}) {
    const leafy = isLeafy(geo);
    this.mesh = new THREE.InstancedMesh(geo, toon({ sway, leafy, turf }), count);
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
