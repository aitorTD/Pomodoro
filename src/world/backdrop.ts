/** Todo lo que queda lejos: cielo, montañas, nubes, aves y lo que flota en el aire. */
import * as THREE from 'three';
import type { Biome, Light } from './biomes.ts';
import { clamp, lerp, noise, rng, smooth, TAU } from './math.ts';
import { world } from './toon.ts';

/** Luz ya mezclada para un momento concreto. */
export class Mood {
  readonly skyTop = new THREE.Color();
  readonly skyLow = new THREE.Color();
  readonly sun = new THREE.Color();
  readonly shade = new THREE.Color();
  sunPower = 1;
  shadePower = 1;
  sunHeight = 1;
  stars = 0;
  private readonly tmp = new THREE.Color();

  set(lights: Light[], t: number): this {
    let i = lights.findIndex((l) => l.at >= t);
    if (i < 0) i = lights.length - 1;
    const b = lights[i]!;
    const a = lights[Math.max(0, i - 1)]!;
    const f = b === a ? 0 : clamp((t - a.at) / (b.at - a.at), 0, 1);
    this.skyTop.set(a.skyTop).lerp(this.tmp.set(b.skyTop), f);
    this.skyLow.set(a.skyLow).lerp(this.tmp.set(b.skyLow), f);
    this.sun.set(a.sun).lerp(this.tmp.set(b.sun), f);
    this.shade.set(a.shade).lerp(this.tmp.set(b.shade), f);
    this.sunPower = lerp(a.sunPower, b.sunPower, f);
    this.shadePower = lerp(a.shadePower, b.shadePower, f);
    this.sunHeight = lerp(a.sunHeight, b.sunHeight, f);
    this.stars = lerp(a.stars, b.stars, f);
    return this;
  }

  /** Se acerca a otra luz, para fundir una ruta con la siguiente. */
  mix(other: Mood, f: number): this {
    this.skyTop.lerp(other.skyTop, f);
    this.skyLow.lerp(other.skyLow, f);
    this.sun.lerp(other.sun, f);
    this.shade.lerp(other.shade, f);
    this.sunPower = lerp(this.sunPower, other.sunPower, f);
    this.shadePower = lerp(this.shadePower, other.shadePower, f);
    this.sunHeight = lerp(this.sunHeight, other.sunHeight, f);
    this.stars = lerp(this.stars, other.stars, f);
    return this;
  }
}

export class Sky {
  readonly group = new THREE.Group();
  readonly sunDirection = new THREE.Vector3();
  private readonly azimuth: number;
  private readonly uniforms = {
    uTop: { value: new THREE.Color() },
    uLow: { value: new THREE.Color() },
    uSun: { value: new THREE.Color() },
    uSunDir: { value: this.sunDirection },
    uStars: { value: 0 },
    /** Tramo de altura en el que el color bajo pasa al alto. */
    uBand: { value: new THREE.Vector2(-0.12, 0.62) },
    uTime: world.uTime,
  };
  private readonly clouds: THREE.InstancedMesh;
  private readonly cloudSeeds: { a: number; r: number; y: number; s: number; v: number }[] = [];
  private readonly cloudUniforms = {
    uLit: { value: new THREE.Color('#ffffff') },
    uShade: { value: new THREE.Color() },
  };

  /** `sink` baja nubes y horizonte, para las escenas que se miran desde arriba. */
  constructor(clouds: number, azimuth = -0.75, sink = 0) {
    this.azimuth = azimuth;
    if (sink) this.uniforms.uBand.value.set(-0.62, -0.08);
    const dome = new THREE.Mesh(
      new THREE.SphereGeometry(600, 32, 20),
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        depthTest: false,
        uniforms: this.uniforms,
        vertexShader: `varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uTop, uLow, uSun, uSunDir; uniform vec2 uBand; uniform float uStars, uTime; varying vec3 vDir;
          float hash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
          void main() {
            vec3 d = normalize(vDir);
            float h = smoothstep(uBand.x, uBand.y, d.y);
            vec3 col = mix(sqrt(uLow), sqrt(uTop), h);
            col *= col;
            float s = dot(d, uSunDir);
            // Sol de tebeo: un disco limpio y dos halos.
            col = mix(col, uSun, 0.22 * step(0.955, s) * (1.0 - uStars * 0.5));
            col = mix(col, uSun, 0.35 * step(0.978, s) * (1.0 - uStars * 0.5));
            col = mix(col, mix(uSun, vec3(1.0), 0.65), smoothstep(0.9898, 0.9904, s));
            if (uStars > 0.01) {
              vec3 cell = floor(d * 70.0);
              float r = hash(cell);
              vec3 c = (cell + 0.5 + (vec3(hash(cell + 1.0), hash(cell + 2.0), hash(cell + 3.0)) - 0.5) * 0.6) / 70.0;
              float size = 0.0016 + 0.0026 * hash(cell + 5.0);
              float star = step(0.972, r) * step(distance(d, normalize(c)), size);
              col += star * uStars * smoothstep(uBand.x + 0.14, uBand.y, d.y) * (0.7 + 0.3 * sin(uTime * 2.0 + r * 90.0));
            }
            gl_FragColor = vec4(col, 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    dome.renderOrder = -10;
    dome.frustumCulled = false;
    this.group.add(dome);

    const puff = new THREE.IcosahedronGeometry(1, 3);
    const material = new THREE.ShaderMaterial({
      uniforms: this.cloudUniforms,
      vertexShader: /* glsl */ `
        attribute vec2 base; varying float vH; varying vec3 vP;
        void main() {
          vec4 p = instanceMatrix * vec4(position, 1.0);
          vH = (p.y - base.x) / base.y;
          vP = p.xyz / base.y;
          gl_Position = projectionMatrix * modelViewMatrix * p;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uLit, uShade; varying float vH; varying vec3 vP;
        void main() {
          // La panza de la nube va en sombra, con un borde ondulado y continuo.
          float edge = 0.34 + 0.09 * sin(vP.x * 2.6 + vP.z * 2.1) + 0.05 * sin(vP.x * 5.3 - vP.z * 4.0);
          vec3 col = mix(uShade, uLit, smoothstep(edge - 0.02, edge + 0.02, vH));
          gl_FragColor = vec4(col, 1.0);
          #include <colorspace_fragment>
        }`,
    });
    const random = rng(77);
    const PUFFS = 6;
    this.clouds = new THREE.InstancedMesh(puff, material, clouds * PUFFS);
    this.clouds.frustumCulled = false;
    this.clouds.renderOrder = -6;
    for (let i = 0; i < clouds; i++) {
      this.cloudSeeds.push({
        a: (i / clouds) * TAU + random() * 0.4,
        r: 230 + random() * 130,
        y: 62 + random() * 85 - sink,
        s: 9 + random() * 11,
        v: 0.0025 + random() * 0.003,
      });
    }
    const base = new Float32Array(clouds * PUFFS * 2);
    this.cloudSeeds.forEach((c, i) => {
      for (let j = 0; j < PUFFS; j++) base.set([c.y, c.s], (i * PUFFS + j) * 2);
    });
    puff.setAttribute('base', new THREE.InstancedBufferAttribute(base, 2));
    this.group.add(this.clouds);
    this.placeClouds(0);
  }

  private placeClouds(time: number): void {
    const m = new THREE.Matrix4();
    let k = 0;
    this.cloudSeeds.forEach((c, i) => {
      const a = c.a + time * c.v;
      const x = Math.cos(a) * c.r;
      const z = Math.sin(a) * c.r;
      // Los bultos se reparten a lo largo de la tangente, planos por abajo.
      const tx = -Math.sin(a);
      const tz = Math.cos(a);
      for (let j = 0; j < 6; j++) {
        const f = (j - 2.5) / 2.5;
        const size = c.s * (1.05 - Math.abs(f) * 0.62) * (0.85 + 0.3 * Math.abs(noise(i * 3.1, j * 1.7)));
        m.makeScale(size * 1.15, size * 0.8, size);
        m.setPosition(x + tx * f * c.s * 2.1, c.y + size * 0.42, z + tz * f * c.s * 2.1);
        this.clouds.setMatrixAt(k++, m);
      }
    });
    this.clouds.instanceMatrix.needsUpdate = true;
  }

  update(mood: Mood, camera: THREE.Camera, time: number, heading = 0): void {
    this.group.position.copy(camera.position);
    this.uniforms.uTop.value.copy(mood.skyTop);
    this.uniforms.uLow.value.copy(mood.skyLow);
    this.uniforms.uSun.value.copy(mood.sun);
    this.uniforms.uStars.value = mood.stars;
    this.cloudUniforms.uLit.value.set('#ffffff').lerp(mood.shade, mood.stars * 0.75);
    this.cloudUniforms.uShade.value.copy(mood.skyTop).lerp(this.cloudUniforms.uLit.value, 0.62);
    const h = mood.sunHeight;
    const a = this.azimuth + heading;
    this.sunDirection.set(Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)).normalize();
    this.placeClouds(time);
  }
}

/** Siluetas recortadas en capas, como un teatrillo de papel. */
export class FarLand {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = {
    uLow: { value: new THREE.Color() },
    uTint: { value: new THREE.Color() },
  };

  constructor(biome: Biome, seed: number) {
    const positions: number[] = [];
    const colors: number[] = [];
    const hazes: number[] = [];
    const random = rng(seed);
    const c = new THREE.Color();
    const base = -110;

    biome.far.forEach((layer, index) => {
      const radius = 470 - index * 60;
      const at = (angle: number, y: number): [number, number, number] => [
        Math.sin(angle) * radius, y, -Math.cos(angle) * radius,
      ];
      const tri = (tone: string, ...points: [number, number][]) => {
        c.set(tone);
        for (const [a, y] of points) {
          positions.push(...at(a, y));
          colors.push(c.r, c.g, c.b);
          hazes.push(layer.haze);
        }
      };
      const quad = (tone: string, a: [number, number], b: [number, number], d: [number, number], e: [number, number]) => {
        tri(tone, a, b, d);
        tri(tone, a, d, e);
      };
      const [lit, dark] = layer.colors;
      // En la costa se deja libre el lado del mar.
      const open = (a: number) => (layer.gap ? Math.sin(a) > -0.25 : false);

      if (layer.shape === 'hills') {
        const n = 220;
        const top = (i: number) => {
          const a = (i / n) * TAU;
          const wave = noise(Math.cos(a) * 3.2 + seed + index * 9, Math.sin(a) * 3.2) * 0.5 + 0.5;
          const small = noise(Math.cos(a) * 9 + index * 5, Math.sin(a) * 9 + seed) * 0.5 + 0.5;
          const fade = layer.gap ? smooth(-0.2, -0.6, Math.sin(a)) : 1;
          return base * (1 - fade) + (layer.height * (0.25 + wave * 0.75 + small * 0.2)) * fade;
        };
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * TAU;
          const a1 = ((i + 1) / n) * TAU;
          quad(lit, [a0, base], [a1, base], [a1, top(i + 1)], [a0, top(i)]);
          const band = 0.55;
          quad(dark, [a0, base], [a1, base], [a1, top(i + 1) * band - 14], [a0, top(i) * band - 14]);
        }
        return;
      }

      const count = layer.shape === 'mesas' ? 13 : 20;
      for (let i = 0; i < count; i++) {
        const a = (i / count) * TAU + (random() - 0.5) * 0.16;
        if (open(a)) continue;
        const h = layer.height * (0.5 + random() * 0.55);
        const w = (layer.shape === 'mesas' ? 0.14 : 0.21) * (0.75 + random() * 0.6);
        if (layer.shape === 'mesas') {
          const shoulder = w * 1.5;
          const split = w * (0.1 + random() * 0.35);
          quad(lit, [a - shoulder, base], [a + split, base], [a + split, h], [a - w * 0.8, h]);
          quad(dark, [a + split, base], [a + shoulder, base], [a + w * 0.8, h], [a + split, h]);
          for (const f of [0.35, 0.62]) {
            quad(dark, [a - w * 0.95, h * f], [a + split, h * f], [a + split, h * f + 5], [a - w * 0.93, h * f + 5]);
          }
          continue;
        }
        const peak: [number, number] = [a, h];
        const l: [number, number] = [a - w, base];
        const r: [number, number] = [a + w, base];
        // La arista zigzaguea y separa la cara de sol de la de sombra.
        const ridge: [number, number][] = [peak];
        const steps = 5;
        for (let k = 1; k <= steps; k++) {
          const y = lerp(h, base, k / steps);
          ridge.push([a + w * 0.16 * (k % 2 ? 1 : -0.35) * (k / steps + 0.35), y]);
        }
        for (let k = 0; k < steps; k++) {
          tri(lit, l, ridge[k + 1]!, ridge[k]!);
          tri(dark, r, ridge[k]!, ridge[k + 1]!);
        }
        if (layer.cap) {
          const depth = h * (0.34 + random() * 0.12);
          const edge = (f: number, y: number): [number, number] => [a + w * f * ((h - y) / (h - base)), y];
          const y = h - depth;
          const zig: [number, number][] = [
            edge(-1, y + depth * 0.18), edge(-0.55, y - depth * 0.12), edge(-0.2, y + depth * 0.3),
            edge(0.12, y - depth * 0.16), edge(0.5, y + depth * 0.22), edge(1, y),
          ];
          c.set(layer.cap);
          for (let k = 0; k < zig.length - 1; k++) {
            tri(k < 2 ? layer.cap : `#${c.clone().lerp(new THREE.Color(dark), 0.28).getHexString()}`, peak, zig[k]!, zig[k + 1]!);
          }
        }
      }
    });

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('tone', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('haze', new THREE.Float32BufferAttribute(hazes, 1));
    this.mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        depthWrite: false,
        depthTest: false,
        uniforms: this.uniforms,
        vertexShader: `attribute vec3 tone; attribute float haze; varying vec3 vTone; varying float vHaze; varying float vY;
          void main() { vTone = tone; vHaze = haze; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uLow, uTint; varying vec3 vTone; varying float vHaze; varying float vY;
          void main() {
            float mist = clamp(vHaze + smoothstep(30.0, -45.0, vY) * 0.75, 0.0, 1.0);
            gl_FragColor = vec4(mix(vTone * uTint, uLow, mist), 1.0);
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.renderOrder = -8;
    this.mesh.frustumCulled = false;
  }

  update(mood: Mood, camera: THREE.Camera, turn: number): void {
    this.mesh.position.copy(camera.position);
    this.mesh.rotation.y = turn;
    this.uniforms.uLow.value.copy(mood.skyLow);
    this.uniforms.uTint.value.copy(mood.shade).multiplyScalar(mood.shadePower * 0.4).lerp(mood.sun, 0.6 * Math.min(1, mood.sunPower * 0.6));
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as THREE.Material).dispose();
  }
}

/** Mar de nubes en tres filas, para las escenas que se miran desde arriba. */
export class CloudSea {
  readonly mesh: THREE.Mesh;
  private readonly uniforms = { uTop: { value: new THREE.Color() }, uLow: { value: new THREE.Color() }, uTime: world.uTime, uShift: { value: 0 }, uAspect: { value: 1 }, uBase: { value: 0 } };
  /** Altura del mar en la pantalla, de -1 (abajo) a 1 (arriba). */
  set level(y: number) { this.uniforms.uBase.value = y; }

  constructor() {
    this.mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2, 2),
      new THREE.ShaderMaterial({
        depthWrite: false,
        depthTest: false,
        transparent: true,
        uniforms: this.uniforms,
        // Va pegado a la pantalla: siempre cubre la parte de abajo, sea cual sea el encuadre.
        vertexShader: `varying vec2 vP; void main() { vP = position.xy; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
        fragmentShader: /* glsl */ `
          uniform vec3 uTop, uLow; uniform float uTime, uShift, uAspect, uBase; varying vec2 vP;
          float puffs(float x, float seed) {
            // Perfil de cúmulos: el máximo de círculos de distinto tamaño, repetidos.
            float top = -1.0;
            for (int i = -1; i <= 1; i++) {
              float k = floor(x) + float(i);
              float r = 0.62 + 0.34 * fract(sin(k * 91.7 + seed) * 437.5);
              float c = k + 0.5 + 0.24 * (fract(sin(k * 37.3 + seed) * 871.3) - 0.5);
              float d = (x - c) / r;
              if (abs(d) < 1.0) top = max(top, sqrt(1.0 - d * d) * r);
            }
            return top;
          }
          void main() {
            vec4 col = vec4(0.0);
            float px = fwidth(vP.y) * 1.2;
            for (int i = 0; i < 3; i++) {
              float f = float(i);
              float size = 0.13 + f * 0.05;
              float x = (vP.x * uAspect + uShift * (0.35 + f * 0.3) + uTime * (0.006 + f * 0.004) + f * 3.7) / (size * 1.9);
              float line = uBase - f * 0.17 + puffs(x, f * 17.0) * size + 0.035 * sin(vP.x * uAspect * 1.7 + f * 2.0 + uShift);
              float a = smoothstep(line + px, line - px, vP.y);
              vec3 tone = mix(uLow, vec3(1.0), 0.4 + f * 0.2);
              tone = mix(tone, uTop, (1.0 - f * 0.33) * 0.12);
              tone = mix(tone, vec3(1.0), smoothstep(line - 0.09, line, vP.y) * 0.5);
              col = mix(col, vec4(tone, 1.0), a);
            }
            gl_FragColor = col;
            #include <colorspace_fragment>
          }`,
      }),
    );
    this.mesh.renderOrder = -7;
    this.mesh.frustumCulled = false;
  }

  update(mood: Mood, aspect: number, shift: number): void {
    this.uniforms.uTop.value.copy(mood.skyTop);
    this.uniforms.uLow.value.copy(mood.skyLow);
    this.uniforms.uShift.value = shift;
    this.uniforms.uAspect.value = aspect;
  }
}

/** Hojas, nieve, polen o polvo. Se mueve entero en la tarjeta gráfica. */
export function drift(biome: Biome, pixelScale: { value: number }): THREE.Points | null {
  if (!biome.drift) return null;
  const { kind, colors, count } = biome.drift;
  const random = rng(5);
  const position = new Float32Array(count * 3);
  const tone = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    position.set([random() * 30, random() * 12, random() * 30], i * 3);
    c.set(colors[Math.floor(random() * colors.length)]!).toArray(tone, i * 3);
    seed[i] = random();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geo.setAttribute('tone', new THREE.BufferAttribute(tone, 3));
  geo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const [fall, wind, size] = { leaves: [0.7, 0.5, 0.17], snow: [0.95, 0.35, 0.085], pollen: [-0.08, 0.18, 0.055], dust: [0.02, 1.3, 0.06] }[kind]!;
  const points = new THREE.Points(
    geo,
    new THREE.ShaderMaterial({
      transparent: kind === 'pollen' || kind === 'dust',
      depthWrite: false,
      uniforms: { uTime: world.uTime, uFocus: world.uFocus, uScale: pixelScale, uFade: { value: kind === 'dust' ? 0.5 : 0.85 } },
      vertexShader: /* glsl */ `
        attribute vec3 tone; attribute float seed; uniform float uTime, uScale; uniform vec3 uFocus;
        varying vec3 vTone; varying float vSpin;
        void main() {
          vec3 box = vec3(30.0, 12.0, 30.0);
          vec3 p = position;
          p.y -= uTime * ${fall!.toFixed(2)} * (0.7 + seed * 0.6);
          p.x += uTime * ${wind!.toFixed(2)} * (0.6 + seed * 0.8) + sin(uTime * (0.8 + seed) + seed * 40.0) * 0.5;
          p.z += cos(uTime * (0.6 + seed) + seed * 70.0) * 0.5;
          p = mod(p - uFocus, box) - box * 0.5 + uFocus + vec3(0.0, 4.6, 0.0);
          vTone = tone;
          vSpin = uTime * (1.0 + seed * 2.0) + seed * 6.28;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = ${size!.toFixed(3)} * (0.7 + seed * 0.7) * uScale / max(-mv.z, 3.2);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uFade; varying vec3 vTone; varying float vSpin;
        void main() {
          vec2 q = gl_PointCoord - 0.5;
          ${
            kind === 'leaves'
              ? `float s = sin(vSpin), k = cos(vSpin);
                 q = mat2(k, -s, s, k) * q;
                 q.x *= 1.5 + abs(sin(vSpin * 0.7)) * 2.2;
                 if (abs(q.x) + abs(q.y) * 0.85 > 0.4) discard;`
              : 'if (dot(q, q) > 0.24) discard;'
          }
          gl_FragColor = vec4(vTone, uFade);
          #include <colorspace_fragment>
        }`,
    }),
  );
  points.frustumCulled = false;
  points.renderOrder = 5;
  return points;
}

/** Bandada: cada pájaro son dos alas que aletean. */
export class Birds {
  readonly mesh: THREE.InstancedMesh;
  private readonly count = 7;

  constructor(color: string) {
    const geo = new THREE.BufferGeometry();
    const wing = (x: number) => [0, 0, 0.32, 0, 0, -0.26, x * 1.15, 0, -0.28];
    geo.setAttribute('position', new THREE.Float32BufferAttribute([...wing(1), ...wing(-1)], 3));
    this.mesh = new THREE.InstancedMesh(
      geo,
      new THREE.ShaderMaterial({
        side: THREE.DoubleSide,
        uniforms: { uTime: world.uTime, uColor: { value: new THREE.Color(color) } },
        vertexShader: /* glsl */ `
          uniform float uTime;
          void main() {
            vec3 p = position;
            float id = float(gl_InstanceID);
            float glide = smoothstep(-0.2, 0.5, sin(uTime * 0.5 + id * 1.9));
            p.y += abs(p.x) * (0.25 + sin(uTime * 8.0 + id * 2.0) * 0.75 * glide);
            gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0);
          }`,
        fragmentShader: `uniform vec3 uColor; void main() { gl_FragColor = vec4(uColor, 1.0);
          #include <colorspace_fragment>
        }`,
      }),
      this.count,
    );
    this.mesh.frustumCulled = false;
  }

  update(time: number, center: THREE.Vector3): void {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const one = new THREE.Vector3(1, 1, 1);
    const p = new THREE.Vector3();
    for (let i = 0; i < this.count; i++) {
      const a = time * 0.11 + i * 0.16 + (i % 2) * 0.09;
      const r = 26 + (i % 3) * 3.5 + Math.sin(time * 0.2 + i) * 2;
      p.set(center.x + Math.cos(a) * r, center.y + 13 + (i % 4) * 1.3 + Math.sin(time * 0.5 + i) * 0.7, center.z + Math.sin(a) * r);
      q.setFromEuler(e.set(0, -a, 0.25, 'YXZ'));
      this.mesh.setMatrixAt(i, m.compose(p, q, one));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
